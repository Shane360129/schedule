// 搜尋行程的測試（純函式，不需要瀏覽器或資料庫）
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseQuery, eventMatches, searchEvents, splitHighlight, snippetAround } from '../src/lib/eventSearch.js';

const TODAY = '2026-12-18';
const ev = (id, title, startDate, extra = {}) => ({
  id, title, startDate, endDate: startDate, isAllDay: true, startTime: '', endTime: '', description: '', ...extra,
});

const EVENTS = [
  ev('past-dentist-old', '牙醫回診', '2026-06-13', { description: '洗牙，記得帶健保卡' }),
  ev('past-dentist', '牙醫回診', '2026-11-28', { description: '拔智齒後回診' }),
  ev('past-trip', '台中小旅行', '2026-12-05', { endDate: '2026-12-06' }),
  ev('today-dinner', '晚餐約會', '2026-12-18', { isAllDay: false, startTime: '19:00', endTime: '21:00', description: '訂位 Bistro 88' }),
  ev('today-allday', '大掃除約會前準備', '2026-12-18'),
  ev('ongoing', '出差高雄', '2026-12-16', { endDate: '2026-12-19' }),
  ev('ended-yesterday', '出差台南', '2026-12-15', { endDate: '2026-12-17' }),
  ev('future-report', '回診拿報告', '2027-01-15', { isAllDay: false, startTime: '09:30', endTime: '10:00' }),
  ev('yoga-1', '瑜珈課', '2026-12-08', { recurringGroup: 'g1', isAllDay: false, startTime: '20:00' }),
  ev('yoga-2', '瑜珈課', '2026-12-15', { recurringGroup: 'g1', isAllDay: false, startTime: '20:00' }),
  ev('yoga-3', '瑜珈課', '2026-12-22', { recurringGroup: 'g1', isAllDay: false, startTime: '20:00' }),
  ev('yoga-4', '瑜珈課', '2026-12-29', { recurringGroup: 'g1', isAllDay: false, startTime: '20:00' }),
  ev('yoga-5', '瑜珈課', '2027-01-05', { recurringGroup: 'g1', isAllDay: false, startTime: '20:00' }),
  ev('abc', 'ABC 英文課', '2027-02-01'),
  { id: 'no-date', title: '牙醫（壞資料，沒有日期）' },
  null,
];

const idsOf = (rows) => rows.map((r) => r.event.id);

test('parseQuery：去頭尾空白、用空白切開、全形半形與大小寫視為相同', () => {
  assert.deepEqual(parseQuery('  牙醫   回診 '), ['牙醫', '回診']);
  assert.deepEqual(parseQuery('ＡＢＣ　Def'), ['abc', 'def']); // 全形英文、全形空白
  assert.deepEqual(parseQuery(''), []);
  assert.deepEqual(parseQuery('   '), []);
  assert.deepEqual(parseQuery(null), []);
});

test('eventMatches：標題或說明有就算；多個關鍵字要全部出現', () => {
  const e = EVENTS[0];
  assert.equal(eventMatches(e, ['牙醫']), true);
  assert.equal(eventMatches(e, ['健保卡']), true); // 在說明裡
  assert.equal(eventMatches(e, ['牙醫', '健保卡']), true); // 一個在標題、一個在說明
  assert.equal(eventMatches(e, ['牙醫', '報告']), false);
  assert.equal(eventMatches(e, []), false);
  assert.equal(eventMatches(null, ['牙醫']), false);
  assert.equal(eventMatches({ title: undefined, description: undefined }, ['x']), false);
});

test('沒輸入、只輸入空白、或找不到：回傳空結果', () => {
  for (const q of ['', '   ', '完全不存在的字']) {
    const r = searchEvents(EVENTS, q, TODAY);
    assert.equal(r.total, 0);
    assert.deepEqual(r.upcoming, []);
    assert.deepEqual(r.past, []);
  }
  assert.equal(searchEvents(null, '牙醫', TODAY).total, 0);
  assert.equal(searchEvents(undefined, '牙醫', TODAY).total, 0);
});

test('分成「即將到來」（由近到遠）和「已過去」（最近的在最上面）', () => {
  const r = searchEvents(EVENTS, '回診', TODAY);
  assert.equal(r.total, 3);
  assert.deepEqual(idsOf(r.upcoming), ['future-report']);
  assert.deepEqual(idsOf(r.past), ['past-dentist', 'past-dentist-old']);
});

test('今天的、還在進行中的跨日行程算「即將到來」；昨天結束的算「已過去」', () => {
  const r = searchEvents(EVENTS, '出差', TODAY);
  assert.deepEqual(idsOf(r.upcoming), ['ongoing']);
  assert.deepEqual(idsOf(r.past), ['ended-yesterday']);
  const today = searchEvents(EVENTS, '約會', TODAY);
  // 同一天：全天的排前面，有時間的排後面
  assert.deepEqual(idsOf(today.upcoming), ['today-allday', 'today-dinner']);
  assert.deepEqual(today.past, []);
});

test('說明裡的字也找得到；英文不分大小寫', () => {
  assert.deepEqual(idsOf(searchEvents(EVENTS, 'bistro', TODAY).upcoming), ['today-dinner']);
  assert.deepEqual(idsOf(searchEvents(EVENTS, 'ａｂｃ', TODAY).upcoming), ['abc']);
  assert.deepEqual(idsOf(searchEvents(EVENTS, '智齒', TODAY).past), ['past-dentist']);
});

test('重複行程在每一區只留一列，並記下共有幾次', () => {
  const r = searchEvents(EVENTS, '瑜珈', TODAY);
  assert.equal(r.total, 5);
  assert.equal(r.upcoming.length, 1);
  assert.equal(r.upcoming[0].event.id, 'yoga-3'); // 最近的下一次
  assert.equal(r.upcoming[0].count, 3);
  assert.equal(r.past.length, 1);
  assert.equal(r.past[0].event.id, 'yoga-2'); // 最近的上一次
  assert.equal(r.past[0].count, 2);
  // 不是重複行程的，count 一律是 1
  assert.ok(searchEvents(EVENTS, '回診', TODAY).past.every((row) => row.count === 1));
});

test('壞資料（沒有日期、null）不會讓搜尋壞掉，也不會出現在結果裡', () => {
  const r = searchEvents(EVENTS, '牙醫', TODAY);
  assert.equal(r.total, 2);
  assert.ok(!idsOf([...r.upcoming, ...r.past]).includes('no-date'));
});

test('日期不是文字的壞資料（數字、物件）會被略過；結束日期不是文字就當成只有開始那一天', () => {
  const list = [
    { id: 'num-date', title: '怪資料', startDate: 20261220 },
    { id: 'obj-date', title: '怪資料', startDate: { seconds: 1797552000 } },
    { id: 'odd-end', title: '怪資料', startDate: '2026-12-01', endDate: { seconds: 1797552000 } },
    { id: 'ok', title: '怪資料', startDate: '2026-12-25', endDate: '2026-12-25' },
  ];
  const r = searchEvents(list, '怪資料', TODAY);
  assert.equal(r.total, 2);
  assert.deepEqual(idsOf(r.upcoming), ['ok']);
  assert.deepEqual(idsOf(r.past), ['odd-end']);
});

test('沒有 endDate 的舊資料：用開始日期判斷過去或未來', () => {
  const list = [
    { id: 'old', title: '舊行程', startDate: '2026-12-01' },
    { id: 'new', title: '舊行程', startDate: '2026-12-30' },
  ];
  const r = searchEvents(list, '舊行程', TODAY);
  assert.deepEqual(idsOf(r.upcoming), ['new']);
  assert.deepEqual(idsOf(r.past), ['old']);
});

test('不會改到傳進來的陣列', () => {
  const copy = EVENTS.map((e) => (e ? { ...e } : e));
  searchEvents(EVENTS, '回診', TODAY);
  assert.deepEqual(EVENTS, copy);
});

test('splitHighlight：把命中的字切出來，其餘原樣保留', () => {
  assert.deepEqual(splitHighlight('牙醫回診', ['回診']), [
    { text: '牙醫', hit: false },
    { text: '回診', hit: true },
  ]);
  assert.deepEqual(splitHighlight('ABC 英文課', ['abc']), [
    { text: 'ABC', hit: true },
    { text: ' 英文課', hit: false },
  ]);
  assert.deepEqual(splitHighlight('晚餐約會', ['午餐']), [{ text: '晚餐約會', hit: false }]);
  assert.deepEqual(splitHighlight('晚餐約會', []), [{ text: '晚餐約會', hit: false }]);
  assert.deepEqual(splitHighlight('', ['x']), [{ text: '', hit: false }]);
  // 關鍵字裡有正規表示式的特殊符號也不會出錯
  assert.deepEqual(splitHighlight('價格 (含稅) 100+', ['(含稅)', '100+']), [
    { text: '價格 ', hit: false },
    { text: '(含稅)', hit: true },
    { text: ' ', hit: false },
    { text: '100+', hit: true },
  ]);
  // 切完再接回去一定等於原字串
  const src = '週末 Weekend 小旅行 weekend';
  assert.equal(splitHighlight(src, ['weekend', '旅行']).map((p) => p.text).join(''), src);
});

test('snippetAround：短的整段顯示，長的取命中附近的一小段', () => {
  assert.equal(snippetAround('洗牙，記得帶健保卡', ['健保卡']), '洗牙，記得帶健保卡');
  assert.equal(snippetAround('', ['x']), '');
  assert.equal(snippetAround(null, ['x']), '');
  const long = `${'前面很長的一段說明文字'.repeat(6)}關鍵字在這裡${'後面也很長的說明文字'.repeat(8)}`;
  const s = snippetAround(long, ['關鍵字']);
  assert.ok(s.startsWith('…'));
  assert.ok(s.endsWith('…'));
  assert.ok(s.includes('關鍵字在這裡'));
  assert.ok(s.length <= 10 + 44 + 2);
  // 沒命中（關鍵字只在標題裡）：從頭取一段
  const head = snippetAround(long, ['不在說明裡']);
  assert.ok(head.startsWith('前面很長'));
  assert.ok(head.endsWith('…'));
  // 換行、多個空白收成一個空白
  assert.equal(snippetAround('第一行\n\n  第二行', ['第二']), '第一行 第二行');
});
