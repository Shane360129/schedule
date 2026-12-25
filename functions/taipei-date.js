// 日期判斷的小工具：只做計算，不碰 Firestore / LINE，可以單獨測 (test/taipei-date.test.js)。

const TAIPEI_TZ = 'Asia/Taipei';

// sv-SE 的日期格式剛好是 YYYY-MM-DD
const TAIPEI_YMD_FMT = new Intl.DateTimeFormat('sv-SE', {
  timeZone: TAIPEI_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

// 使用者只打「月/日」(5/20、5月20日) 時，配上今天 todayStr (台北的 YYYY-MM-DD) 補成完整日期。
// 月、日不存在 (26/3、13/45、2/30、平年的 2/29…) 回 null，不組出 2026-26-03 這種字串：
// 那種字串傳到 formatDateLabel 會丟 RangeError，存進 Firestore 則是一筆壞掉的日期。
function resolveMonthDay(month, day, todayStr) {
  if (!Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const [ty, tm, td] = todayStr.split('-').map(Number);
  // 只有比今天「明顯過去」(超過 60 天) 才推到明年，
  // 避免「5/13」today=5/15 被推到明年產生跨年事件
  const daysDiff = (Date.UTC(ty, month - 1, day) - Date.UTC(ty, tm - 1, td)) / 86400000;
  const year = daysDiff < -60 ? ty + 1 : ty;
  // 年份定了才檢查「日」：2/29 要看的是最後選的那一年是不是閏年
  if (day > daysInMonth(year, month)) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

// 某個時間點在台北是哪一年、哪一月。
// Cloud Functions 跑在 UTC，不能用 getFullYear() / getMonth()：
// 台北每月 1 號 00:00–07:59，UTC 還停在上個月的最後一天，會算成上個月。
function taipeiYearMonth(d) {
  const [y, m] = TAIPEI_YMD_FMT.format(d).split('-').map(Number);
  return { y, m };
}

module.exports = { resolveMonthDay, taipeiYearMonth };
