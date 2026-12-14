// .ics 匯出格式的測試 (純 Node，不需要 Firebase；在 functions/ 底下跑 npm test)
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { buildICS, icsEscape, icsFold } = require('../ical');
const { FIXTURE, buildSample } = require('./ical-sample');

const unfold = (ics) => ics.replace(/\r\n /g, '');
const linesOf = (ics) => unfold(ics).split('\r\n');
// 把 VEVENT 切開，每筆回傳它自己的屬性行 (不含 VALARM 裡的)
function eventsOf(ics) {
  const out = [];
  let cur = null;
  let nested = 0;
  for (const line of linesOf(ics)) {
    if (line === 'BEGIN:VEVENT') { cur = { own: [], alarm: [] }; continue; }
    if (line === 'END:VEVENT') { out.push(cur); cur = null; continue; }
    if (!cur) continue;
    if (line.startsWith('BEGIN:')) { nested++; continue; }
    if (line.startsWith('END:')) { nested--; continue; }
    (nested ? cur.alarm : cur.own).push(line);
  }
  return out;
}
const prop = (lines, name) => {
  const hit = lines.find((l) => l.startsWith(name + ':') || l.startsWith(name + ';'));
  return hit === undefined ? undefined : hit.slice(hit.indexOf(':') + 1);
};

test('樣本檔跟目前的匯出格式一致 (格式改了要同步 CIM)', () => {
  const eol = (s) => s.replace(/\r\n/g, '\n');
  const expected = fs.existsSync(FIXTURE) ? fs.readFileSync(FIXTURE, 'utf8') : '';
  assert.equal(
    eol(buildSample()), eol(expected),
    '匯出格式跟 test/fixtures/bibi-export.ics 不一樣。確認是預期的修改後：' +
    '(1) npm run ical:sample 重新產生樣本檔；' +
    '(2) 把樣本檔複製到 CIM 的 test/fixtures/bibi-export.ics，在 CIM 跑 npm test，確認 CIM 的「我的行事曆」還讀得懂。',
  );
});

test('每行以 CRLF 結尾、不超過 75 bytes，折行不會切壞中文字', () => {
  const ics = buildSample();
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.ok(!/[^\r]\n/.test(ics), '不能有單獨的 LF');
  for (const line of ics.split('\r\n')) {
    assert.ok(Buffer.byteLength(line, 'utf8') <= 75, `超過 75 bytes：${line}`);
    assert.ok(!line.includes('\uFFFD'), `切壞了字元：${line}`);
  }
  const long = eventsOf(ics).find((e) => prop(e.own, 'UID') === 'ev-long@bibi-schedule');
  assert.equal(
    prop(long.own, 'SUMMARY'),
    '買牛奶，雞蛋\\; 麵包\\, 還有路徑 C:\\\\temp 以及一個非常非常非常非常長的標題用來測試折行',
  );
});

test('誰的行程：個人行程標題加【名字】，每筆都有 CATEGORIES', () => {
  const byUid = Object.fromEntries(eventsOf(buildSample()).map((e) => [prop(e.own, 'UID').split('@')[0], e.own]));
  assert.equal(prop(byUid['ev-timed'], 'SUMMARY'), '【小美】看牙醫');
  assert.equal(prop(byUid['ev-timed'], 'CATEGORIES'), '小美');
  assert.equal(prop(byUid['ev-multiday'], 'SUMMARY'), '【阿明】京都旅行');
  assert.equal(prop(byUid['ev-allday'], 'SUMMARY'), '繳房租');
  assert.equal(prop(byUid['ev-allday'], 'CATEGORIES'), '共同');
});

test('備註保留換行與標點；每筆行程自己的 DESCRIPTION 最多一行', () => {
  const events = eventsOf(buildSample());
  const timed = events.find((e) => prop(e.own, 'UID') === 'ev-timed@bibi-schedule');
  assert.equal(prop(timed.own, 'DESCRIPTION'), '記得帶健保卡\\n掛號費 150，找零\\; 先打電話');
  for (const e of events) {
    assert.ok(e.own.filter((l) => l.startsWith('DESCRIPTION')).length <= 1);
  }
});

test('時間：有時間的帶 TZID、整天的 DTEND 是隔天、沒有 endDate 用開始日、跨午夜', () => {
  const byUid = Object.fromEntries(eventsOf(buildSample()).map((e) => [prop(e.own, 'UID').split('@')[0], e.own]));
  assert.ok(byUid['ev-timed'].includes('DTSTART;TZID=Asia/Taipei:20270105T143000'));
  assert.ok(byUid['ev-timed'].includes('DTEND;TZID=Asia/Taipei:20270105T153000'));
  assert.ok(byUid['ev-allday'].includes('DTSTART;VALUE=DATE:20270110'));
  assert.ok(byUid['ev-allday'].includes('DTEND;VALUE=DATE:20270111'));
  assert.ok(byUid['ev-multiday'].includes('DTEND;VALUE=DATE:20270124'));
  assert.ok(byUid['ev-noend'].includes('DTEND;TZID=Asia/Taipei:20270106T201500'));
  assert.ok(byUid['ev-overnight'].includes('DTSTART;TZID=Asia/Taipei:20270130T220000'));
  assert.ok(byUid['ev-overnight'].includes('DTEND;TZID=Asia/Taipei:20270131T060000'));
});

test('提醒：有時間的行程前 30 分鐘、整天的當天 9:00，放在 VALARM 裡', () => {
  for (const e of eventsOf(buildSample())) {
    const allDay = e.own.some((l) => l.startsWith('DTSTART;VALUE=DATE'));
    assert.deepEqual(e.alarm.slice(0, 2), ['ACTION:DISPLAY', allDay ? 'TRIGGER:PT9H' : 'TRIGGER:-PT30M']);
    assert.equal(prop(e.alarm, 'DESCRIPTION'), prop(e.own, 'SUMMARY'));
  }
});

test('已取消、沒有標題、沒有開始日的行程不匯出', () => {
  const uids = eventsOf(buildSample()).map((e) => prop(e.own, 'UID').split('@')[0]);
  assert.deepEqual(uids, ['ev-timed', 'ev-allday', 'ev-multiday', 'ev-long', 'ev-noend', 'ev-overnight']);
  assert.equal(eventsOf(buildICS([{ _eventId: 'x', title: '沒有日期' }])).length, 0);
});

test('沒給 ownerLabelOf：不加【名字】也不寫 CATEGORIES', () => {
  const [e] = eventsOf(buildICS([{ _eventId: 'x', title: '看牙醫', eventType: 'me', startDate: '2027-01-05', isAllDay: true }]));
  assert.equal(prop(e.own, 'SUMMARY'), '看牙醫');
  assert.equal(prop(e.own, 'CATEGORIES'), undefined);
});

test('icsEscape / icsFold', () => {
  assert.equal(icsEscape('a\\b;c,d\r\ne\nf'), 'a\\\\b\\;c\\,d\\ne\\nf');
  assert.equal(icsFold('short'), 'short');
  const line = 'SUMMARY:' + '行'.repeat(60); // 8 + 180 bytes
  const folded = icsFold(line);
  assert.equal(folded.replace(/\r\n /g, ''), line);
  const parts = folded.split('\r\n');
  assert.ok(parts.length > 1);
  parts.forEach((p) => assert.ok(Buffer.byteLength(p, 'utf8') <= 75));
});
