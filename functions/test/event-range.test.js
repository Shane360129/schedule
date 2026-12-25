// 「讀出跟某段日期有重疊的行程」的測試 (純 Node，不需要 Firebase；在 functions/ 底下跑 npm test)
// 用假的 collection (test/fake-collection.js) 代替 Firestore，順便算每次讀了幾筆。
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadEventDocs } = require('../event-range');
const { fakeCollection } = require('./fake-collection');
const { addDays, randomEvents } = require('./random-events');

const TODAY = '2026-12-25';
const quiet = { warn: () => {} };
const noFallback = { warn: (...m) => assert.fail(`不該退回原本的讀法：${m.join(' ')}`) };
const ids = (docs) => docs.map((d) => d.id);
const plain = (docs) => docs.map((d) => ({ id: d.id, ...d.data() }));

// 原本每個地方的讀法：照開始日查，把以前的全部讀出來
async function oldQuery(col, rangeEnd) {
  return (await col.where('startDate', '<=', rangeEnd).get()).docs;
}
// 讀法本身只會扣掉這種：endDate 是日期、而且比範圍開始早 (沒有 endDate、空字串、不是字串的都留著)
const endedBefore = (rangeStart) => (d) => {
  const end = d.data().endDate;
  return typeof end === 'string' && end !== '' && end < rangeStart;
};
const notEndedBefore = (rangeStart) => (d) => !endedBefore(rangeStart)(d);
// 原本每個地方讀完之後自己做的篩選 (index.js 裡的「if (!e.endDate || e.endDate < 範圍開始) return;」)
const callerKeeps = (rangeStart) => (d) => {
  const e = d.data();
  return !(!e.endDate || e.endDate < rangeStart);
};

// 一本用了幾年的行事曆：過去的行程很多，未來的少
const usedForYears = () => ({
  ...randomEvents(11, 900, '2023-01-01', '2026-12-20'),
  ...randomEvents(12, 60, '2026-12-21', '2027-12-31'),
});

test('查「今天」：只讀今天有的行程，不會把以前的全部讀一遍', async () => {
  const docs = {
    old1: { title: '兩年前的聚餐', startDate: '2024-11-02', endDate: '2024-11-02' },
    old2: { title: '去年的旅行', startDate: '2025-07-10', endDate: '2025-07-15' },
    old3: { title: '上個月', startDate: '2026-11-20', endDate: '2026-11-20' },
    yesterday: { title: '昨天', startDate: '2026-12-24', endDate: '2026-12-24' },
    trip: { title: '出國 (前天出發，後天回來)', startDate: '2026-12-23', endDate: '2026-12-27' },
    today: { title: '聖誕大餐', startDate: TODAY, endDate: TODAY, startTime: '18:00', endTime: '20:00' },
    tomorrow: { title: '明天', startDate: '2026-12-26', endDate: '2026-12-26' },
  };
  const col = fakeCollection(docs);
  const found = await loadEventDocs(col, TODAY, TODAY, noFallback);
  assert.deepEqual(ids(found), ['trip', 'today']);
  // 文件原封不動地傳回來：呼叫的地方照樣用 .data()、.ref (刪除 / 修改要用)
  assert.deepEqual(found[1].data(), docs.today);
  assert.equal(found[1].ref.id, 'today');
  // 4 次 count (2 次確認每筆都有 endDate、2 次問兩種讀法各幾筆) + 照結束日讀到 3 筆 (出國、今天、明天)
  // 原本的讀法是 6 筆 (明天以外全部)；這本行事曆很小所以沒差多少，差別在用久了以後 (下一個測試)
  assert.deepEqual(col.stats.queries.map((q) => q.name),
    ['count', 'count:endDate', 'count:startDate', 'count:endDate', 'get:endDate']);
  assert.equal(col.stats.reads, 7);
});

test('用了幾年的行事曆：每個常用的查詢都只讀一點點', async () => {
  const docs = usedForYears();
  const cases = [
    ['今天', TODAY, TODAY],
    ['本週', '2026-12-21', '2026-12-27'],
    ['本月行事曆', '2026-12-01', '2026-12-31'],
    ['未來 3 個月有沒有撞時間', TODAY, addDays(TODAY, 90)],
  ];
  for (const [name, rs, re] of cases) {
    const oldCol = fakeCollection(docs);
    const newCol = fakeCollection(docs);
    const expected = (await oldQuery(oldCol, re)).filter(callerKeeps(rs));
    const actual = await loadEventDocs(newCol, rs, re, noFallback);
    assert.deepEqual(plain(actual), plain(expected), name);
    assert.ok(oldCol.stats.reads > 800, `${name}：原本的讀法會把以前的都讀出來 (${oldCol.stats.reads})`);
    assert.ok(newCol.stats.reads < 100, `${name}：新的讀法應該只讀幾十筆，實際 ${newCol.stats.reads}`);
  }
});

test('兩種讀法挑少的：查以前的月份、或未來的行程比過去多，就照原本的讀', async () => {
  // 查很久以前的月份：那個月以後的行程很多，照開始日讀比較少
  const docs = usedForYears();
  const oldCol = fakeCollection(docs);
  const col = fakeCollection(docs);
  const expected = (await oldQuery(oldCol, '2023-03-31')).filter(callerKeeps('2023-03-01'));
  assert.deepEqual(plain(await loadEventDocs(col, '2023-03-01', '2023-03-31', noFallback)), plain(expected));
  assert.equal(col.stats.queries.at(-1).name, 'get:startDate');
  assert.equal(col.stats.reads, oldCol.stats.reads + 4);

  // 剛開始用、一次排了一整年的課：未來的行程比過去多，查「今天」照開始日讀比較少
  const fresh = {
    ...randomEvents(21, 5, '2026-12-01', '2026-12-24'),
    ...randomEvents(22, 200, '2026-12-26', '2027-12-31'),
  };
  const freshOld = fakeCollection(fresh);
  const freshCol = fakeCollection(fresh);
  const freshExpected = (await oldQuery(freshOld, TODAY)).filter(callerKeeps(TODAY));
  assert.deepEqual(plain(await loadEventDocs(freshCol, TODAY, TODAY, noFallback)), plain(freshExpected));
  assert.equal(freshCol.stats.queries.at(-1).name, 'get:startDate');
  assert.equal(freshCol.stats.reads, freshOld.stats.reads + 4);
});

test('跟原本的讀法比：亂數產生的行事曆、各種範圍，行程和順序完全一樣，最多只多讀 4 次', async () => {
  const ranges = [
    [TODAY, TODAY],                                    // 今天
    ['2026-12-26', '2026-12-26'],                      // 明天
    ['2026-12-21', '2026-12-27'],                      // 本週
    ['2026-12-01', '2026-12-31'],                      // 本月
    ['2026-12-01', '2026-12-99'],                      // 本月統計用的寫法 (月底一律寫 31，這裡故意更怪)
    [TODAY, addDays(TODAY, 90)],                       // 未來 3 個月
    ['2023-03-01', '2023-03-31'],                      // 很久以前的月份
    ['2030-01-01', '2030-12-31'],                      // 還沒有行程的未來
    ['2026-12-27', '2026-12-21'],                      // 開始比結束晚 (AI 亂給)
    ['abc', 'zzz'],                                    // 不是日期 (AI 亂給)
  ];
  let checked = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const docs = randomEvents(seed, 150 + seed * 60, '2021-01-01', '2028-06-30');
    for (const [rs, re] of ranges) {
      const oldCol = fakeCollection(docs);
      const newCol = fakeCollection(docs);
      const old = await oldQuery(oldCol, re);
      const actual = await loadEventDocs(newCol, rs, re, noFallback);
      const where = `seed=${seed} 範圍 ${rs}~${re}`;
      // 回傳的 = 原本查到的，扣掉範圍開始之前就結束的 (順序不變)
      assert.deepEqual(plain(actual), plain(old.filter(notEndedBefore(rs))), where);
      // 呼叫的地方再自己篩一次之後，跟原本完全一樣
      assert.deepEqual(plain(actual.filter(callerKeeps(rs))), plain(old.filter(callerKeeps(rs))), where);
      // 最差就是原本的讀取量 + 4 次 count
      assert.ok(newCol.stats.reads <= oldCol.stats.reads + 4, `${where}：${oldCol.stats.reads} → ${newCol.stats.reads}`);
      checked++;
    }
  }
  assert.equal(checked, 120);
});

test('不限制開始日 (生日清單、「完成 牙醫」這種找最近一筆的)：只讀今天以後還沒結束的', async () => {
  for (let seed = 1; seed <= 8; seed++) {
    const docs = { ...randomEvents(seed, 400, '2022-01-01', '2026-12-20'), ...randomEvents(seed + 50, 40, '2026-12-21', '2027-12-31') };
    // 原本：整本讀出來 (照文件 ID 排)，篩掉已經結束的，再照開始日排
    const oldCol = fakeCollection(docs);
    const expected = (await oldCol.get()).docs
      .filter(callerKeeps(TODAY))
      .sort((a, b) => a.data().startDate.localeCompare(b.data().startDate));
    const col = fakeCollection(docs);
    const actual = (await loadEventDocs(col, TODAY, null, { openEnded: true, ...noFallback }))
      .filter(callerKeeps(TODAY))
      .sort((a, b) => a.data().startDate.localeCompare(b.data().startDate));
    assert.deepEqual(plain(actual), plain(expected), `seed=${seed}`);
    // 不用比兩種讀法，只要 2 次確認
    assert.deepEqual(col.stats.queries.map((q) => q.name), ['count', 'count:endDate', 'get:endDate']);
    assert.equal(oldCol.stats.reads, 440);
    assert.ok(col.stats.reads < 60, `應該只讀幾十筆，實際 ${col.stats.reads}`);
  }
  // 很久以後才開始的行程也要 (沒有開始日的上限)
  const col = fakeCollection({
    far: { title: '十年後', startDate: '2036-01-01', endDate: '2036-01-01' },
    ended: { title: '昨天', startDate: '2026-12-24', endDate: '2026-12-24' },
  });
  assert.deepEqual(ids(await loadEventDocs(col, TODAY, null, { openEnded: true, ...quiet })), ['far']);
});

test('有行程沒有 endDate：用原本的讀法，沒有 endDate 的也照樣傳回去給呼叫的地方決定', async () => {
  const base = usedForYears();
  const legacy = {
    沒有欄位: { title: '倒垃圾', startDate: TODAY, startTime: '20:00', endTime: '20:15' },
    空字串: { title: '倒垃圾', startDate: TODAY, endDate: '' },
    是null: { title: '倒垃圾', startDate: TODAY, endDate: null },
    是數字: { title: '倒垃圾', startDate: TODAY, endDate: 20261225 },
    很久以前的: { title: '舊資料', startDate: '2021-01-05' },
  };
  for (const [name, doc] of Object.entries(legacy)) {
    const docs = { ...base, legacyDoc: doc };
    for (const opts of [{}, { openEnded: true }]) {
      const warns = [];
      const col = fakeCollection(docs);
      const actual = await loadEventDocs(col, TODAY, TODAY, { ...opts, warn: (...m) => warns.push(m.join(' ')), label: '測試' });
      const old = opts.openEnded ? (await fakeCollection(docs).get()).docs : await oldQuery(fakeCollection(docs), TODAY);
      const byStartThenId = (a, b) => (a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
      assert.deepEqual(plain(actual), plain(old.filter(notEndedBefore(TODAY))).sort(byStartThenId), name);
      assert.ok(actual.some((d) => d.id === 'legacyDoc'), `${name}：沒有 endDate 的不能被吃掉`);
      assert.equal(col.stats.queries.at(-1).name, opts.openEnded ? 'get' : 'get:startDate', name);
      assert.equal(warns.length, 1, name);
      assert.match(warns[0], /^\[測試\] 有行程沒有 endDate/);
    }
  }
});

test('count 或新的讀法出錯：用原本的讀法，照樣查得到', async () => {
  const docs = usedForYears();
  const expected = plain((await oldQuery(fakeCollection(docs), TODAY)).filter(notEndedBefore(TODAY)));
  for (const broken of ['count', 'count:endDate', 'count:startDate', 'get:endDate']) {
    const warns = [];
    const col = fakeCollection(docs, { fail: (name) => name === broken });
    const actual = await loadEventDocs(col, TODAY, TODAY, { warn: (...m) => warns.push(m.join(' ')) });
    assert.deepEqual(plain(actual), expected, broken);
    assert.equal(col.stats.queries.at(-1).name, 'get:startDate', broken);
    assert.equal(warns.length, 1, broken);
    assert.match(warns[0], /^\[events\] 只讀近期行程失敗/);
  }
  // 連原本的讀法也失敗：把錯誤丟出去，不能假裝成「沒有行程」
  const dead = fakeCollection(docs, { fail: () => true });
  await assert.rejects(loadEventDocs(dead, TODAY, TODAY, quiet), /get:startDate failed/);
});

test('日期不是字串 (AI 查行程沒給日期)：跟原本一樣 —— 沒給開始就不篩結束日，沒給結束就是錯誤', async () => {
  const docs = usedForYears();
  // 沒給開始日：原本是「endDate < undefined」永遠不成立，所以開始日在範圍內的全部都留著
  const col = fakeCollection(docs);
  const actual = await loadEventDocs(col, undefined, TODAY, noFallback);
  assert.deepEqual(plain(actual), plain(await oldQuery(fakeCollection(docs), TODAY)));
  assert.deepEqual(col.stats.queries.map((q) => q.name), ['get:startDate']);
  // 沒給結束日：原本 where('startDate', '<=', undefined) 會直接丟錯誤 (AI 會收到錯誤訊息再重問)
  for (const bad of [undefined, null, 20261225]) {
    const c = fakeCollection(docs);
    await assert.rejects(loadEventDocs(c, TODAY, bad, noFallback), /只支援拿字串來比/);
    assert.equal(c.stats.reads, 0);
  }
});

test('空的行事曆、開始日不是字串的資料、兩種讀法一樣多', async () => {
  assert.deepEqual(await loadEventDocs(fakeCollection({}), TODAY, TODAY, noFallback), []);
  assert.deepEqual(await loadEventDocs(fakeCollection({}), TODAY, null, { openEnded: true, ...noFallback }), []);
  const col = fakeCollection({
    ok: { title: '正常', startDate: TODAY, endDate: TODAY },
    noStart: { title: '沒有開始日', endDate: TODAY },
    numStart: { title: '開始日是數字', startDate: 20261225, endDate: TODAY },
  });
  // 照開始日查本來就查不到「開始日不是字串」的，照結束日讀的時候也要一樣
  assert.deepEqual(ids(await loadEventDocs(col, TODAY, TODAY, noFallback)), ['ok']);
  // 一樣多的時候用原本的讀法
  const tie = fakeCollection({
    past: { title: '昨天', startDate: '2026-12-24', endDate: '2026-12-24' },
    future: { title: '明天', startDate: '2026-12-26', endDate: '2026-12-26' },
  });
  assert.deepEqual(ids(await loadEventDocs(tie, TODAY, TODAY, noFallback)), []);
  assert.equal(tie.stats.queries.at(-1).name, 'get:startDate');
});

test('超過 1000 筆的行事曆：count 每 1000 筆才算 1 次讀取', async () => {
  const docs = { ...randomEvents(3, 3000, '2019-01-01', '2026-12-20'), ...randomEvents(4, 30, '2026-12-21', '2027-06-30') };
  const col = fakeCollection(docs);
  const actual = await loadEventDocs(col, TODAY, TODAY, noFallback);
  assert.deepEqual(plain(actual), plain((await oldQuery(fakeCollection(docs), TODAY)).filter(callerKeeps(TODAY))));
  // 整本 3030 筆 → 4 次；都有 endDate → 4 次；開始日在今天以前的約 3000 筆 → 4 次；還沒結束的幾十筆 → 1 次
  assert.deepEqual(col.stats.queries.slice(0, 4).map((q) => q.cost), [4, 4, 4, 1]);
  assert.ok(col.stats.reads < 80, `3000 多筆的行事曆查今天只該讀幾十筆，實際 ${col.stats.reads}`);
});
