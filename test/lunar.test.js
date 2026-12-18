// 農曆換算的測試：用官方公布的節日（春節、端午、中秋）和幾個已知的閏月當基準點，
// 再把整張表從頭走到尾檢查結構（每個月 29 或 30 天、一天接一天不跳號）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lunarOf, lunarLabel, lunarFullText, lunarDayName, lunarMonthName } from '../src/lib/lunar.js';

const iso = (t) => new Date(t).toISOString().slice(0, 10);
const eachDay = function* (from, to) {
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86400000) yield iso(t);
};

test('春節（正月初一）', () => {
  for (const d of ['2023-01-22', '2024-02-10', '2025-01-29', '2026-02-17', '2027-02-06', '2028-01-26', '2029-02-13', '2030-02-03']) {
    const { month, day, isLeap, year } = lunarOf(d);
    assert.deepEqual({ month, day, isLeap, year }, { month: 1, day: 1, isLeap: false, year: Number(d.slice(0, 4)) }, d);
    assert.equal(lunarLabel(d), '正月', d);
  }
});

test('2027 年春節那個月：瀏覽器內建的農曆會差一天，這裡要是對的', () => {
  assert.equal(lunarFullText('2027-02-05'), '臘月廿九'); // 除夕（這年臘月是小月，沒有三十）
  assert.equal(lunarFullText('2027-02-06'), '正月初一');
  assert.equal(lunarFullText('2027-02-07'), '正月初二');
  assert.equal(lunarFullText('2027-03-07'), '正月三十');
  assert.equal(lunarFullText('2027-03-08'), '二月初一');
  // 另外幾個內建農曆也會差一天的月份
  assert.equal(lunarFullText('2012-08-17'), '七月初一');
  assert.equal(lunarFullText('2030-03-03'), '正月廿九');
});

test('端午（五月初五）、中秋（八月十五）', () => {
  for (const d of ['2025-05-31', '2026-06-19']) assert.equal(lunarFullText(d), '五月初五', d);
  for (const d of ['2025-10-06', '2026-09-25', '2027-09-15']) assert.equal(lunarFullText(d), '八月十五', d);
});

test('閏月', () => {
  assert.equal(lunarFullText('2025-07-24'), '六月三十');
  assert.equal(lunarFullText('2025-07-25'), '閏六月初一');
  assert.equal(lunarLabel('2025-07-25'), '閏六月');
  assert.equal(lunarFullText('2025-08-22'), '閏六月廿九');
  assert.equal(lunarFullText('2025-08-23'), '七月初一');
  assert.deepEqual(lunarOf('2025-07-25'), { year: 2025, month: 6, day: 1, isLeap: true, monthDays: 29 });
  assert.equal(lunarFullText('2023-03-22'), '閏二月初一');
  assert.equal(lunarFullText('2028-06-23'), '閏五月初一');
  assert.equal(lunarFullText('2033-12-22'), '閏冬月初一');
  assert.equal(lunarFullText('2034-01-20'), '臘月初一');
});

test('月曆格子的短標籤：初一顯示月名，其他顯示初二…三十', () => {
  assert.equal(lunarLabel('2026-12-09'), '冬月'); // 冬月初一
  assert.equal(lunarLabel('2026-12-17'), '初九');
  assert.equal(lunarFullText('2026-12-17'), '冬月初九');
  assert.equal(lunarLabel('2026-12-18'), '初十');
  assert.equal(lunarLabel('2026-12-28'), '二十');
  assert.equal(lunarLabel('2026-12-29'), '廿一');
  assert.equal(lunarLabel('2027-01-08'), '臘月');
  assert.deepEqual(lunarOf('2026-12-17'), { year: 2026, month: 11, day: 9, isLeap: false, monthDays: 30 });
  // 農曆年以「正月初一所在的國曆年」表示：2027 年 1 月還算農曆 2026 年
  assert.equal(lunarOf('2027-01-08').year, 2026);
});

test('名稱對照', () => {
  assert.equal(lunarDayName(1), '初一');
  assert.equal(lunarDayName(10), '初十');
  assert.equal(lunarDayName(11), '十一');
  assert.equal(lunarDayName(20), '二十');
  assert.equal(lunarDayName(21), '廿一');
  assert.equal(lunarDayName(30), '三十');
  assert.equal(lunarDayName(0), '');
  assert.equal(lunarDayName(31), '');
  assert.equal(lunarMonthName(1), '正月');
  assert.equal(lunarMonthName(11), '冬月');
  assert.equal(lunarMonthName(12), '臘月');
  assert.equal(lunarMonthName(4, true), '閏四月');
  assert.equal(lunarMonthName(13), '');
});

test('超出對照表範圍或格式不對：回傳 null／空字串，不會丟例外', () => {
  for (const d of ['1901-02-18', '1900-06-01', '2100-02-09', '2100-12-31', '2500-01-01', '', 'abc', '2026-1-5', null, undefined, 20261217]) {
    assert.equal(lunarOf(d), null, String(d));
    assert.equal(lunarLabel(d), '', String(d));
    assert.equal(lunarFullText(d), '', String(d));
  }
  assert.equal(lunarFullText('1901-02-19'), '正月初一');
  assert.equal(lunarFullText('2100-02-08'), '臘月三十');
});

test('整張表從頭走到尾：一天接一天、每月 29 或 30 天、每年 12 或 13 個月', () => {
  const hash = createHash('sha256');
  let prev = null;
  let days = 0;
  let months = 0;
  let leapMonths = 0;
  const monthsPerYear = new Map();
  for (const d of eachDay('1901-02-19', '2100-02-08')) {
    const l = lunarOf(d);
    assert.ok(l, d);
    days += 1;
    hash.update(`${l.month},${l.day},${l.isLeap ? 1 : 0};`);
    assert.ok(l.monthDays === 29 || l.monthDays === 30, d);
    assert.ok(l.day >= 1 && l.day <= l.monthDays, d);
    if (prev && l.day !== 1) {
      // 同一個月裡：日 +1，月份、閏不變
      assert.equal(l.day, prev.day + 1, d);
      assert.equal(l.month, prev.month, d);
      assert.equal(l.isLeap, prev.isLeap, d);
    } else {
      // 換月：前一天一定是上個月的最後一天
      if (prev) assert.equal(prev.day, prev.monthDays, d);
      months += 1;
      if (l.isLeap) {
        leapMonths += 1;
        assert.equal(l.month, prev.month, `${d} 閏月要接在本月後面`);
        assert.equal(prev.isLeap, false, d);
      } else if (prev) {
        assert.equal(l.month, (prev.month % 12) + 1, d);
      }
      monthsPerYear.set(l.year, (monthsPerYear.get(l.year) || 0) + 1);
    }
    prev = l;
  }
  assert.equal(days, 72674);
  assert.equal(monthsPerYear.size, 199); // 農曆 1901 ～ 2099 年
  for (const [y, n] of monthsPerYear) assert.ok(n === 12 || n === 13, `${y} 年有 ${n} 個月`);
  assert.equal([...monthsPerYear.values()].filter((n) => n === 13).length, leapMonths);
  assert.equal(months, 199 * 12 + leapMonths);
  // 整張表的指紋：對照表被改到任何一個字，這裡就會不一樣
  assert.equal(hash.digest('hex'), 'f83ef0edee83ddb243213179f02a0eeee1db80b14fe50bdab0b7f4b44a5a7802');
});
