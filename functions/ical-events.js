// iCal 匯出要用的行程：從 Firestore 讀出跟匯出範圍有重疊的行程。
//
// 為什麼獨立成一個檔案：這一段決定「每次匯出要讀幾筆資料」，而 Firestore 是照讀取的筆數計費的。
// 訂閱的日曆 App 和 CIM 聊天室每小時都會來讀一次，所以不能每次都把幾年前的行程也讀一遍。
// 這裡不直接用 firebase-admin：呼叫端把 bibi_events 的 collection 傳進來，測試時換成假的
// (在 functions/ 底下跑 npm test)。

'use strict';

// 照 UTF-8 的位元組順序比較兩個字串 —— Firestore 排序、比大小用的就是這個順序
// (日期 'YYYY-MM-DD' 和自動產生的文件 ID 都是英數字，跟一般的字串比較結果一樣)
function cmpUtf8(a, b) {
  return Buffer.compare(Buffer.from(String(a), 'utf8'), Buffer.from(String(b), 'utf8'));
}

// 行程照開始日排、同一天照文件 ID 排 —— 跟 Firestore「where('startDate', '<=', …)」回傳的順序一樣。
// 換了讀法之後重新排一次，.ics 裡行程的順序才不會變
function byStartDateThenId(a, b) {
  return cmpUtf8(a.startDate, b.startDate) || cmpUtf8(a._eventId, b._eventId);
}

// 這本行事曆是不是「每一筆」行程都有 endDate (非空字串)。
// 用 count() 問，不用把行程讀出來：每 1000 筆只算 1 次讀取。
async function everyEventHasEndDate(col) {
  const [all, withEnd] = await Promise.all([
    col.count().get(),
    col.where('endDate', '>', '').count().get(),
  ]);
  return all.data().count === withEnd.data().count;
}

// 讀出跟 [rangeStart, rangeEnd] 有重疊的行程 (兩個都是 'YYYY-MM-DD')，回傳 [{ _eventId, ...行程資料 }]。
//
// 只讀近期的：用 endDate 查「結束日在 rangeStart 之後」的行程。訂閱的範圍是過去 90 天到未來 2 年，
//   所以更早以前就結束的行程根本不會被讀到，讀取量不會隨著使用的年數一直變多。
//   跨很多天的行程也不會漏 (看的是結束日，不是開始日)。
// 但是 Firestore 用 endDate 查，查不到「沒有 endDate 欄位」的資料。現在網頁和 LINE 建立的行程一定有
//   endDate，為了保險還是先確認一次 (everyEventHasEndDate)；只要有一筆沒有，或是新的讀法出了任何錯，
//   就退回原本的讀法：用 startDate 把整本讀出來再篩。
// 兩種讀法篩出來的行程、順序都一樣，差別只在讀了幾筆。
async function loadIcalEvents(col, rangeStart, rangeEnd, opts = {}) {
  const warn = opts.warn || console.warn;
  let snap = null;
  try {
    if (await everyEventHasEndDate(col)) {
      snap = await col.where('endDate', '>=', rangeStart).get();
    } else {
      warn('[exportIcal] 有行程沒有 endDate，這次用原本的讀法 (整本讀出來再篩)');
    }
  } catch (err) {
    warn('[exportIcal] 只讀近期行程失敗，這次用原本的讀法 (整本讀出來再篩)：', (err && err.message) || err);
  }
  if (!snap) snap = await col.where('startDate', '<=', rangeEnd).get();

  const events = [];
  snap.forEach((d) => {
    const e = d.data();
    // 開始日在範圍之後的不要 (原本的讀法在查詢時就排除了；Firestore 只會比對字串型別的 startDate)
    if (typeof e.startDate !== 'string' || cmpUtf8(e.startDate, rangeEnd) > 0) return;
    // 單日行程可能沒有 endDate，用 startDate 代替 (不然會被整筆略過)
    if ((e.endDate || e.startDate) < rangeStart) return;
    events.push({ _eventId: d.id, ...e });
  });
  return events.sort(byStartDateThenId);
}

module.exports = { loadIcalEvents, everyEventHasEndDate, byStartDateThenId };
