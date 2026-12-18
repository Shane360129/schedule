// 行程搜尋：只在「已經載入記憶體的行程」裡找標題和說明，不另外讀資料庫。
// 純函式、不碰 React／Firebase，方便用 node --test 單獨驗證。

// 全形／半形、大小寫視為相同（「ＡＢＣ」找得到「abc」）
const norm = (s) => String(s ?? '').normalize('NFKC').toLowerCase();

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// 「牙醫 回診」→ ['牙醫', '回診']；多個關鍵字要同時出現才算符合
export const parseQuery = (query) => norm(query).split(/\s+/).filter(Boolean);

export const eventMatches = (event, terms) => {
  if (!event || !terms || terms.length === 0) return false;
  const hay = `${norm(event.title)}\n${norm(event.description)}`;
  return terms.every((t) => hay.includes(t));
};

const endOf = (ev) => (typeof ev.endDate === 'string' && ev.endDate) || ev.startDate;

// 同一天裡：全天的排前面，其餘依開始時間
const byStart = (a, b) =>
  a.startDate.localeCompare(b.startDate) ||
  (a.isAllDay === b.isAllDay ? 0 : a.isAllDay ? -1 : 1) ||
  String(a.startTime || '').localeCompare(String(b.startTime || '')) ||
  String(a.title || '').localeCompare(String(b.title || ''));

// 重複行程（同一個 recurringGroup）在同一區只留一列：
// 「即將到來」留最近的下一次、「已過去」留最近的上一次，count 記這一區共有幾次。
const collapse = (sorted) => {
  const rows = [];
  const seen = new Map();
  for (const ev of sorted) {
    const g = ev.recurringGroup;
    if (g && seen.has(g)) {
      seen.get(g).count += 1;
      continue;
    }
    const row = { event: ev, count: 1 };
    if (g) seen.set(g, row);
    rows.push(row);
  }
  return rows;
};

// 回傳 { terms, total, upcoming, past }
//   upcoming：還沒結束的（含今天、含進行中的跨日行程），由近到遠
//   past：已經結束的，由近到遠（最近的在最上面）
//   total：符合的行程筆數（重複行程每一次都算）
export const searchEvents = (events, query, todayStr) => {
  const terms = parseQuery(query);
  const empty = { terms, total: 0, upcoming: [], past: [] };
  if (terms.length === 0 || !Array.isArray(events)) return empty;

  // 日期不是「YYYY-MM-DD」文字的壞資料直接略過（排序和分區都靠字串比較）
  const hits = events.filter((ev) => ev && typeof ev.startDate === 'string' && ev.startDate && eventMatches(ev, terms));
  if (hits.length === 0) return empty;

  const upcoming = hits.filter((ev) => endOf(ev) >= todayStr).sort(byStart);
  const past = hits.filter((ev) => endOf(ev) < todayStr).sort((a, b) => byStart(b, a));

  return { terms, total: hits.length, upcoming: collapse(upcoming), past: collapse(past) };
};

// 把文字切成「有沒有命中關鍵字」的片段，給畫面標示用。
// 直接在原字串上比對（不分大小寫），找不到就整段當作沒命中，不會切壞文字。
export const splitHighlight = (text, terms) => {
  const str = String(text ?? '');
  const keys = (terms || []).filter(Boolean);
  if (!str || keys.length === 0) return [{ text: str, hit: false }];
  const re = new RegExp(`(${keys.map(escapeRegExp).join('|')})`, 'gi');
  return str
    .split(re)
    .filter((part) => part !== '')
    .map((part) => ({ text: part, hit: keys.some((k) => part.toLowerCase() === k) }));
};

// 說明文字很長時，取「第一個命中關鍵字附近」的一小段（前面留一點、後面多一點）
export const snippetAround = (text, terms, before = 10, after = 44) => {
  const str = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!str) return '';
  const low = str.toLowerCase();
  let at = -1;
  for (const k of terms || []) {
    const i = low.indexOf(k);
    if (i !== -1 && (at === -1 || i < at)) at = i;
  }
  if (at === -1 || at <= before) {
    return str.length > before + after ? `${str.slice(0, before + after)}…` : str;
  }
  const start = at - before;
  const end = Math.min(str.length, at + after);
  return `…${str.slice(start, end)}${end < str.length ? '…' : ''}`;
};
