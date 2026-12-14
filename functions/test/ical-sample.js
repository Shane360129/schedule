// 固定的範例行程 → .ics 樣本檔 (test/fixtures/bibi-export.ics)。
// 同一份樣本檔也放在 CIM 的 test/fixtures/bibi-export.ics，CIM 的測試拿它確認「讀得懂 BiBi 的匯出」。
// 匯出格式改了：npm run ical:sample 重新產生，再把檔案複製到 CIM 並跑 CIM 的 npm test。

'use strict';

const fs = require('fs');
const path = require('path');
const { buildICS } = require('../ical');

const FIXTURE = path.join(__dirname, 'fixtures', 'bibi-export.ics');
const SAMPLE_NOW = new Date('2027-01-01T00:00:00Z');

// 涵蓋 CIM 會讀到的各種情況：有時間 / 整天 / 跨天、誰的行程、備註的標點與換行、很長的標題、
// 沒有 endDate、跨午夜，以及不該出現在輸出裡的 (已取消、沒有標題)
const SAMPLE_EVENTS = [
  { _eventId: 'ev-timed', title: '看牙醫', eventType: 'me', description: '記得帶健保卡\n掛號費 150，找零; 先打電話',
    startDate: '2027-01-05', endDate: '2027-01-05', startTime: '14:30', endTime: '15:30', isAllDay: false },
  { _eventId: 'ev-allday', title: '繳房租', eventType: 'common',
    startDate: '2027-01-10', endDate: '2027-01-10', isAllDay: true },
  { _eventId: 'ev-multiday', title: '京都旅行', eventType: 'partner', description: '機票已訂',
    startDate: '2027-01-20', endDate: '2027-01-23', isAllDay: true },
  { _eventId: 'ev-long', title: '買牛奶，雞蛋; 麵包, 還有路徑 C:\\temp 以及一個非常非常非常非常長的標題用來測試折行', eventType: 'common',
    startDate: '2027-01-12', endDate: '2027-01-12', startTime: '09:00', endTime: '09:30', isAllDay: false },
  { _eventId: 'ev-noend', title: '倒垃圾', eventType: 'me',
    startDate: '2027-01-06', startTime: '20:00', endTime: '20:15' },
  { _eventId: 'ev-overnight', title: '跨年夜班', eventType: 'partner',
    startDate: '2027-01-30', endDate: '2027-01-31', startTime: '22:00', endTime: '06:00', isAllDay: false },
  { _eventId: 'ev-cancelled', title: '取消的聚餐', eventType: 'common', status: 'cancelled',
    startDate: '2027-01-15', endDate: '2027-01-15', isAllDay: true },
  { _eventId: 'ev-notitle', title: '', eventType: 'common',
    startDate: '2027-01-16', endDate: '2027-01-16', isAllDay: true },
];

const SAMPLE_OWNERS = { me: '小美', partner: '阿明' };

function buildSample() {
  return buildICS(SAMPLE_EVENTS, {
    now: SAMPLE_NOW,
    ownerLabelOf: (e) => SAMPLE_OWNERS[e.eventType] || '共同',
  });
}

module.exports = { FIXTURE, SAMPLE_EVENTS, buildSample };

if (require.main === module) {
  if (process.argv.includes('--write')) {
    fs.mkdirSync(path.dirname(FIXTURE), { recursive: true });
    fs.writeFileSync(FIXTURE, buildSample());
    console.log(`已更新 ${path.relative(process.cwd(), FIXTURE)}，記得同步到 CIM 的 test/fixtures/bibi-export.ics`);
  } else {
    process.stdout.write(buildSample());
  }
}
