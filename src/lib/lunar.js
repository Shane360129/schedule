// 農曆換算：國曆日期 → 農曆的月、日、是不是閏月。
//
// 不加任何函式庫，也不用瀏覽器內建的農曆（Intl 的 chinese 曆法）：內建的是用公式
// 推算朔的時刻，遇到朔很貼近午夜的月份會差一天——2027 年春節那個月就是（實測
// Chromium 158 和 Node 22 都算成 2/7 才是正月初一，實際是 2/6；1901–2100 年間共有
// 447 天對不上），而且結果會跟著瀏覽器內建資料的版本走，沒辦法保證每支手機都一樣。
// 所以直接帶一份 1901–2099 年的對照表，在哪支手機上看都是同一個答案。
//
// 對照表每個農曆年佔 5 個字（36 進位的整數），由低位元往高位元：
//    6 位元：正月初一是那一年國曆的第幾天（1 月 1 日 = 0）
//    4 位元：閏哪一個月（0 = 這年沒有閏月）
//   13 位元：依序每個月是大月（30 天）= 1、小月（29 天）= 0；閏月排在它的本月後面
// 表的內容逐日比對過公開的國曆農曆對照表（1901-02-19 ～ 2100-02-08，共 72,674 天，全部相符）。
const FIRST_YEAR = 1901;
const TABLE = '154q92aa7a3h8po0zcxa1nl7m3bvvc0uf571rrc03n15h154q048ivx1qm9c1lu04384t50f19o0ufxd1s42e24r3d4m5lr29v7621usm43s631m2pa0f8df3dyxj12d632adcw4rrme29v6w21vvh0t1db1m3hg2x4yh1rs4s12d5u2b2s714xm13iuhq1newh0t1d21m6xm1nzfx0uf4z49kpk1teln1reow45bbp1ngh43azmk0ta271nzfo3dqai0w01824nxd4kkif22o161ngv21ni280tzc61o61n1ov1p12bkz2aae02aa7f0zc4g1yqqc1nl7r3bz6l0uf5b1s3z83n1ay1rlt91qm8x3h9g61lu09384ym0f19s0uhid1s49n24r3i248wz4jrbs21usr43sf41m2pe0f8dj0w2os12dyn2add04rrru29v7121vky1m2ty1m3hk392xq0ityp12dyd3k12314xm610xsz3axw70t1d61m6n33byxh0uf5349kv01tels1rep145bh51ngh80t2xt1nzme1o5rc3dqhq0wpbl24nxi4kknv22o1a1yp0j3b09k0tzca1o5r33dwgl12bl42aaho145670zcx01yqu11z6ej0u2ht1ovyu1s3zd3n1lq1rltd1qm9243qmz1lu0d0q8820u3iv0vw2y1s4rj49i8l248x44jrh921usv1m1wk386e10qgx80w2e824s0m2b2nd4rrxb29v7521vl21m2zf1m3hp0tzc212e531573e14xls29w4410xt33ay1o0t1db1m6n73bz2x0uf581s0td3muxi1rfhl45d7i1nghd0t2xx1nzq21o5rh0vtpf1tfkn24nxm22o0w4glhx1ypt33y6sc0tzcf1o5r83dwm112bl82aa7528ahj10rhk1yqzh0q88g0u3ad1ow4a1s4rx154pv3m1p41rbje1n8kf37s0k';
const LAST_YEAR = FIRST_YEAR + TABLE.length / 5 - 1;

const DAY_MS = 86400000;
const DAY_NAMES = [
  '初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十',
  '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十',
  '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十',
];
const MONTH_NAMES = ['正月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '冬月', '臘月'];

const cache = new Map();
const yearInfo = (year) => {
  if (year < FIRST_YEAR || year > LAST_YEAR) return null;
  let info = cache.get(year);
  if (!info) {
    const i = (year - FIRST_YEAR) * 5;
    const v = parseInt(TABLE.slice(i, i + 5), 36);
    const leap = (v >> 6) & 15;
    const bits = v >> 10;
    const months = [];
    let month = 0;
    for (let k = 0; k < (leap ? 13 : 12); k++) {
      const isLeap = leap !== 0 && k === leap;
      if (!isLeap) month += 1;
      months.push({ month, isLeap, days: (bits >> k) & 1 ? 30 : 29 });
    }
    info = { start: Date.UTC(year, 0, 1) + (v & 63) * DAY_MS, months };
    cache.set(year, info);
  }
  return info;
};

// '2026-12-17' → { year: 2026, month: 11, day: 9, isLeap: false, monthDays: 30 }
// year 是農曆年（以正月初一所在的國曆年份表示）；超出對照表範圍回傳 null。
export const lunarOf = (dateStr) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr ?? ''));
  if (!m) return null;
  const y = Number(m[1]);
  const t = Date.UTC(y, Number(m[2]) - 1, Number(m[3]));
  let year = y;
  let info = yearInfo(year);
  if (!info || t < info.start) {
    year = y - 1;
    info = yearInfo(year);
    if (!info) return null;
  }
  let offset = Math.round((t - info.start) / DAY_MS);
  if (offset < 0) return null;
  for (const mo of info.months) {
    if (offset < mo.days) {
      return { year, month: mo.month, day: offset + 1, isLeap: mo.isLeap, monthDays: mo.days };
    }
    offset -= mo.days;
  }
  return null;
};

export const lunarDayName = (day) => DAY_NAMES[day - 1] || '';
export const lunarMonthName = (month, isLeap = false) =>
  MONTH_NAMES[month - 1] ? `${isLeap ? '閏' : ''}${MONTH_NAMES[month - 1]}` : '';

// 月曆格子用的短標籤：初一顯示月名（「冬月」「閏六月」），其他日顯示「初二…三十」。
// 範圍外回傳空字串，畫面就什麼都不顯示。
export const lunarLabel = (dateStr) => {
  const l = lunarOf(dateStr);
  if (!l) return '';
  return l.day === 1 ? lunarMonthName(l.month, l.isLeap) : lunarDayName(l.day);
};

// 完整寫法：「冬月初九」「閏六月初一」
export const lunarFullText = (dateStr) => {
  const l = lunarOf(dateStr);
  if (!l) return '';
  return `${lunarMonthName(l.month, l.isLeap)}${lunarDayName(l.day)}`;
};
