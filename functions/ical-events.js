// iCal 匯出要用的行程：從 Firestore 讀出跟匯出範圍有重疊的行程。
//
// 「怎麼讀才讀得少」在 event-range.js (LINE 指令、每日摘要也用同一套)，這裡只加上匯出自己的規則。
// 訂閱的日曆 App 和 CIM 聊天室每小時都會來讀一次，所以不能每次都把幾年前的行程也讀一遍。
// 這裡不直接用 firebase-admin：呼叫端把 bibi_events 的 collection 傳進來，測試時換成假的
// (在 functions/ 底下跑 npm test)。

'use strict';

const { loadEventDocs } = require('./event-range');

// 讀出跟 [rangeStart, rangeEnd] 有重疊的行程 (兩個都是 'YYYY-MM-DD')，回傳 [{ _eventId, ...行程資料 }]，
// 照「開始日 → 文件 ID」排好。
//
// 只讀近期的：用 endDate 查「結束日在 rangeStart 之後」的行程。訂閱的範圍是過去 90 天到未來 2 年，
//   所以更早以前就結束的行程根本不會被讀到，讀取量不會隨著使用的年數一直變多。
//   跨很多天的行程也不會漏 (看的是結束日，不是開始日)。
//   範圍一路到未來 2 年，照結束日讀幾乎一定比較少，所以不用先比兩種讀法 (preferEndDate)。
// 有行程沒有 endDate、或新的讀法出錯時，會退回原本的讀法 (用 startDate 把整本讀出來再篩)，
//   並記一筆「[exportIcal] …這次用原本的讀法」。
async function loadIcalEvents(col, rangeStart, rangeEnd, opts = {}) {
  const docs = await loadEventDocs(col, rangeStart, rangeEnd, {
    warn: opts.warn,
    label: 'exportIcal',
    preferEndDate: true,
  });
  const events = [];
  for (const d of docs) {
    const e = d.data();
    // 單日行程可能沒有 endDate，用 startDate 代替 (不然會被整筆略過)
    if ((e.endDate || e.startDate) < rangeStart) continue;
    events.push({ _eventId: d.id, ...e });
  }
  return events;
}

module.exports = { loadIcalEvents };
