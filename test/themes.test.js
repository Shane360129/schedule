// 主題風格的把關：欄位齊全、原本五個沒被動到、文字對比夠。
// THEMES 寫在 src/App.jsx 裡（那個檔案一載入就會連 Firebase，不能直接 import），
// 所以這裡直接讀原始碼文字，把 THEMES 那一段取出來算。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const appSrc = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

const start = appSrc.indexOf('const THEMES = {');
const end = appSrc.indexOf('\n};', start);
assert.ok(start !== -1 && end !== -1, '在 src/App.jsx 找不到 THEMES');
const THEMES = new Function(`return ${appSrc.slice(start + 'const THEMES = '.length, end + 2)}`)();

const ORIGINAL_IDS = ['original', 'kuromi', 'minimal', 'onepiece', 'dark'];
const ids = Object.keys(THEMES);
const newIds = ids.filter((id) => !ORIGINAL_IDS.includes(id));
const KEYS = Object.keys(THEMES.original.colors);

// WCAG 2.x 對比度（1 = 完全一樣，21 = 黑配白）
const luminance = (hex) => {
  const [r, g, b] = [0, 2, 4]
    .map((i) => parseInt(hex.slice(1 + i, 3 + i), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const ratio = (id, fg, bg) => contrast(THEMES[id].colors[fg], THEMES[id].colors[bg]);

test('主題至少 12 個，id 跟名稱都不重複', () => {
  assert.ok(ids.length >= 12, `只有 ${ids.length} 個`);
  for (const id of ids) assert.equal(THEMES[id].id, id);
  const names = ids.map((id) => THEMES[id].name);
  assert.ok(names.every((n) => typeof n === 'string' && n.length > 0));
  assert.equal(new Set(names).size, names.length);
});

test('原本的五個主題一個字都沒變、順序沒變，預設還是「日和拿鐵」', () => {
  assert.deepEqual(ids.slice(0, 5), ORIGINAL_IDS);
  const digest = createHash('sha256')
    .update(JSON.stringify(ORIGINAL_IDS.map((id) => THEMES[id])))
    .digest('hex');
  assert.equal(digest, '1a47d2276b797b1cf1d10117c6e21f035f91305e0ffa89df0050792f2872b2b7');
  assert.equal(THEMES.original.name, '日和拿鐵');
  assert.match(appSrc, /useState\(safeStorage\.getItem\('bibi_theme'\) \|\| 'original'\)/);
  assert.match(appSrc, /THEMES\[currentThemeId\] \|\| THEMES\.original/);
});

test('每個主題都有同一組顏色欄位，色碼格式正確', () => {
  assert.equal(KEYS.length, 18);
  for (const id of ids) {
    const c = THEMES[id].colors;
    assert.deepEqual(Object.keys(c).sort(), [...KEYS].sort(), `${id} 的欄位不齊`);
    for (const k of KEYS) assert.match(c[k], /^#[0-9A-Fa-f]{6}([0-9A-Fa-f]{2})?$/, `${id}.${k} = ${c[k]}`);
    // 這幾個在畫面上會被接上透明度（border + '20'、gridHeaderBg + '80'、text + '30'、accent + '33'），只能是六碼
    for (const k of ['border', 'gridHeaderBg', 'text', 'accent']) assert.match(c[k], /^#[0-9A-Fa-f]{6}$/, `${id}.${k} 必須是六碼色碼`);
  }
});

test('新主題一律用六碼色碼（不帶透明度）', () => {
  for (const id of newIds) {
    for (const k of KEYS) assert.match(THEMES[id].colors[k], /^#[0-9A-F]{6}$/, `${id}.${k}`);
  }
});

test('dark 旗標跟實際明暗一致；深色主題在 index.html 有對應的開啟底色', () => {
  for (const id of ids) {
    const c = THEMES[id].colors;
    const looksDark = luminance(c.bg) < luminance(c.text);
    assert.equal(Boolean(THEMES[id].dark), looksDark, `${id} 的 dark 旗標不對`);
    if (THEMES[id].dark) {
      assert.ok(
        indexHtml.includes(`${id}: ['${c.bg}', '${c.text}', '${c.accent}']`),
        `index.html 的 prePaintThemes 少了 ${id}（或顏色跟 THEMES 不一致）`
      );
    }
  }
});

// 要比的幾組「字 / 底」
const PAIRS = [
  ['text', 'bg'],
  ['text', 'gridBg'],
  ['text', 'modalBg'],
  ['secondaryText', 'bg'],
  ['onAccent', 'accent'],
  ['weekendText', 'gridWeekendBg'],
];

test('新主題的文字對比不比原本五個主題裡最差的那個差', () => {
  for (const [fg, bg] of PAIRS) {
    const floor = Math.min(...ORIGINAL_IDS.map((id) => ratio(id, fg, bg)));
    for (const id of newIds) {
      const r = ratio(id, fg, bg);
      assert.ok(r >= floor, `${id} ${fg}/${bg} = ${r.toFixed(2)}，低於原本最差的 ${floor.toFixed(2)}`);
    }
  }
});

test('新主題另外要過比較嚴的門檻：主要文字 7 以上，其餘小字 4.5 以上', () => {
  const MIN = {
    'text/bg': 7, 'text/gridBg': 7, 'text/modalBg': 7,
    'secondaryText/bg': 4.5, 'onAccent/accent': 4.5, 'weekendText/gridWeekendBg': 4.5,
    // 農曆小字用 secondaryText 畫在月曆格子上；刪除鈕用 danger 畫在視窗上
    'secondaryText/gridBg': 4.5, 'secondaryText/gridWeekendBg': 4.3, 'danger/modalBg': 4.5,
  };
  for (const id of newIds) {
    for (const [pair, min] of Object.entries(MIN)) {
      const [fg, bg] = pair.split('/');
      const r = ratio(id, fg, bg);
      assert.ok(r >= min, `${id} ${pair} = ${r.toFixed(2)}，低於 ${min}`);
    }
  }
});
