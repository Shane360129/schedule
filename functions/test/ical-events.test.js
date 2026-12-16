// 匯出時「要讀哪些行程」的測試 (純 Node，不需要 Firebase；在 functions/ 底下跑 npm test)
// 用假的 collection (test/fake-collection.js) 代替 Firestore，順便算每次匯出讀了幾筆。
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadIcalEvents } = require('../ical-events');
const { fakeCollection } = require('./fake-collection');

// 原本的讀法 (改之前 exportIcal 裡的那一段)：新的讀法篩出來的結果要跟它一模一樣
async function loadTheOldWay(col, rangeStart, rangeEnd) {
  const eventsSnap = await col.where('startDate', '<=', rangeEnd).get();
  const events = [];
  eventsSnap.forEach((d) => {
    const e = d.data();
    if ((e.endDate || e.startDate) < rangeStart) return;
    events.push({ _eventId: d.id, ...e });
  });
  return events;
}

const DAY = 86400000;
const addDays = (s, n) => new Date(Date.parse(s + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
// 訂閱的範圍：今天往前 90 天 ~ 往後 2 年 (跟 index.js 的 ICAL_PAST_DAYS / ICAL_FUTURE_DAYS 一樣)
const TODAY = '2026-12-16';
const RANGE_START = addDays(TODAY, -90);
const RANGE_END = addDays(TODAY, 730);

// 固定種子的亂數，每次跑結果一樣
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const ID_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
// from ~ to 之間亂數產生 n 筆行程：大多是單日，有些跨幾天，少數跨好幾個月
function randomEvents(seed, n, from, to) {
  const r = rng(seed);
  const span = Math.round((Date.parse(to) - Date.parse(from)) / DAY);
  const docs = {};
  for (let i = 0; i < n; i++) {
    const id = Array.from({ length: 20 }, () => ID_CHARS[Math.floor(r() * ID_CHARS.length)]).join('');
    const start = addDays(from, Math.floor(r() * span));
    const k = r();
    const len = k < 0.8 ? 0 : k < 0.94 ? 1 + Math.floor(r() * 9) : k < 0.98 ? 20 + Math.floor(r() * 100) : 200 + Math.floor(r() * 900);
    docs[id] = { title: `行程 ${i}`, startDate: start, endDate: addDays(start, len), isAllDay: r() < 0.4, eventType: 'common' };
  }
  return docs;
}
const quiet = { warn: () => {} };

test('只讀近期的：很久以前就結束的行程不會被讀到', async () => {
  const docs = {
    old1: { title: '兩年前的聚餐', startDate: '2024-11-02', endDate: '2024-11-02' },
    old2: { title: '去年的旅行', startDate: '2025-07-10', endDate: '2025-07-15' },
    old3: { title: '四個月前', startDate: '2026-08-10', endDate: '2026-08-10' },
    recent: { title: '上個月', startDate: '2026-11-20', endDate: '2026-11-20' },
    today: { title: '今天', startDate: TODAY, endDate: TODAY },
    next: { title: '明年', startDate: '2027-03-01', endDate: '2027-03-02' },
  };
  const col = fakeCollection(docs);
  const events = await loadIcalEvents(col, RANGE_START, RANGE_END);
  assert.deepEqual(events.map((e) => e._eventId), ['recent', 'today', 'next']);
  assert.deepEqual(events[2], { _eventId: 'next', title: '明年', startDate: '2027-03-01', endDate: '2027-03-02' });
  // 2 次確認 (count) + 3 筆近期的行程；原本的讀法是 6 筆全部讀
  assert.deepEqual(col.stats.queries.map((q) => q.name), ['count', 'count:endDate', 'get:endDate']);
  assert.equal(col.stats.reads, 5);
});

test('跨很多天的行程不會漏：很久以前開始、現在還沒結束的照樣匯出', async () => {
  const col = fakeCollection({
    abroad: { title: '出國唸書', startDate: '2025-09-01', endDate: '2027-06-30' },
    renovation: { title: '裝潢', startDate: '2026-03-01', endDate: RANGE_START }, // 剛好在範圍第一天結束
    ended: { title: '早就結束', startDate: '2026-03-01', endDate: addDays(RANGE_START, -1) },
  });
  const events = await loadIcalEvents(col, RANGE_START, RANGE_END);
  assert.deepEqual(events.map((e) => e._eventId), ['abroad', 'renovation']);
});

test('範圍之後才開始的行程不匯出 (剛好在最後一天開始的要)', async () => {
  const col = fakeCollection({
    lastDay: { title: '兩年後', startDate: RANGE_END, endDate: addDays(RANGE_END, 3) },
    tooFar: { title: '更久以後', startDate: addDays(RANGE_END, 1), endDate: addDays(RANGE_END, 1) },
  });
  assert.deepEqual((await loadIcalEvents(col, RANGE_START, RANGE_END)).map((e) => e._eventId), ['lastDay']);
});

test('順序跟原本一樣：照開始日，同一天照文件 ID', async () => {
  const col = fakeCollection({
    b: { title: '1', startDate: '2026-12-25', endDate: '2026-12-31' },
    a: { title: '2', startDate: '2026-12-25', endDate: '2026-12-25' },
    Z: { title: '3', startDate: '2026-12-25', endDate: '2026-12-26' },
    long: { title: '4', startDate: '2026-01-01', endDate: '2027-12-31' },
    c: { title: '5', startDate: '2026-12-24', endDate: '2027-01-05' },
  });
  // 用結束日查回來的順序是照結束日排的，要重新排成照開始日
  assert.deepEqual((await loadIcalEvents(col, RANGE_START, RANGE_END)).map((e) => e._eventId), ['long', 'c', 'Z', 'a', 'b']);
});

test('跟原本的讀法比：亂數產生的行事曆、各種範圍，篩出來的行程和順序完全一樣，而且讀得比較少', async () => {
  const ranges = [
    [RANGE_START, RANGE_END],                         // 訂閱
    ['2026-05-01', addDays('2026-05-01', 31)],        // 「匯出 5月」
    ['2023-03-01', addDays('2023-03-01', 31)],        // 很久以前的月份
    ['2030-01-01', '2030-12-31'],                     // 還沒有行程的未來
    [TODAY, TODAY],
    ['abc', 'NaN-NaN-NaN'],                           // 網址上亂填的日期
  ];
  for (let seed = 1; seed <= 12; seed++) {
    const docs = randomEvents(seed, 150 + seed * 60, '2021-01-01', '2028-06-30');
    for (const [rs, re] of ranges) {
      const oldCol = fakeCollection(docs);
      const newCol = fakeCollection(docs);
      const expected = await loadTheOldWay(oldCol, rs, re);
      const actual = await loadIcalEvents(newCol, rs, re, { warn: (m) => assert.fail(`不該退回原本的讀法：${m}`) });
      assert.deepEqual(actual, expected, `seed=${seed} 範圍 ${rs}~${re}`);
      if (rs === RANGE_START) {
        assert.ok(newCol.stats.reads < oldCol.stats.reads / 2,
          `訂閱的範圍應該少讀一半以上：${oldCol.stats.reads} → ${newCol.stats.reads}`);
      }
    }
  }
});

test('有行程沒有 endDate：退回原本的讀法，一筆都不漏', async () => {
  const base = randomEvents(99, 200, '2023-01-01', '2027-12-31');
  const legacy = {
    沒有欄位: { title: '倒垃圾', startDate: '2026-12-20', startTime: '20:00', endTime: '20:15' },
    空字串: { title: '倒垃圾', startDate: '2026-12-20', endDate: '' },
    是null: { title: '倒垃圾', startDate: '2026-12-20', endDate: null },
    是數字: { title: '倒垃圾', startDate: '2026-12-20', endDate: 20261220 },
    很久以前的: { title: '舊資料', startDate: '2021-01-05' },
  };
  for (const [name, doc] of Object.entries(legacy)) {
    const docs = { ...base, legacyDoc: doc };
    const warns = [];
    const col = fakeCollection(docs);
    const events = await loadIcalEvents(col, RANGE_START, RANGE_END, { warn: (...m) => warns.push(m.join(' ')) });
    assert.deepEqual(events, await loadTheOldWay(fakeCollection(docs), RANGE_START, RANGE_END), name);
    assert.equal(events.some((e) => e._eventId === 'legacyDoc'), name !== '很久以前的', name);
    assert.deepEqual(col.stats.queries.map((q) => q.name), ['count', 'count:endDate', 'get:startDate'], name);
    assert.equal(warns.length, 1, name);
    assert.match(warns[0], /沒有 endDate/);
  }
});

test('新的讀法出錯 (count 或查詢失敗)：退回原本的讀法，照樣匯出', async () => {
  const docs = randomEvents(7, 120, '2024-01-01', '2027-12-31');
  const expected = await loadTheOldWay(fakeCollection(docs), RANGE_START, RANGE_END);
  for (const broken of ['count', 'count:endDate', 'get:endDate']) {
    const warns = [];
    const col = fakeCollection(docs, { fail: (name) => name === broken });
    const events = await loadIcalEvents(col, RANGE_START, RANGE_END, { warn: (...m) => warns.push(m.join(' ')) });
    assert.deepEqual(events, expected, broken);
    assert.equal(warns.length, 1, broken);
    assert.match(warns[0], /只讀近期行程失敗/);
  }
  // 連原本的讀法也失敗：把錯誤丟出去 (exportIcal 會回 500)，不能假裝成「沒有行程」
  const dead = fakeCollection(docs, { fail: () => true });
  await assert.rejects(loadIcalEvents(dead, RANGE_START, RANGE_END, quiet), /get:startDate failed/);
});

test('空的行事曆、開始日不是字串的資料', async () => {
  assert.deepEqual(await loadIcalEvents(fakeCollection({}), RANGE_START, RANGE_END, quiet), []);
  const col = fakeCollection({
    ok: { title: '正常', startDate: '2026-12-25', endDate: '2026-12-25' },
    noStart: { title: '沒有開始日', endDate: '2026-12-25' },
    numStart: { title: '開始日是數字', startDate: 20261225, endDate: '2026-12-25' },
  });
  assert.deepEqual((await loadIcalEvents(col, RANGE_START, RANGE_END, quiet)).map((e) => e._eventId), ['ok']);
});

test('超過 1000 筆的行事曆：確認用的 count 每 1000 筆才算 1 次讀取', async () => {
  const docs = randomEvents(3, 3000, '2019-01-01', '2026-06-30'); // 全部都是半年前以前開始的
  const col = fakeCollection(docs);
  const events = await loadIcalEvents(col, RANGE_START, RANGE_END, quiet);
  assert.deepEqual(events, await loadTheOldWay(fakeCollection(docs), RANGE_START, RANGE_END));
  const [all, withEnd, get] = col.stats.queries;
  assert.deepEqual([all.cost, withEnd.cost], [3, 3]);
  assert.equal(get.cost, Math.max(1, Object.values(docs).filter((d) => d.endDate >= RANGE_START).length));
  assert.ok(col.stats.reads < 300, `3000 筆的行事曆這次只該讀幾十筆，實際 ${col.stats.reads}`);
});
