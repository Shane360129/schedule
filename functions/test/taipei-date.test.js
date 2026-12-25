// 日期判斷的測試 (純 Node，不需要 Firebase；在 functions/ 底下跑 npm test)
// 1. 「月/日」補成完整日期：不存在的日期要回 null (原本會組出 2026-26-03，Bot 整個不回覆)
// 2. 台北的年、月：每月 1 號早上 (台北 00:00–07:59) 不能算成上個月
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { resolveMonthDay, taipeiYearMonth } = require('../taipei-date');

const pad = (n) => String(n).padStart(2, '0');

// 改之前 index.js 的 buildMDDate 算日期的那一段，原封不動搬過來當對照
function resolveTheOldWay(month, day, todayStr) {
  const [y] = todayStr.split('-').map(Number);
  const cand = `${y}-${pad(month)}-${pad(day)}`;
  const daysDiff = (new Date(cand) - new Date(todayStr)) / 86400000;
  return daysDiff < -60 ? `${y + 1}-${pad(month)}-${pad(day)}` : cand;
}

// 'YYYY-MM-DD' 是不是月曆上真的有的一天
function isRealDate(str) {
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

test('月份或日期不存在：回 null', () => {
  const today = '2026-12-25';
  const bad = [
    [26, 3], [13, 45], [13, 1], [0, 5], // 月不在 1–12
    [5, 0], [5, 32], [12, 45],          // 日不在 1–31
    [2, 30], [2, 31], [4, 31], [6, 31], [9, 31], [11, 31], // 那個月沒有這一天
    [NaN, 3], [3, NaN],
  ];
  for (const [m, d] of bad) {
    assert.equal(resolveMonthDay(m, d, today), null, `${m}/${d}`);
  }
});

test('合法日期：今年，或過去超過 60 天就算明年', () => {
  assert.equal(resolveMonthDay(12, 25, '2026-12-25'), '2026-12-25');
  assert.equal(resolveMonthDay(12, 31, '2026-12-25'), '2026-12-31');
  assert.equal(resolveMonthDay(1, 5, '2026-12-25'), '2027-01-05');
  assert.equal(resolveMonthDay(5, 20, '2026-12-25'), '2027-05-20');
  // 剛好 60 天前還算今年，61 天前才推到明年
  assert.equal(resolveMonthDay(10, 26, '2026-12-25'), '2026-10-26');
  assert.equal(resolveMonthDay(10, 25, '2026-12-25'), '2027-10-25');
  // 前兩天的日期不會被推到明年
  assert.equal(resolveMonthDay(5, 13, '2026-05-15'), '2026-05-13');
  assert.equal(resolveMonthDay(5, 20, '2026-05-15'), '2026-05-20');
});

test('2/29：看最後選的那一年是不是閏年', () => {
  assert.equal(resolveMonthDay(2, 29, '2028-01-10'), '2028-02-29'); // 2028 是閏年
  assert.equal(resolveMonthDay(2, 29, '2027-12-25'), '2028-02-29'); // 推到明年，明年是閏年
  assert.equal(resolveMonthDay(2, 29, '2027-01-10'), null);         // 2027 沒有
  assert.equal(resolveMonthDay(2, 29, '2026-12-25'), null);         // 推到 2027，也沒有
  assert.equal(resolveMonthDay(2, 29, '2028-12-25'), null);         // 推到 2029，沒有
});

test('跟改之前比：真的有的日期結果一模一樣，沒有的日期一律 null', () => {
  let real = 0;
  let rejected = 0;
  // 今天從 2026-01-01 走到 2028-12-31 (含閏年)，每天把 1/1 ~ 12/31 (日一律試到 31) 全部試一遍
  for (let t = Date.UTC(2026, 0, 1); t <= Date.UTC(2028, 11, 31); t += 86400000) {
    const today = new Date(t).toISOString().slice(0, 10);
    for (let m = 1; m <= 12; m++) {
      for (let d = 1; d <= 31; d++) {
        const before = resolveTheOldWay(m, d, today);
        const expected = isRealDate(before) ? before : null;
        const after = resolveMonthDay(m, d, today);
        if (after !== expected) {
          assert.fail(`today=${today} ${m}/${d}: 改之前 ${before}，預期 ${expected}，實際 ${after}`);
        }
        if (expected) real++; else rejected++;
      }
    }
  }
  assert.ok(real > 300000 && rejected > 0, `real=${real} rejected=${rejected}`);
});

test('台北的年、月：每月 1 號早上不會算成上個月', () => {
  // 台北 2026-12-01 03:00 = UTC 2026-11-30 19:00
  const d = new Date('2026-11-30T19:00:00Z');
  assert.equal(d.getUTCMonth() + 1, 11); // UTC 看到的還是 11 月 (原本的 bug)
  assert.deepEqual(taipeiYearMonth(d), { y: 2026, m: 12 });

  // 換月的那一刻：台北 12/1 00:00 = UTC 11/30 16:00
  assert.deepEqual(taipeiYearMonth(new Date('2026-11-30T15:59:59Z')), { y: 2026, m: 11 });
  assert.deepEqual(taipeiYearMonth(new Date('2026-11-30T16:00:00Z')), { y: 2026, m: 12 });
  // 台北 12/1 07:59，UTC 還在 11/30
  assert.deepEqual(taipeiYearMonth(new Date('2026-11-30T23:59:59Z')), { y: 2026, m: 12 });
  // 跨年：台北 2027-01-01 03:00 = UTC 2026-12-31 19:00
  assert.deepEqual(taipeiYearMonth(new Date('2026-12-31T19:00:00Z')), { y: 2027, m: 1 });
  // 平常的時間
  assert.deepEqual(taipeiYearMonth(new Date('2026-12-25T02:00:00Z')), { y: 2026, m: 12 });
});
