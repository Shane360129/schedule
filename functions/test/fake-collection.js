// 測試用的假 Firestore collection：只做 event-range.js 用到的那幾種查詢，並且記下「讀了幾筆」。
// 行為照 Firestore 的規則 (已經拿本機的 Firestore 模擬器逐項比對過)：
//   - where(欄位, 比較, 字串)：只比對「有這個欄位、而且是字串」的文件；沒有欄位、null、數字都不算
//   - 結果照那個欄位由小到大排，一樣的再照文件 ID 排 (都是 UTF-8 位元組順序)
//   - 計費：查詢讀到幾筆就算幾次讀取 (沒有結果也算 1 次)；count() 每 1000 筆算 1 次 (最少 1 次)

'use strict';

const cmpUtf8 = (a, b) => Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));

const OPS = {
  '<': (c) => c < 0,
  '<=': (c) => c <= 0,
  '>': (c) => c > 0,
  '>=': (c) => c >= 0,
};

// docs：{ 文件ID: 行程資料 }
// opts.fail：(名稱) => 要不要讓這個動作出錯。
//   名稱是 'count'、'count:endDate'、'count:startDate'、'get' (整本)、'get:endDate'、'get:startDate'
function fakeCollection(docs, opts = {}) {
  const stats = { reads: 0, queries: [] };
  const fail = opts.fail || (() => false);
  const rows = Object.entries(docs).map(([id, data]) => ({ id, data }));

  const select = (filter) => {
    if (!filter) return rows.slice().sort((a, b) => cmpUtf8(a.id, b.id));
    const { field, op, value } = filter;
    return rows
      .filter((r) => typeof r.data[field] === 'string' && OPS[op](cmpUtf8(r.data[field], value)))
      .sort((a, b) => cmpUtf8(a.data[field], b.data[field]) || cmpUtf8(a.id, b.id));
  };

  const query = (filter) => ({
    where(field, op, value) {
      if (filter) throw new Error('假的 collection 只支援一個 where');
      if (!OPS[op]) throw new Error(`假的 collection 不支援 ${op}`);
      if (typeof value !== 'string') throw new Error('假的 collection 只支援拿字串來比');
      return query({ field, op, value });
    },
    count() {
      return {
        async get() {
          const name = filter ? `count:${filter.field}` : 'count';
          if (fail(name)) throw new Error(`${name} failed (測試故意的)`);
          const count = select(filter).length;
          const cost = Math.max(1, Math.ceil(count / 1000));
          stats.reads += cost;
          stats.queries.push({ name, cost });
          return { data: () => ({ count }) };
        },
      };
    },
    async get() {
      const name = filter ? `get:${filter.field}` : 'get';
      if (fail(name)) throw new Error(`${name} failed (測試故意的)`);
      const hit = select(filter);
      const cost = Math.max(1, hit.length);
      stats.reads += cost;
      stats.queries.push({ name, cost });
      const snaps = hit.map((r) => ({ id: r.id, ref: { id: r.id }, data: () => ({ ...r.data }) }));
      return { size: snaps.length, docs: snaps, forEach: (fn) => snaps.forEach(fn) };
    },
  });

  return { ...query(null), stats };
}

module.exports = { fakeCollection };
