// 測試共用：固定種子的亂數行事曆 (每次跑結果一樣)。

'use strict';

const DAY = 86400000;
const addDays = (s, n) => new Date(Date.parse(s + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);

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

module.exports = { addDays, rng, randomEvents };
