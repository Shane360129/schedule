// 讀出「跟某段日期有重疊」的行程，而且盡量少讀。
//
// 為什麼要有這個檔案：Firestore 是照讀取的筆數計費的 (整個專案每天免費 5 萬筆)。
// 原本每個要查行程的地方 (LINE 的「今天」「本週」「本月行事曆」、每天早上的摘要、AI 查行程…)
// 都是用 where('startDate', '<=', 範圍結束) 去查，等於把「從以前到現在」的行程全部讀出來，
// 再在記憶體裡丟掉已經結束的。行程一年一年累積，每問一次「今天」讀的就越來越多。
//
// 這裡有兩種讀法，篩出來的行程一模一樣，差別只在讀了幾筆：
//   照開始日讀 (原本的)：where('startDate', '<=', 範圍結束) —— 會讀到所有「已經過去」的行程
//   照結束日讀：        where('endDate', '>=', 範圍開始)   —— 會讀到所有「還沒到」的行程
// 先用 count() 問這兩種各會讀幾筆 (count 每 1000 筆只算 1 次讀取)，挑少的那個。
//
// 照結束日讀，查不到「沒有 endDate 欄位」的資料。現在網頁和 LINE 建立的行程一定有 endDate，
// 為了保險還是先確認一次；只要有一筆沒有，或是 count / 新的讀法出了任何錯，就用原本的讀法。
//
// 這裡不直接用 firebase-admin：呼叫端把 bibi_events 的 collection 傳進來，測試時換成假的
// (在 functions/ 底下跑 npm test)。

'use strict';

// 照 UTF-8 的位元組順序比較兩個字串 —— Firestore 排序、比大小用的就是這個順序
// (日期 'YYYY-MM-DD' 和自動產生的文件 ID 都是英數字，跟一般的字串比較結果一樣)
function cmpUtf8(a, b) {
  return Buffer.compare(Buffer.from(String(a), 'utf8'), Buffer.from(String(b), 'utf8'));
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

// 讀出跟 [rangeStart, rangeEnd] 有重疊的行程 (兩個都是 'YYYY-MM-DD')。
// 回傳文件的陣列 (有 .id / .ref / .data()，跟查詢結果裡的文件一樣)，
// 照「開始日 → 文件 ID」排好 —— 跟 where('startDate', '<=', …) 回傳的順序一樣。
//
// 回傳的內容 = 原本 where('startDate', '<=', rangeEnd) 查到的，扣掉「endDate 比 rangeStart 早」的。
//   沒有 endDate (或 endDate 不是字串) 的舊資料不會被扣掉，要不要用由呼叫端決定，跟原本一樣。
//
// opts.openEnded：不限制開始日，rangeEnd 不看 (「rangeStart 以後還沒結束的全部行程」，原本是整本讀出來)。
//   這時候照結束日讀一定不會比較多，所以不用比，少問兩次 count。
// opts.preferEndDate：也是不比、直接照結束日讀。給範圍一路到很久以後的查詢用 (iCal 訂閱是到未來 2 年)。
// opts.label：寫紀錄時的開頭，方便在 Functions 的紀錄裡找是哪個功能退回原本的讀法。
async function loadEventDocs(col, rangeStart, rangeEnd, opts = {}) {
  const warn = opts.warn || console.warn;
  const label = opts.label || 'events';
  const openEnded = opts.openEnded === true;
  const byStart = () => (openEnded ? col : col.where('startDate', '<=', rangeEnd));
  const byEnd = () => col.where('endDate', '>=', rangeStart);

  let snap = null;
  // 日期不是字串 (AI 查行程沒給日期之類的) 就沒辦法照結束日查、也沒辦法比，直接用原本的讀法
  // (原本遇到這種情況會怎樣，現在就怎樣)
  const canUseEndDate = typeof rangeStart === 'string' && (openEnded || typeof rangeEnd === 'string');
  if (canUseEndDate) {
    try {
      const compare = !openEnded && !opts.preferEndDate;
      const [hasEnd, nByStart, nByEnd] = await Promise.all([
        everyEventHasEndDate(col),
        compare ? byStart().count().get() : null,
        compare ? byEnd().count().get() : null,
      ]);
      if (!hasEnd) {
        warn(`[${label}] 有行程沒有 endDate，這次用原本的讀法 (整本讀出來再篩)`);
      } else if (!compare || nByEnd.data().count < nByStart.data().count) {
        snap = await byEnd().get();
      }
    } catch (err) {
      warn(`[${label}] 只讀近期行程失敗，這次用原本的讀法 (整本讀出來再篩)：`, (err && err.message) || err);
    }
  }
  if (!snap) snap = await byStart().get();

  const rows = [];
  snap.forEach((doc) => {
    const e = doc.data();
    // 開始日在範圍之後的不要 (照開始日讀的時候查詢就排除了；Firestore 只會比對字串型別的 startDate)
    if (!openEnded && (typeof e.startDate !== 'string' || cmpUtf8(e.startDate, rangeEnd) > 0)) return;
    // 範圍開始之前就結束的不要 (照結束日讀的時候查詢就排除了)
    if (typeof rangeStart === 'string' && typeof e.endDate === 'string' && e.endDate !== '' &&
        cmpUtf8(e.endDate, rangeStart) < 0) return;
    rows.push({ doc, startDate: e.startDate });
  });
  rows.sort((a, b) => cmpUtf8(a.startDate, b.startDate) || cmpUtf8(a.doc.id, b.doc.id));
  return rows.map((r) => r.doc);
}

module.exports = { loadEventDocs, everyEventHasEndDate, cmpUtf8 };
