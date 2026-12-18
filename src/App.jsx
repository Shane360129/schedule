import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  ChevronLeft, ChevronRight, X, Sparkles, Clock, Trash2,
  Loader2, Save, AlignLeft, Leaf, CheckSquare, Plus, Edit, Coffee, Settings, Copy, User, Users, CalendarHeart, Palette, Check, AlertCircle, Type, Download, List, AlertTriangle, Calendar,
  ArrowLeft, Wallet, MessageCircle, Send, Reply, Search, CalendarSearch, Moon
} from 'lucide-react';
import { lunarLabel, lunarFullText } from './lib/lunar.js';
import { searchEvents, splitHighlight, snippetAround } from './lib/eventSearch.js';
import { initializeApp } from 'firebase/app';
import {
  getAuth, onAuthStateChanged, signInAnonymously,
  setPersistence, browserLocalPersistence, inMemoryPersistence
} from 'firebase/auth';
import {
  getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, query, onSnapshot, addDoc, updateDoc, deleteDoc, doc, setDoc, getDoc, arrayUnion, where, serverTimestamp, orderBy, limit
} from 'firebase/firestore';

const firebaseConfig = {
  apiKey: "AIzaSyAaeMl8u3S8Atf5b9Z4MvYRfxNWqyxjvck",
  authDomain: "schdule-f5cda.firebaseapp.com",
  projectId: "schdule-f5cda",
  storageBucket: "schdule-f5cda.firebasestorage.app",
  messagingSenderId: "318490887020",
  appId: "1:318490887020:web:115d4b35f544455768e949",
  measurementId: "G-Q7ZEKV7YEH"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
// 公司網路 (Cloudflare Zero Trust / 各種代理防火牆) 會攔截或緩衝 Firestore 預設的
// WebChannel 串流連線，造成 onSnapshot 收不到即時更新、連線反覆斷掉。
// 強制 long-polling 讓每個請求都是會結束的短連線，代理環境才穩；
// persistentLocalCache 讓斷線瞬間仍先顯示上次同步的資料，不會整頁空掉。
let db;
try {
  db = initializeFirestore(app, {
    experimentalForceLongPolling: true,
    experimentalLongPollingOptions: { timeoutSeconds: 25 },
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  });
} catch (e) {
  console.warn('initializeFirestore with proxy-safe settings failed, falling back to defaults:', e);
  db = getFirestore(app);
}
const appId = 'schdule-f5cda';
// 取得 iCal 訂閱網址的 endpoint (Cloud Function icalLink)，拿到的跟 LINE「匯出」是同一組
const ICAL_LINK_ENDPOINT = `https://asia-east1-${appId}.cloudfunctions.net/icalLink`;

// --- Helper: Haptic Feedback ---
const triggerHaptic = () => {
  if (navigator.vibrate) {
    navigator.vibrate(10);
  }
};

// --- Safe localStorage (iOS Safari Private 模式 / 強隱私瀏覽器會 throw) ---
const safeStorage = {
  getItem(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  setItem(key, value) {
    try { localStorage.setItem(key, value); } catch {}
  },
  removeItem(key) {
    try { localStorage.removeItem(key); } catch {}
  },
};

// --- Fonts ---
const FONTS = {
  naikai: { id: 'naikai', name: '內海字體', bodyClass: 'font-naikai', numClass: 'font-num-naikai' },
};

// --- Themes ---
const THEMES = {
  original: {
    id: 'original',
    name: '日和拿鐵',
    colors: {
      bg: '#FAF9F6', text: '#5F524C', secondaryText: '#998B82', headerBg: '#F5F0EB',
      gridHeaderBg: '#EBE5DF', gridBg: '#FFFFFF', gridEmptyBg: '#FAF9F6', gridWeekendBg: '#F7F3F0',
      border: '#E0D6CC', accent: '#BCAAA4', weekendText: '#C88A8A', weekdayText: '#A18E84',
      modalBg: '#FFFFFF', modalHeaderBg: '#F5F0EB', inputBg: '#FFFFFF', inputBorder: '#E0D6CC', danger: '#D48888',
      onAccent: '#FFFFFF'
    }
  },
  kuromi: {
    id: 'kuromi',
    name: '粉紅戀愛', 
    colors: {
      bg: '#FFF9FB', text: '#5E4048', secondaryText: '#9C8288', headerBg: '#FFF0F5',
      gridHeaderBg: '#FCE4EC', gridBg: '#FFFFFF', gridEmptyBg: '#FFF9FB80', gridWeekendBg: '#FFF0F3',
      border: '#F3D0D9', accent: '#D07890', weekendText: '#C06C84', weekdayText: '#D8A7B1',
      modalBg: '#FFFFFF', modalHeaderBg: '#FFF0F5', inputBg: '#FFFFFF', inputBorder: '#F3D0D9', danger: '#E57373',
      onAccent: '#FFFFFF'
    }
  },
  minimal: {
    id: 'minimal',
    name: '極簡純白', 
    colors: {
      bg: '#FFFFFF', text: '#000000', secondaryText: '#4B5563', headerBg: '#FFFFFF',
      gridHeaderBg: '#F3F4F6', gridBg: '#FFFFFF', gridEmptyBg: '#FAFAFA', gridWeekendBg: '#F9FAFB',
      border: '#D1D5DB', accent: '#000000', weekendText: '#DC2626', weekdayText: '#374151',
      modalBg: '#FFFFFF', modalHeaderBg: '#F9FAFB', inputBg: '#FFFFFF', inputBorder: '#9CA3AF', danger: '#B91C1C',
      onAccent: '#FFFFFF'
    }
  },
  onepiece: {
    id: 'onepiece',
    name: '航海王', // Soft Pastel Blue Theme
    colors: {
      bg: '#F0F9FF',          // Alice Blue (Very soft)
      text: '#455A64',        // Blue Grey (Softer than black)
      secondaryText: '#90A4AE', 
      headerBg: '#E3F2FD',    // Soft Blue Header
      gridHeaderBg: '#FFF59D', // Soft Straw Hat Yellow (Secondary ID)
      gridBg: '#FFFFFF',      
      gridEmptyBg: '#F0F9FF80', 
      gridWeekendBg: '#FFEBEE', // Soft Red tint for weekends
      border: '#81D4FA',      // Soft Blue Border
      accent: '#4FC3F7',      // Soft Blue Accent
      weekendText: '#E57373', // Soft Red
      weekdayText: '#0277BD', // Ocean Blue
      modalBg: '#FFFFFF',
      modalHeaderBg: '#E3F2FD', 
      inputBg: '#FFFFFF',
      inputBorder: '#81D4FA',
      danger: '#EF5350',      // Soft Red
      onAccent: '#FFFFFF'
    }
  },
  dark: {
    id: 'dark',
    name: '午夜黑咖',
    dark: true, // 聊天室等區塊據此切換深色配色
    colors: {
      bg: '#0E0E10',          // 近黑主背景
      text: '#EAE5DF',        // 暖白文字
      secondaryText: '#98908A',
      headerBg: '#141416',
      gridHeaderBg: '#1D1D20',
      gridBg: '#17171A',
      gridEmptyBg: '#111113',
      gridWeekendBg: '#1B171A', // 週末微暖色調
      border: '#2C2C31',
      accent: '#C2A385',      // 拿鐵金 (品牌色)，黑底上當主色
      weekendText: '#D99090',
      weekdayText: '#A29890',
      modalBg: '#1B1B1E',
      modalHeaderBg: '#222226',
      inputBg: '#222226',
      inputBorder: '#3A3A41',
      danger: '#E08888',
      onAccent: '#181310'     // 金色按鈕上用深字，白字在金底上會糊
    }
  },
  // ---- 以下是後來加的主題：每個都要有跟上面同一組顏色欄位 ----
  // border／gridHeaderBg／text／accent 在畫面上會被接上透明度（例如 border + '20'），
  // 所以這四個一定要寫成六碼色碼。欄位齊不齊、對比夠不夠有測試把關（test/themes.test.js）。
  matcha: {
    id: 'matcha',
    name: '抹茶和紙',
    colors: {
      bg: '#F6F5EC', text: '#3F4A3A', secondaryText: '#69735E', headerBg: '#EEF0E2',
      gridHeaderBg: '#E2E7D3', gridBg: '#FFFFFF', gridEmptyBg: '#F6F5EC', gridWeekendBg: '#F3F5EA',
      border: '#D5DBC3', accent: '#577F45', weekendText: '#AB543D', weekdayText: '#6D7A5E',
      modalBg: '#FFFFFF', modalHeaderBg: '#EEF0E2', inputBg: '#FFFFFF', inputBorder: '#D5DBC3', danger: '#C05546',
      onAccent: '#FFFFFF'
    }
  },
  aizome: {
    id: 'aizome',
    name: '日式藍染',
    colors: {
      bg: '#F5F4EE', text: '#2F3A4D', secondaryText: '#667080', headerBg: '#E9EDF2',
      gridHeaderBg: '#DDE4EC', gridBg: '#FFFFFF', gridEmptyBg: '#F5F4EE', gridWeekendBg: '#F1F3F6',
      border: '#CCD5E0', accent: '#3D6593', weekendText: '#B44A56', weekdayText: '#5F7088',
      modalBg: '#FFFFFF', modalHeaderBg: '#E9EDF2', inputBg: '#FFFFFF', inputBorder: '#CCD5E0', danger: '#C1525D',
      onAccent: '#FFFFFF'
    }
  },
  lavender: {
    id: 'lavender',
    name: '薰衣草',
    colors: {
      bg: '#F8F6FC', text: '#463F5C', secondaryText: '#736B88', headerBg: '#F0ECF8',
      gridHeaderBg: '#E6E0F3', gridBg: '#FFFFFF', gridEmptyBg: '#F8F6FC', gridWeekendBg: '#F5F1FA',
      border: '#DAD2EC', accent: '#7C67B8', weekendText: '#B04978', weekdayText: '#796E9C',
      modalBg: '#FFFFFF', modalHeaderBg: '#F0ECF8', inputBg: '#FFFFFF', inputBorder: '#DAD2EC', danger: '#C44D70',
      onAccent: '#FFFFFF'
    }
  },
  peach: {
    id: 'peach',
    name: '蜜桃夕陽',
    colors: {
      bg: '#FFF8F2', text: '#5A4238', secondaryText: '#846B5E', headerBg: '#FFEFE4',
      gridHeaderBg: '#FCE3D3', gridBg: '#FFFFFF', gridEmptyBg: '#FFF8F2', gridWeekendBg: '#FFF3EA',
      border: '#F2D3BF', accent: '#C54F35', weekendText: '#C14343', weekdayText: '#94705D',
      modalBg: '#FFFFFF', modalHeaderBg: '#FFEFE4', inputBg: '#FFFFFF', inputBorder: '#F2D3BF', danger: '#CD4848',
      onAccent: '#FFFFFF'
    }
  },
  morandi: {
    id: 'morandi',
    name: '莫蘭迪',
    colors: {
      bg: '#F4F2EF', text: '#4E4B4A', secondaryText: '#6F6B68', headerBg: '#EAE7E3',
      gridHeaderBg: '#DEDAD6', gridBg: '#FDFCFB', gridEmptyBg: '#F4F2EF', gridWeekendBg: '#F0EDEA',
      border: '#D3CEC9', accent: '#63787B', weekendText: '#9B575C', weekdayText: '#716E6A',
      modalBg: '#FFFFFF', modalHeaderBg: '#EAE7E3', inputBg: '#FFFFFF', inputBorder: '#D3CEC9', danger: '#AF5F5F',
      onAccent: '#FFFFFF'
    }
  },
  forest: {
    id: 'forest',
    name: '森林木屋',
    colors: {
      bg: '#F7F4EC', text: '#3A4234', secondaryText: '#786A57', headerBg: '#EFE9DB',
      gridHeaderBg: '#E4DCC8', gridBg: '#FFFEFA', gridEmptyBg: '#F7F4EC', gridWeekendBg: '#F4EFE3',
      border: '#D9CFB8', accent: '#2F6B4F', weekendText: '#A85334', weekdayText: '#7B6C54',
      modalBg: '#FFFFFF', modalHeaderBg: '#EFE9DB', inputBg: '#FFFFFF', inputBorder: '#D9CFB8', danger: '#BA5640',
      onAccent: '#FFFFFF'
    }
  },
  starry: {
    id: 'starry',
    name: '星空',
    dark: true,
    colors: {
      bg: '#0E1022', text: '#E4E7F5', secondaryText: '#8F96B8', headerBg: '#141833',
      gridHeaderBg: '#1B2040', gridBg: '#151933', gridEmptyBg: '#101329', gridWeekendBg: '#1A1B3A',
      border: '#2B3158', accent: '#F2C96B', weekendText: '#F09AB0', weekdayText: '#9AA2C9',
      modalBg: '#181C38', modalHeaderBg: '#1F2446', inputBg: '#1F2446', inputBorder: '#394070', danger: '#F08A9B',
      onAccent: '#1B1730'
    }
  }
};

// 聊天室配色 (Gemini 風格)：亮色主題共用原本的淺色系，深色主題換成對應暗色
const CHAT_COLORS_LIGHT = {
  bg: '#F0F4F9', surface: '#FFFFFF', border: '#E0E3E7', inputBorder: '#DDE3EA',
  text: '#1F1F1F', secondary: '#575B5F', ownBubble: '#D3E3FD', ownText: '#1F1F1F', datePill: '#E1E6ED',
  quoteOwnBg: 'rgba(255,255,255,0.6)', quoteOtherBg: '#F0F4F9', quoteBar: '#7BA7F0'
};
const CHAT_COLORS_DARK = {
  bg: '#101013', surface: '#1E1E22', border: '#2C2C31', inputBorder: '#3A3A41',
  text: '#EAE5DF', secondary: '#98908A', ownBubble: '#3B4A61', ownText: '#E9EEF8', datePill: '#232328',
  quoteOwnBg: 'rgba(255,255,255,0.12)', quoteOtherBg: 'rgba(255,255,255,0.07)', quoteBar: '#8AB4F8'
};

// --- Palette (Techo + Morandi + Pastels) ---
const TECHO_COLORS = {
  smokedPlum: { name: '煙燻梅', hex: '#8E4A49', text: '#FFFFFF' },
  ironBlue: { name: '鐵藍灰', hex: '#546E7A', text: '#FFFFFF' },
  mossGreen: { name: '苔蘚綠', hex: '#556B2F', text: '#FFFFFF' },
  ocher: { name: '赭石黃', hex: '#B8860B', text: '#FFFFFF' },
  latte: { name: '深咖啡', hex: '#6D4C41', text: '#FFFFFF' },
  tea: { name: '重焙茶', hex: '#A1887F', text: '#FFFFFF' },
  mist: { name: '暴風藍', hex: '#78909C', text: '#FFFFFF' },
  sakura: { name: '乾燥櫻', hex: '#EC407A', text: '#FFFFFF' },
  mint: { name: '松針綠', hex: '#26A69A', text: '#FFFFFF' },
  lemon: { name: '蜂蜜黃', hex: '#C0CA33', text: '#FFFFFF' },
  lavender: { name: '紫羅蘭', hex: '#7E57C2', text: '#FFFFFF' },
  slate: { name: '岩石灰', hex: '#475569', text: '#FFFFFF' },
  pastelSakura: { name: '櫻花氣泡', hex: '#F8BBD0', text: '#880E4F' }, 
  pastelPeach: { name: '蜜桃烏龍', hex: '#FFCCBC', text: '#BF360C' }, 
  pastelCream: { name: '雲朵棉花', hex: '#FFF9C4', text: '#827717' }, 
  pastelMatcha: { name: '抹茶牛奶', hex: '#DCEDC8', text: '#33691E' }, 
  pastelSky: { name: '冰河藍', hex: '#B3E5FC', text: '#01579B' },    
  pastelTaro: { name: '香芋慕斯', hex: '#E1BEE7', text: '#4A148C' },  
  pastelBeige: { name: '燕麥奶', hex: '#F5F5DC', text: '#5D4037' },   
  pastelGrey: { name: '晨霧灰', hex: '#CFD8DC', text: '#37474F' },    
};

// Fallback Holidays (2025-2027)
const FALLBACK_HOLIDAYS = {
  // 2025
  "2025-01-01": { isHoliday: true, name: "元旦" },
  "2025-01-25": { isHoliday: true, name: "除夕" },
  "2025-01-26": { isHoliday: true, name: "春節" },
  "2025-01-27": { isHoliday: true, name: "春節" },
  "2025-01-28": { isHoliday: true, name: "春節" },
  "2025-02-28": { isHoliday: true, name: "和平紀念日" },
  "2025-04-03": { isHoliday: true, name: "兒童節" },
  "2025-04-04": { isHoliday: true, name: "清明節" },
  "2025-05-31": { isHoliday: true, name: "端午節" },
  "2025-10-06": { isHoliday: true, name: "中秋節" },
  "2025-10-10": { isHoliday: true, name: "國慶日" },
  // 2026
  "2026-01-01": { isHoliday: true, name: "元旦" },
  "2026-02-17": { isHoliday: true, name: "春節" },
  // 2027
  "2027-01-01": { isHoliday: true, name: "元旦" },
  "2027-02-05": { isHoliday: true, name: "除夕" },
  "2027-02-06": { isHoliday: true, name: "春節" },
};

// --- 帳務 (Finance)：分類定義，與後端 functions/index.js 對齊 ---
const EXPENSE_CATEGORIES = {
  food: { name: '餐飲', emoji: '🍜', hex: '#8E4A49' },
  transport: { name: '交通', emoji: '🚗', hex: '#546E7A' },
  shopping: { name: '購物', emoji: '🛒', hex: '#B8860B' },
  entertainment: { name: '娛樂', emoji: '🎮', hex: '#7E57C2' },
  home: { name: '居住', emoji: '🏠', hex: '#6D4C41' },
  medical: { name: '醫療', emoji: '💊', hex: '#26A69A' },
  other: { name: '其他', emoji: '📦', hex: '#78909C' },
};

const fmtMoney = (n) => Number(n || 0).toLocaleString('en-US');

const addDaysToDateStr = (dateStr, days) => {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return formatDate(d);
};

const monthKeyAdd = (mk, delta) => {
  const [y, m] = mk.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

const clampDayToMonthKey = (mk, day) => {
  const [y, m] = mk.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return `${mk}-${String(Math.min(day, last)).padStart(2, '0')}`;
};

// 下一個「每月 day 號」(含今天)
const nextMonthlyDateStr = (day, todayStr) => {
  const mk = todayStr.slice(0, 7);
  let cand = clampDayToMonthKey(mk, day);
  if (cand < todayStr) cand = clampDayToMonthKey(monthKeyAdd(mk, 1), day);
  return cand;
};

// 信用卡本期帳期：上個結帳日隔天 ~ 下個結帳日
const cardCycleOf = (day, todayStr) => {
  const endStr = nextMonthlyDateStr(day, todayStr);
  const prevStmt = clampDayToMonthKey(monthKeyAdd(endStr.slice(0, 7), -1), day);
  return { startStr: addDaysToDateStr(prevStmt, 1), endStr };
};

const dateStrDiffDays = (a, b) =>
  Math.round((new Date(a + 'T00:00:00').getTime() - new Date(b + 'T00:00:00').getTime()) / 86400000);

const getDaysInMonth = (year, month) => new Date(year, month + 1, 0).getDate();
// 統一週起始為「週一」，回傳值 0=Mon, 1=Tue, ..., 6=Sun
const getFirstDayOfMonth = (year, month) => (new Date(year, month, 1).getDay() + 6) % 7;
const dayOfWeekMonFirst = (date) => (date.getDay() + 6) % 7;
const formatDate = (date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

// --- Error Boundary ---
class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) { return { hasError: true, error }; }
  componentDidCatch(error, errorInfo) { console.error("UI Crash:", error, errorInfo); }
  handleReset = () => { try { localStorage.clear(); } catch {} window.location.reload(); }
  render() {
    if (this.state.hasError) {
      return (
        <div className="h-dvh flex flex-col items-center justify-center bg-[#F5F1E9] text-[#5D4037] p-6 text-center font-sans">
          <div className="bg-red-100 p-4 rounded-full mb-4"><AlertTriangle className="w-10 h-10 text-red-500" /></div>
          <h1 className="text-xl font-bold mb-2">哎呀，應用程式出錯了</h1>
          <p className="mb-6 text-sm opacity-70">可能是資料讀取錯誤或快取衝突。</p>
          <button onClick={this.handleReset} className="bg-[#5D4037] text-white px-6 py-3 rounded-xl shadow-md font-bold hover:opacity-90 transition-opacity active:scale-95">重置並重新整理</button>
        </div>
      );
    }
    return this.props.children;
  }
}

// --- 主題預覽卡（設定 → 主題風格）---
// 用那個主題自己的顏色畫一小塊月曆：標題列、平日／週末格子、今天的圓圈、行程條，
// 不用切換就看得出整體是什麼樣子。
const ThemePreviewCard = ({ t, selected, ringColor, ringOffsetColor, onSelect }) => {
  const c = t.colors;
  const cells = [
    { day: 7, bar: c.weekdayText },
    { day: 8, today: true },
    { day: 9, weekend: true, bar: c.accent },
    { day: 10, weekend: true, red: true },
  ];
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      aria-label={`主題：${t.name}`}
      className={`relative rounded-xl border overflow-hidden flex flex-col transition-all active:scale-95 ${selected ? 'ring-2 ring-offset-1' : 'hover:scale-105'}`}
      style={{
        backgroundColor: c.bg,
        borderColor: c.border,
        '--tw-ring-color': ringColor,
        '--tw-ring-offset-color': ringOffsetColor
      }}
    >
      <div className="h-3.5 w-full flex items-center justify-between px-1.5" style={{ backgroundColor: c.headerBg }}>
        <span className="block h-1 w-6 rounded-full" style={{ backgroundColor: c.text, opacity: 0.6 }} />
        <span className="block h-1.5 w-1.5 rounded-full" style={{ backgroundColor: c.accent }} />
      </div>
      <div className="w-full grid grid-cols-4" style={{ borderTop: `1px solid ${c.border}`, borderBottom: `1px solid ${c.border}` }}>
        {cells.map((cell, i) => (
          <div
            key={cell.day}
            className="h-8 flex flex-col items-center pt-0.5 gap-0.5"
            style={{ backgroundColor: cell.weekend ? c.gridWeekendBg : c.gridBg, borderLeft: i === 0 ? 'none' : `1px solid ${c.border}` }}
          >
            <span
              className="h-3.5 w-3.5 rounded-full flex items-center justify-center text-[9px] leading-none font-bold font-num-naikai"
              style={{
                backgroundColor: cell.today ? c.accent : 'transparent',
                color: cell.today ? c.onAccent : cell.red ? c.weekendText : c.text
              }}
            >
              {cell.day}
            </span>
            {cell.bar && <span className="block h-1.5 w-4/5 rounded-sm" style={{ backgroundColor: cell.bar }} />}
          </div>
        ))}
      </div>
      <span className="block w-full px-1 py-1 text-[10px] font-bold text-center truncate" style={{ color: c.text }}>{t.name}</span>
      {selected && (
        <span className="absolute top-0.5 right-0.5 h-3.5 w-3.5 rounded-full flex items-center justify-center shadow" style={{ backgroundColor: c.accent, color: c.onAccent }}>
          <Check className="w-2.5 h-2.5" strokeWidth={3.5} />
        </span>
      )}
    </button>
  );
};

// 「跳到指定年月」選單可以選的年份範圍
const PICKER_MIN_YEAR = 1950;
const PICKER_MAX_YEAR = 2100;
const PICKER_YEARS = Array.from({ length: PICKER_MAX_YEAR - PICKER_MIN_YEAR + 1 }, (_, i) => PICKER_MIN_YEAR + i);

// 搜尋結果每一區最多先畫幾列（再多就請使用者多打幾個字縮小範圍）
const SEARCH_ROWS_PER_SECTION = 40;

// --- Toast Component ---
const ToastContainer = ({ toasts }) => {
  return (
    <div className="fixed bottom-6 left-0 right-0 flex flex-col items-center gap-2 pointer-events-none z-[100]">
      {toasts.map(toast => (
        <div key={toast.id} className="toast-enter bg-gray-800/90 text-white px-4 py-2 rounded-full shadow-lg text-sm font-bold flex items-center gap-2 backdrop-blur-sm">
           {toast.type === 'success' && <Check className="w-4 h-4 text-green-400" />}
           {toast.type === 'error' && <AlertCircle className="w-4 h-4 text-red-400" />}
           {toast.message}
        </div>
      ))}
    </div>
  );
};

// --- Holiday Animation Component ---
const HolidayAnimation = ({ type, onDismiss }) => {
   if (!type) return null;
   let content = null;
   let bgColor = 'bg-black/80';
   
   switch(type) {
     case 'cny': 
       content = (<div className="text-center animate-bounce"><div className="text-9xl mb-4 animate-shake-crazy">🧨</div><div className="text-6xl animate-pulse">🧧</div><h2 className="text-white text-4xl font-bold mt-8 font-num-naikai">新年快樂!</h2></div>);
       bgColor = 'bg-red-900/90';
       break;
     case 'dragon':
       content = (<div className="text-center"><div className="text-9xl animate-float-slow">🐲</div><div className="text-6xl mt-4 animate-float-fast delay-100">🛶</div><h2 className="text-white text-4xl font-bold mt-8 font-num-naikai">端午安康</h2></div>);
       bgColor = 'bg-emerald-900/90';
       break;
     case 'moon':
       content = (<div className="text-center"><div className="text-9xl animate-spin-slow">🌕</div><div className="text-6xl mt-4 animate-bounce">🐇</div><h2 className="text-white text-4xl font-bold mt-8 font-num-naikai">中秋團圓</h2></div>);
       bgColor = 'bg-slate-900/90';
       break;
     case 'xmas':
       content = (<div className="text-center relative"><div className="absolute inset-0 pointer-events-none">{[...Array(10)].map((_, i) => (<div key={i} className="text-2xl absolute animate-snow-fall" style={{ left: `${Math.random()*100}%`, animationDelay: `${Math.random()*5}s` }}>❄️</div>))}</div><div className="text-9xl animate-sway">🎄</div><div className="text-6xl mt-2">🎅</div><h2 className="text-white text-4xl font-bold mt-8 font-num-naikai">Merry Christmas</h2></div>);
       bgColor = 'bg-green-900/90';
       break;
     case 'love':
       content = (<div className="text-center"><div className="text-9xl animate-heartbeat text-red-500">💖</div><div className="text-6xl mt-4 animate-float-slow">💌</div><h2 className="text-white text-4xl font-bold mt-8 font-num-naikai">Happy Valentine's</h2></div>);
       bgColor = 'bg-pink-900/90';
       break;
     default: return null;
   }
   return (
     <div className={`fixed inset-0 z-[100] flex items-center justify-center ${bgColor} backdrop-blur-md transition-all duration-500 cursor-pointer`} onClick={onDismiss}>
       {content}
       <div className="absolute bottom-10 text-white/50 text-sm">點擊螢幕關閉特效</div>
     </div>
   );
};

// LINE「本月行事曆」卡片帶 ?uid=<綁定的裝置ID>&month=YYYY-MM：
// 套用綁定的行事曆 (存成自訂 ID，之後直接開也是這本)、跳到該月，再把參數從網址清掉
const LAUNCH_PARAMS = (() => {
  const result = { month: null };
  try {
    const params = new URLSearchParams(window.location.search);
    const uid = params.get('uid');
    if (uid && /^[A-Za-z0-9_-]{6,128}$/.test(uid)) safeStorage.setItem('bibi_custom_uid', uid);
    const m = params.get('month')?.match(/^(\d{4})-(\d{1,2})$/);
    if (m && +m[2] >= 1 && +m[2] <= 12) result.month = new Date(+m[1], +m[2] - 1, 1);
    if (params.has('uid') || params.has('month') || params.has('openExternalBrowser')) {
      ['uid', 'month', 'openExternalBrowser'].forEach((k) => params.delete(k));
      const qs = params.toString();
      window.history.replaceState(null, '', window.location.pathname + (qs ? `?${qs}` : '') + window.location.hash);
    }
  } catch {}
  return result;
})();

const App = () => {
  const [user, setUser] = useState(null);
  const [customUserId, setCustomUserId] = useState(safeStorage.getItem('bibi_custom_uid') || '');

  const [currentDate, setCurrentDate] = useState(() => {
      if (LAUNCH_PARAMS.month) return LAUNCH_PARAMS.month;
      const savedDate = safeStorage.getItem('bibi_last_view_date');
      return savedDate && !isNaN(new Date(savedDate).getTime()) ? new Date(savedDate) : new Date();
  });

  const [slideDirection, setSlideDirection] = useState(''); 
  const [animationKey, setAnimationKey] = useState(0); 
  
  const [events, setEvents] = useState([]);
  const [roleSettings, setRoleSettings] = useState({ role1: '我', role2: '夥伴' });
  
  // Theme State
  const [currentThemeId, setCurrentThemeId] = useState(safeStorage.getItem('bibi_theme') || 'original');
  const theme = THEMES[currentThemeId] || THEMES.original;
  const chatC = theme.dark ? CHAT_COLORS_DARK : CHAT_COLORS_LIGHT;

  // Font State (Locked to NaikaiFont)
  const currentFont = FONTS.naikai;

  const [loading, setLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false); 
  const [toasts, setToasts] = useState([]);
  const [holidayType, setHolidayType] = useState(null);
  
  // Initial Holiday Data
  const [holidayData, setHolidayData] = useState(() => {
    const initialData = {};
    Object.entries(FALLBACK_HOLIDAYS).forEach(([date, info]) => {
        const y = parseInt(date.split('-')[0]);
        if (!initialData[y]) initialData[y] = {};
        initialData[y][date] = info;
    });
    return initialData;
  });

  // Modals
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isDayViewModalOpen, setIsDayViewModalOpen] = useState(false); 
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false); 
  const [isUpcomingModalOpen, setIsUpcomingModalOpen] = useState(false);
  // 搜尋行程／跳到指定年月（入口在右下角「+」旁邊的小膠囊）
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef(null);
  const [isMonthPickerOpen, setIsMonthPickerOpen] = useState(false);
  const [pickerYear, setPickerYear] = useState(() => new Date().getFullYear());
  // 月曆格子是否顯示農曆（預設關，設定裡可以開）
  const [showLunar, setShowLunar] = useState(() => safeStorage.getItem('bibi_show_lunar') === '1');

  const [viewingDate, setViewingDate] = useState(null);
  const [editingId, setEditingId] = useState(null);

  const [formTitle, setFormTitle] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formStartDate, setFormStartDate] = useState('');
  const [formEndDate, setFormEndDate] = useState('');
  const [formIsAllDay, setFormIsAllDay] = useState(true);
  const [formStartTime, setFormStartTime] = useState('09:00');
  const [formEndTime, setFormEndTime] = useState('10:00');
  const [formColor, setFormColor] = useState('latte');
  const [formEventType, setFormEventType] = useState('common');

  const [tempRole1, setTempRole1] = useState('');
  const [tempRole2, setTempRole2] = useState('');

  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [isIOSSafari, setIsIOSSafari] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [showIOSInstallGuide, setShowIOSInstallGuide] = useState(false);

  // --- 帳務頁 (隱藏頁：長按 logo 進入) / 聊天室 ---
  const [view, setView] = useState('calendar'); // 'calendar' | 'finance' | 'chat'
  const [chatRole, setChatRole] = useState(safeStorage.getItem('bibi_chat_role') || '');
  const [chatMsgs, setChatMsgs] = useState([]);
  const [chatInput, setChatInput] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const chatListRef = useRef(null);
  const [chatReplyTo, setChatReplyTo] = useState(null); // { id, by, text }：回覆模式中的目標訊息
  const [chatFlashId, setChatFlashId] = useState(null); // 點引用跳回原訊息時短暫高亮
  const chatInputRef = useRef(null);
  const chatMsgEls = useRef({});        // 訊息 id → DOM 節點，供「跳回原訊息」捲動用
  const chatPressTimer = useRef(null);
  const chatPressFired = useRef(false); // 長按觸發後吃掉接著的 click，避免誤觸刪除/跳轉
  const chatLastTouchAt = useRef(0);    // 忽略 touch 之後瀏覽器補發的合成 mouse 事件
  const [financeId, setFinanceId] = useState(safeStorage.getItem('bibi_finance_id') || '');
  const [financeIdInput, setFinanceIdInput] = useState('');
  const [finTab, setFinTab] = useState('bills'); // 'bills' | 'expenses'
  const [finBills, setFinBills] = useState([]);
  const [finMonth, setFinMonth] = useState(() => formatDate(new Date()).slice(0, 7));
  const [finMonthExpenses, setFinMonthExpenses] = useState([]);
  const [finRecentExpenses, setFinRecentExpenses] = useState([]); // 近 62 天，算卡片帳期用
  const [editingExpense, setEditingExpense] = useState(null); // null | {isNew?, id?, ...}
  const [finSaving, setFinSaving] = useState(false);
  const logoPressTimer = useRef(null);
  const logoLongPressed = useRef(false);

  const touchStartX = useRef(null);
  const touchEndX = useRef(null);
  const minSwipeDistance = 50;
  const toastIdRef = useRef(0);

  const addToast = (message, type = 'success') => {
    const id = ++toastIdRef.current;
    setToasts(prev => [...prev, { id, message, type }]);
    setTimeout(() => { setToasts(prev => prev.filter(t => t.id !== id)); }, 3000);
  };
  
  useEffect(() => {
    safeStorage.setItem('bibi_last_view_date', currentDate.toISOString());
  }, [currentDate]);

  useEffect(() => {
    const initAuth = async () => {
      try {
        // 預設 IndexedDB persist；在無痕模式 / iOS Private Browsing 會 throw → 退回 in-memory
        try {
          await setPersistence(auth, browserLocalPersistence);
        } catch (persistErr) {
          console.warn('IndexedDB persistence unavailable, falling back to in-memory:', persistErr);
          try { await setPersistence(auth, inMemoryPersistence); } catch {}
        }
        await signInAnonymously(auth);
      } catch (e) {
        console.error("Auth Failed:", e);
        setLoading(false);
        addToast('登入失敗，請檢查網路連線', 'error');
      }
    };
    initAuth();
    return onAuthStateChanged(auth, (u) => { setUser(u); if(u) setLoading(false); });
  }, []);

  useEffect(() => {
    // 5 秒沒登入成功就先放使用者進來看畫面 (即使無法同步 Firestore 也至少不會卡 spinner)
    const timer = setTimeout(() => { if(loading) { console.warn("Forced loading stop due to timeout"); setLoading(false); } }, 5000);
    return () => clearTimeout(timer);
  }, [loading]);

  useEffect(() => {
    const handler = (e) => { e.preventDefault(); setDeferredPrompt(e); };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  useEffect(() => {
    const ua = window.navigator.userAgent;
    const isIOS = /iPad|iPhone|iPod/.test(ua) && !window.MSStream;
    // iOS Safari = WebKit on iOS, exclude Chrome/Firefox/Edge for iOS
    const isSafari = isIOS && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
    const standalone =
      window.navigator.standalone === true ||
      window.matchMedia('(display-mode: standalone)').matches;
    setIsIOSSafari(isSafari);
    setIsStandalone(standalone);
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (showIOSInstallGuide) setShowIOSInstallGuide(false);
      else if (isEditModalOpen) setIsEditModalOpen(false);
      else if (isSearchOpen) setIsSearchOpen(false);
      else if (isMonthPickerOpen) setIsMonthPickerOpen(false);
      else if (isUpcomingModalOpen) setIsUpcomingModalOpen(false);
      else if (isDayViewModalOpen) setIsDayViewModalOpen(false);
      else if (isSettingsModalOpen) setIsSettingsModalOpen(false);
      else if (editingExpense) setEditingExpense(null);
      else if (view !== 'calendar') setView('calendar');
      else if (holidayType) setHolidayType(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isEditModalOpen, isSearchOpen, isMonthPickerOpen, isUpcomingModalOpen, isDayViewModalOpen, isSettingsModalOpen, holidayType, showIOSInstallGuide, editingExpense, view]);

  // 電腦鍵盤快捷鍵：← → 換月、T 回到今天、/ 搜尋行程、G 跳到指定年月。
  // 只在月曆畫面、沒開任何視窗、也不是正在輸入框裡打字的時候才有作用。
  useEffect(() => {
    const onKey = (e) => {
      if (loading || view !== 'calendar') return;
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (isEditModalOpen || isSearchOpen || isMonthPickerOpen || isUpcomingModalOpen || isDayViewModalOpen || isSettingsModalOpen || showIOSInstallGuide || holidayType) return;
      const el = e.target;
      if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return;
      const key = typeof e.key === 'string' && e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (key === 'ArrowLeft') handlePrevMonth();
      else if (key === 'ArrowRight') handleNextMonth();
      else if (key === 't') handleToday();
      else if (key === '/') openSearch();
      else if (key === 'g') openMonthPicker();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [loading, view, currentDate, isEditModalOpen, isSearchOpen, isMonthPickerOpen, isUpcomingModalOpen, isDayViewModalOpen, isSettingsModalOpen, showIOSInstallGuide, holidayType]);

  const handleInstallApp = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') setDeferredPrompt(null);
  };

  useEffect(() => {
    document.body.style.backgroundColor = theme.colors.bg;
    document.body.style.color = theme.colors.text;
    const metaThemeColor = document.querySelector('meta[name="theme-color"]');
    if(metaThemeColor) metaThemeColor.setAttribute('content', theme.colors.bg);
  }, [currentThemeId]);

  useEffect(() => {
    const checkHoliday = () => {
       const today = new Date();
       const y = today.getFullYear();
       const todayStr = formatDate(today);
       const md = todayStr.substring(5);
       if (md === '12-25') { setHolidayType('xmas'); return; }
       if (md === '02-14') { setHolidayType('love'); return; }
       const hInfo = holidayData[y]?.[todayStr];
       if (hInfo) {
          const name = hInfo.name;
          if (name.includes('春節') || name.includes('除夕') || name.includes('過年')) { setHolidayType('cny'); return; }
          if (name.includes('端午')) { setHolidayType('dragon'); return; }
          if (name.includes('中秋')) { setHolidayType('moon'); return; }
       }
    };
    setTimeout(checkHoliday, 1000);
  }, [holidayData]);

  // [FIX] Optimized Holiday Fetch with Fallback Generation
  useEffect(() => {
    const currentYear = currentDate.getFullYear();
    
    const generateFixedHolidays = (y) => ({
        [`${y}-01-01`]: { isHoliday: true, name: "元旦" },
        [`${y}-02-28`]: { isHoliday: true, name: "和平紀念日" },
        [`${y}-04-04`]: { isHoliday: true, name: "兒童節" },
        [`${y}-04-05`]: { isHoliday: true, name: "清明節" },
        [`${y}-05-01`]: { isHoliday: true, name: "勞動節" },
        [`${y}-10-10`]: { isHoliday: true, name: "國慶日" },
        [`${y}-12-25`]: { isHoliday: false, name: "聖誕節" },
        [`${y}-02-14`]: { isHoliday: false, name: "情人節" },
    });

    const fetchHolidays = async () => {
      try {
        console.log(`Fetching holidays for ${currentYear} from API...`);
        const response = await fetch(`https://cdn.jsdelivr.net/gh/ruyut/TaiwanCalendar/data/${currentYear}.json`);
        
        if (!response.ok) {
            throw new Error(`API Error: ${response.status}`);
        }
        
        const rawData = await response.json();
        const formatted = rawData.reduce((acc, curr) => {
          const dStr = curr.date;
          if (dStr && dStr.length === 8) {
             const ymd = `${dStr.substring(0, 4)}-${dStr.substring(4, 6)}-${dStr.substring(6, 8)}`;
             acc[ymd] = { isHoliday: curr.isHoliday, name: curr.description };
          }
          return acc;
        }, {});
        
        // Merge API data
        setHolidayData(prev => ({ ...prev, [currentYear]: formatted }));
        console.log(`Loaded holidays for ${currentYear}`);

      } catch (err) { 
          console.warn(`Failed to fetch holidays for ${currentYear}, generating fixed holidays fallback.`, err);
          const fixedHolidays = generateFixedHolidays(currentYear);
          setHolidayData(prev => {
              const existingData = prev[currentYear] || {};
              return { 
                  ...prev, 
                  [currentYear]: { ...fixedHolidays, ...existingData } 
              };
          });
      }
    };
    
    fetchHolidays();
  }, [currentDate.getFullYear()]);

  useEffect(() => {
    const targetUid = customUserId || user?.uid;
    if (!targetUid) return;
    const qEvents = query(collection(db, 'artifacts', appId, 'users', targetUid, 'bibi_events'));
    const unsubEvents = onSnapshot(qEvents, (snapshot) => {
      const loadedEvents = [];
      snapshot.forEach((doc) => loadedEvents.push({ id: doc.id, ...doc.data() }));
      setEvents(loadedEvents);
      setLoading(false);
    }, (err) => { console.error("Firestore Events Error:", err); setLoading(false); addToast('資料讀取失敗，請重試', 'error'); });

    const settingsDocRef = doc(db, 'artifacts', appId, 'users', targetUid, 'bibi_settings', 'roles');
    const unsubSettings = onSnapshot(settingsDocRef, (docSnap) => { if (docSnap.exists()) setRoleSettings(docSnap.data()); });

    return () => { unsubEvents(); unsubSettings(); };
  }, [user, customUserId]);

  // --- 帳務：bills + 近 62 天記帳 (卡片帳期計算用) ---
  useEffect(() => {
    if (!financeId || view !== 'finance') return;
    const billsCol = collection(db, 'artifacts', appId, 'finance', financeId, 'bills');
    const unsubBills = onSnapshot(query(billsCol), (snap) => {
      const rows = [];
      snap.forEach((d) => rows.push({ id: d.id, ...d.data() }));
      rows.sort((a, b) => (a.day || 0) - (b.day || 0));
      setFinBills(rows);
    }, (err) => console.error('Finance bills error:', err));

    const cutoff = addDaysToDateStr(formatDate(new Date()), -62);
    const expCol = collection(db, 'artifacts', appId, 'finance', financeId, 'expenses');
    const unsubRecent = onSnapshot(query(expCol, where('date', '>=', cutoff)), (snap) => {
      const rows = [];
      snap.forEach((d) => rows.push({ id: d.id, ...d.data() }));
      setFinRecentExpenses(rows);
    }, (err) => console.error('Finance recent expenses error:', err));

    return () => { unsubBills(); unsubRecent(); };
  }, [financeId, view]);

  // --- 帳務：選定月份的記帳明細 ---
  useEffect(() => {
    if (!financeId || view !== 'finance') return;
    const expCol = collection(db, 'artifacts', appId, 'finance', financeId, 'expenses');
    const qm = query(expCol,
      where('date', '>=', `${finMonth}-01`),
      where('date', '<=', clampDayToMonthKey(finMonth, 31)));
    return onSnapshot(qm, (snap) => {
      const rows = [];
      snap.forEach((d) => rows.push({ id: d.id, ...d.data() }));
      rows.sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        const ta = a.createdAt?.seconds || 0;
        const tb = b.createdAt?.seconds || 0;
        return tb - ta;
      });
      setFinMonthExpenses(rows);
    }, (err) => console.error('Finance month expenses error:', err));
  }, [financeId, view, finMonth]);

  // --- 聊天室：即時訂閱 + 傳送 ---
  useEffect(() => {
    const targetUid = customUserId || user?.uid;
    if (!targetUid || view !== 'chat') return;
    const chatCol = collection(db, 'artifacts', appId, 'users', targetUid, 'bibi_chat');
    const qc = query(chatCol, orderBy('at', 'desc'), limit(100));
    return onSnapshot(qc, (snap) => {
      const rows = [];
      snap.forEach((d) => rows.push({ id: d.id, ...d.data() }));
      // 尚未拿到 server timestamp 的（剛送出的）排最後 = 畫面最下方
      rows.sort((a, b) => (a.at?.seconds ?? Infinity) - (b.at?.seconds ?? Infinity));
      setChatMsgs(rows);
    }, (err) => {
      console.error('Chat error:', err);
      if (err?.code === 'permission-denied') addToast('資料庫規則尚未開放聊天室路徑', 'error');
    });
  }, [user, customUserId, view]);

  // 新訊息自動捲到底
  useEffect(() => {
    if (view === 'chat' && chatListRef.current) {
      chatListRef.current.scrollTop = chatListRef.current.scrollHeight;
    }
  }, [chatMsgs.length, view]);

  const pickChatRole = (role) => {
    safeStorage.setItem('bibi_chat_role', role);
    setChatRole(role);
  };

  // --- 回覆指定訊息 (LINE 式)：長按氣泡 (手機) / hover 回覆鈕 (桌機) 進入回覆模式 ---
  const startReplyTo = (m) => {
    triggerHaptic();
    setChatReplyTo({ id: m.id, by: m.by, text: m.text });
    setTimeout(() => chatInputRef.current?.focus(), 60);
  };
  const bubblePressStart = (m, isTouch) => {
    if (isTouch) chatLastTouchAt.current = Date.now();
    else if (Date.now() - chatLastTouchAt.current < 700) return; // touch 後的合成 mousedown
    clearTimeout(chatPressTimer.current);
    chatPressFired.current = false;
    chatPressTimer.current = setTimeout(() => { chatPressFired.current = true; startReplyTo(m); }, 450);
  };
  const bubblePressEnd = (isTouch) => {
    if (isTouch) chatLastTouchAt.current = Date.now();
    clearTimeout(chatPressTimer.current);
  };
  const jumpToChatMsg = (id) => {
    const el = chatMsgEls.current[id];
    if (!el) { addToast('找不到原訊息（可能已刪除或太久遠）', 'error'); return; }
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setChatFlashId(id);
    setTimeout(() => setChatFlashId(null), 1400);
  };

  const sendChatMsg = async () => {
    const text = chatInput.trim();
    const targetUid = customUserId || user?.uid;
    if (!text || !targetUid || !chatRole || chatSending) return;
    if (text.length > 1000) { addToast('訊息太長了（上限 1000 字）', 'error'); return; }
    setChatSending(true);
    try {
      const payload = { text, by: chatRole, at: serverTimestamp() };
      // 引用只存摘要快照，原訊息之後被刪除也還顯示得出來
      if (chatReplyTo) payload.replyTo = { id: chatReplyTo.id, by: chatReplyTo.by, text: String(chatReplyTo.text || '').slice(0, 120) };
      await addDoc(collection(db, 'artifacts', appId, 'users', targetUid, 'bibi_chat'), payload);
      setChatInput('');
      setChatReplyTo(null);
    } catch (e) {
      console.error('Send chat error:', e);
      addToast(e?.code === 'permission-denied' ? '資料庫規則尚未開放聊天室路徑' : '傳送失敗，請重試', 'error');
    } finally {
      setChatSending(false);
    }
  };

  const deleteChatMsg = async (msg) => {
    const targetUid = customUserId || user?.uid;
    if (!targetUid || msg.by !== chatRole) return; // 只能刪自己的
    if (!window.confirm('刪除這則訊息？')) return;
    try {
      await deleteDoc(doc(db, 'artifacts', appId, 'users', targetUid, 'bibi_chat', msg.id));
    } catch (e) {
      addToast('刪除失敗', 'error');
    }
  };

  // --- 帳務：logo 長按進入 ---
  // 不在計時器觸發當下就切頁：手指還壓著就換 DOM，iOS 放開時補發的合成 click
  // 會打在同位置的「返回」鍵上，造成進去馬上被彈回來。改成「長按到 500ms 先震動
  // 標記 armed，放開後由 click（或備援計時器）完成導頁」，並忽略 touch 後的合成 mousedown。
  const logoLastTouchAt = useRef(0);
  const logoNavigateFinance = () => {
    logoLongPressed.current = false;
    setView('finance');
  };
  const handleLogoPressStart = (e) => {
    if (e.type === 'mousedown' && Date.now() - logoLastTouchAt.current < 800) return;
    logoLongPressed.current = false;
    clearTimeout(logoPressTimer.current);
    logoPressTimer.current = setTimeout(() => {
      logoLongPressed.current = true;
      triggerHaptic(); // armed 提示
    }, 500);
  };
  const handleLogoPressMove = () => { clearTimeout(logoPressTimer.current); };
  const handleLogoPressEnd = (e) => {
    clearTimeout(logoPressTimer.current);
    if (e.type === 'touchend' || e.type === 'touchcancel') logoLastTouchAt.current = Date.now();
    // touchcancel = 被系統手勢/通知打斷，視為取消而非放開，不導頁
    if (e.type === 'mouseleave' || e.type === 'touchcancel') { logoLongPressed.current = false; return; }
    if (logoLongPressed.current) {
      // 多數瀏覽器放開後會補發 click → 走 handleLogoClick 導頁；
      // 少數長按後不發 click 的瀏覽器由這個備援計時器導頁
      setTimeout(() => { if (logoLongPressed.current) logoNavigateFinance(); }, 350);
    }
  };
  const handleLogoClick = () => {
    if (logoLongPressed.current) { logoNavigateFinance(); return; }
    openUpcomingList();
  };

  const openFinanceFromSettings = () => {
    setIsSettingsModalOpen(false);
    setView('finance');
  };

  const handleLinkFinanceId = async () => {
    const id = financeIdInput.trim();
    if (!id) { addToast('請貼上帳務 ID', 'error'); return; }
    try {
      const snap = await getDoc(doc(db, 'artifacts', appId, 'finance', id));
      if (!snap.exists()) { addToast('找不到這個帳務 ID，請確認後再試', 'error'); return; }
      safeStorage.setItem('bibi_finance_id', id);
      setFinanceId(id);
      setFinanceIdInput('');
      addToast('帳務空間已連結 ✨');
    } catch (e) {
      console.error('Link finance error:', e);
      if (e?.code === 'permission-denied') {
        addToast('資料庫規則尚未開放帳務路徑，請先更新 Firestore 規則', 'error');
      } else {
        addToast('連結失敗，請重試', 'error');
      }
    }
  };

  const handleUnlinkFinanceId = () => {
    if (!window.confirm('要解除這台裝置與帳務空間的連結嗎？（資料不會刪除，重新貼 ID 即可接回）')) return;
    safeStorage.removeItem('bibi_finance_id');
    setFinanceId('');
    setFinBills([]);
    setFinMonthExpenses([]);
    setFinRecentExpenses([]);
  };

  const saveExpense = async () => {
    if (!editingExpense || !financeId) return;
    const item = (editingExpense.item || '').trim() || '消費'; // 品項可留空，預設「消費」
    const amount = Math.round(Number(editingExpense.amount));
    if (!Number.isFinite(amount) || amount < 1 || amount > 9999999) { addToast('請輸入正確金額', 'error'); return; }
    if (!editingExpense.date || isNaN(new Date(editingExpense.date + 'T00:00:00').getTime())) { addToast('請選擇日期', 'error'); return; }
    if (editingExpense.date > formatDate(new Date())) { addToast('記帳日期不能是未來', 'error'); return; }
    setFinSaving(true);
    const data = {
      date: editingExpense.date,
      item,
      amount,
      category: editingExpense.category || 'other',
      card: editingExpense.card || null,
    };
    try {
      const expCol = collection(db, 'artifacts', appId, 'finance', financeId, 'expenses');
      if (editingExpense.id) {
        await updateDoc(doc(expCol, editingExpense.id), data);
        addToast('記帳已更新 ✨');
      } else {
        await addDoc(expCol, { ...data, createdAt: serverTimestamp() });
        addToast('已補記一筆 🧾');
      }
      setEditingExpense(null);
    } catch (e) {
      console.error('Save expense error:', e);
      addToast('儲存失敗，請重試', 'error');
    } finally {
      setFinSaving(false);
    }
  };

  const deleteExpense = async () => {
    if (!editingExpense?.id || !financeId) return;
    if (!window.confirm(`確定刪除「${editingExpense.item} $${fmtMoney(editingExpense.amount)}」嗎？\n（刪除後會發 LINE 私訊留底）`)) return;
    try {
      await deleteDoc(doc(db, 'artifacts', appId, 'finance', financeId, 'expenses', editingExpense.id));
      setEditingExpense(null);
      addToast('記帳已刪除 🗑️');
    } catch (e) {
      console.error('Delete expense error:', e);
      addToast('刪除失敗，請重試', 'error');
    }
  };

  const handleSaveCustomUid = () => { safeStorage.setItem('bibi_custom_uid', customUserId); window.location.reload(); };
  const handleResetUid = () => { safeStorage.removeItem('bibi_custom_uid'); window.location.reload(); };
  const handleCopyId = () => {
    const text = user?.uid;
    if (!text) return;
    const textArea = document.createElement("textarea");
    textArea.value = text;
    textArea.style.position = "fixed";
    textArea.style.left = "-9999px";
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    try { document.execCommand('copy'); addToast('ID 已複製！'); } catch (err) {}
    document.body.removeChild(textArea);
  };

  const handleSaveRoles = async () => {
    const targetUid = customUserId || user?.uid;
    if (!targetUid) return;
    const newRoles = { role1: tempRole1 || roleSettings.role1, role2: tempRole2 || roleSettings.role2 };
    try { await setDoc(doc(db, 'artifacts', appId, 'users', targetUid, 'bibi_settings', 'roles'), newRoles); setRoleSettings(newRoles); setIsSettingsModalOpen(false); addToast('角色名稱已儲存 ✨'); } catch (e) { addToast('儲存失敗', 'error'); }
  };

  const changeTheme = (newThemeId) => {
    setCurrentThemeId(newThemeId);
    safeStorage.setItem('bibi_theme', newThemeId);
    addToast('主題切換成功 🎨');
  };

  const openSettings = () => {
    setTempRole1(roleSettings.role1);
    setTempRole2(roleSettings.role2);
    setIsSettingsModalOpen(true);
  };

  // === 訂閱到我的日曆 (iCal) ===
  // 訂閱網址由伺服器發，只帶一組隨機 token、不帶裝置 ID：知道 ID 的人能讀寫整本行事曆，
  // 所以 ID 不能出現在會貼到別處的網址裡。跟 LINE「匯出」是同一組，LINE「重設匯出連結」會一起換掉。
  const [icalHttpsUrl, setIcalHttpsUrl] = useState('');
  const [icalBusy, setIcalBusy] = useState(false);
  // 用已儲存的帳號 (切換帳號會 reload)，不用輸入框裡還沒按「切換帳號」的值
  const icalTargetUid = safeStorage.getItem('bibi_custom_uid') || user?.uid || '';
  // 關掉設定就丟掉：下次打開重新取得，在 LINE 重設之後不會留著舊網址
  useEffect(() => { if (!isSettingsModalOpen) setIcalHttpsUrl(''); }, [isSettingsModalOpen]);

  const icalWebcalUrl = icalHttpsUrl.replace(/^https:\/\//, 'webcal://');
  const icalGoogleUrl = icalWebcalUrl
    ? `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(icalWebcalUrl)}`
    : '';

  const handleGetIcalLink = async () => {
    if (!user || !icalTargetUid) { addToast('尚未登入，請重新整理頁面', 'error'); return; }
    setIcalBusy(true);
    try {
      const idToken = await user.getIdToken();
      const resp = await fetch(ICAL_LINK_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ uid: icalTargetUid }),
      });
      const data = resp.ok ? await resp.json() : null;
      if (!data || typeof data.url !== 'string' || !data.url.startsWith('https://')) {
        throw new Error(`icalLink HTTP ${resp.status}`);
      }
      setIcalHttpsUrl(data.url);
    } catch (e) {
      console.error('iCal link error:', e);
      addToast('取得訂閱連結失敗，請稍後再試', 'error');
    } finally {
      setIcalBusy(false);
    }
  };

  const handleCopyIcalUrl = () => {
    if (!icalHttpsUrl) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(icalHttpsUrl).then(
        () => addToast('訂閱網址已複製 ✨'),
        () => addToast('複製失敗', 'error')
      );
    } else {
      try {
        const ta = document.createElement('textarea');
        ta.value = icalHttpsUrl;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        addToast('訂閱網址已複製 ✨');
      } catch (e) {
        addToast('複製失敗', 'error');
      }
    }
  };
  
  const openUpcomingList = () => {
    triggerHaptic();
    setIsUpcomingModalOpen(true);
  };

  const handlePrevMonth = () => {
      triggerHaptic();
      setSlideDirection('slide-in-left');
      setAnimationKey(prev => prev + 1);
      setCurrentDate(new Date(year, month - 1, 1));
  };
  
  const handleNextMonth = () => {
      triggerHaptic();
      setSlideDirection('slide-in-right');
      setAnimationKey(prev => prev + 1);
      setCurrentDate(new Date(year, month + 1, 1));
  };
  
  const handleToday = () => {
      triggerHaptic();
      setSlideDirection(''); 
      setAnimationKey(prev => prev + 1);
      setCurrentDate(new Date());
  };

  // === 搜尋行程：只在已經載入的行程裡找，不另外讀資料庫 ===
  const openSearch = () => {
    triggerHaptic();
    setIsSearchOpen(true);
  };

  const searchResults = useMemo(
    () => (isSearchOpen ? searchEvents(events, searchQuery, formatDate(new Date())) : null),
    [isSearchOpen, events, searchQuery]
  );

  // 打開搜尋時把上次留著的字全選起來：直接打字就換成新的，想沿用也還在
  useEffect(() => {
    if (!isSearchOpen) return;
    const el = searchInputRef.current;
    if (el) { el.focus(); el.select(); }
  }, [isSearchOpen]);

  // 點搜尋結果：月曆先翻到那筆行程所在的月份，再打開行程
  const openFromSearch = (ev) => {
    const [y, m] = ev.startDate.split('-').map(Number);
    if (y && m && (y !== currentDate.getFullYear() || m - 1 !== currentDate.getMonth())) {
      setSlideDirection('');
      setAnimationKey(prev => prev + 1);
      setCurrentDate(new Date(y, m - 1, 1));
    }
    setIsSearchOpen(false);
    openEditModal(null, ev);
  };

  // === 跳到指定年月 ===
  const openMonthPicker = () => {
    triggerHaptic();
    setPickerYear(Math.min(PICKER_MAX_YEAR, Math.max(PICKER_MIN_YEAR, currentDate.getFullYear())));
    setIsMonthPickerOpen(true);
  };

  const jumpToMonth = (targetYear, targetMonth) => {
    triggerHaptic();
    const diff = (targetYear * 12 + targetMonth) - (currentDate.getFullYear() * 12 + currentDate.getMonth());
    setSlideDirection(diff > 0 ? 'slide-in-right' : diff < 0 ? 'slide-in-left' : '');
    setAnimationKey(prev => prev + 1);
    setCurrentDate(new Date(targetYear, targetMonth, 1));
    setIsMonthPickerOpen(false);
  };

  // 選單上那一年，每個月各有幾筆行程（跨月的行程每個月都算），用來在月份上點一個小圓點
  const pickerMonthCounts = useMemo(() => {
    if (!isMonthPickerOpen) return null;
    const counts = new Array(12).fill(0);
    for (const ev of events) {
      if (typeof ev.startDate !== 'string' || !ev.startDate) continue;
      const startKey = ev.startDate.slice(0, 7);
      const endKey = ((typeof ev.endDate === 'string' && ev.endDate) || ev.startDate).slice(0, 7);
      for (let m = 0; m < 12; m++) {
        const key = `${pickerYear}-${String(m + 1).padStart(2, '0')}`;
        if (startKey <= key && endKey >= key) counts[m] += 1;
      }
    }
    return counts;
  }, [isMonthPickerOpen, events, pickerYear]);

  // === 農曆顯示開關（只存在這台裝置上）===
  const toggleLunar = () => {
    triggerHaptic();
    const next = !showLunar;
    setShowLunar(next);
    if (next) safeStorage.setItem('bibi_show_lunar', '1');
    else safeStorage.removeItem('bibi_show_lunar');
    addToast(next ? '月曆會顯示農曆 🌙' : '已關閉農曆顯示');
  };

  const onTouchStart = (e) => { touchEndX.current = null; touchStartX.current = e.targetTouches[0].clientX; };
  const onTouchMove = (e) => { touchEndX.current = e.targetTouches[0].clientX; };
  const onTouchEnd = () => {
    if (!touchStartX.current || !touchEndX.current) return;
    const distance = touchStartX.current - touchEndX.current;
    if (view !== 'calendar') return; // 帳務頁不做月份滑動
    if (isEditModalOpen || isDayViewModalOpen || isSettingsModalOpen || isUpcomingModalOpen || isSearchOpen || isMonthPickerOpen) return;
    if (distance > minSwipeDistance) handleNextMonth();
    if (distance < -minSwipeDistance) handlePrevMonth();
  };

  const eventLanes = useMemo(() => {
    const sorted = [...events].sort((a, b) => {
      if (a.startDate !== b.startDate) return a.startDate.localeCompare(b.startDate);
      const lenA = new Date(a.endDate).getTime() - new Date(a.startDate).getTime();
      const lenB = new Date(b.endDate).getTime() - new Date(b.startDate).getTime();
      if (lenA !== lenB) return lenB - lenA;
      const timeA = a.startTime || '00:00';
      const timeB = b.startTime || '00:00';
      if (timeA !== timeB) return timeA.localeCompare(timeB);
      return a.id.localeCompare(b.id);
    });
    const laneEvents = [];
    const lanes = new Map();
    for (const ev of sorted) {
      let lane = 0;
      while (lane < laneEvents.length) {
        const conflict = laneEvents[lane].some(e =>
          ev.startDate <= e.endDate && ev.endDate >= e.startDate
        );
        if (!conflict) break;
        lane++;
      }
      if (lane === laneEvents.length) laneEvents.push([]);
      laneEvents[lane].push(ev);
      lanes.set(ev.id, lane);
    }
    return lanes;
  }, [events]);

  const getEventSegments = (dateStr) => {
    if (!dateStr) return [];
    const dayEvents = events.filter(ev => dateStr >= ev.startDate && dateStr <= ev.endDate);
    return dayEvents.map(ev => {
      const isStart = dateStr === ev.startDate;
      const isEnd = dateStr === ev.endDate;
      const dayDate = new Date(dateStr + 'T00:00:00');
      const dowMonFirst = dayOfWeekMonFirst(dayDate); // 0=Mon, 6=Sun
      const isMonday = dowMonFirst === 0;
      const isSunday = dowMonFirst === 6;
      // run 起始：事件本身的開始日 或 每週的週一
      const isRunStart = isStart || isMonday;
      let runLength = 0;
      let runEndsAtEventEnd = false;
      if (isRunStart) {
        const evEnd = new Date(ev.endDate + 'T00:00:00');
        // 本週結束 = 同週的週日
        const weekEnd = new Date(dayDate);
        weekEnd.setDate(dayDate.getDate() + (6 - dowMonFirst));
        const runEnd = evEnd.getTime() < weekEnd.getTime() ? evEnd : weekEnd;
        runEndsAtEventEnd = evEnd.getTime() <= weekEnd.getTime();
        runLength = Math.round((runEnd.getTime() - dayDate.getTime()) / 86400000) + 1;
      }
      return {
        ...ev,
        isStart, isEnd, isSunday, isMonday,
        isRunStart, runLength, runEndsAtEventEnd,
        lane: eventLanes.get(ev.id) || 0,
      };
    });
  };

  const handleDayClick = (dateStr) => { 
    triggerHaptic();
    setViewingDate(dateStr); 
    setIsDayViewModalOpen(true); 
  };
  
  const handleDayContextMenu = (e, dateStr) => {
    e.preventDefault(); 
    triggerHaptic();
    openEditModal(dateStr);
  };

  const openEditModal = (dateStr, event = null) => {
     triggerHaptic();
     setEditingId(event ? event.id : null);
     setFormTitle(event ? event.title : '');
     setFormDesc(event ? (event.description || '') : '');
     setFormStartDate(event ? event.startDate : dateStr);
     setFormEndDate(event ? event.endDate : dateStr);
     setFormIsAllDay(event ? event.isAllDay : true);
     setFormStartTime(event ? (event.startTime || '09:00') : '09:00');
     setFormEndTime(event ? (event.endTime || '10:00') : '10:00');
     
     // 預設色與 eventType 對齊：common→latte、me→smokedPlum、partner→pastelCream
     const colorKey = event ? event.color : 'latte';
     setFormColor(colorKey);

     setFormEventType(event ? event.eventType : 'common');
     setIsDayViewModalOpen(false); 
     setIsEditModalOpen(true);
     setIsUpcomingModalOpen(false); 
  };

  const handleStartTimeChange = (e) => {
    const newStart = e.target.value;
    setFormStartTime(newStart);
    if (newStart) {
      const [h, m] = newStart.split(':').map(Number);
      const nextH = (h + 1) % 24;
      const newEnd = `${String(nextH).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
      setFormEndTime(newEnd);
    }
  };

  const saveEvent = async () => {
    triggerHaptic();
    const targetUid = customUserId || user?.uid;
    if (!targetUid) { addToast('尚未登入，請重新整理頁面', 'error'); return; }
    if (!formTitle.trim()) { addToast('請輸入行程標題', 'error'); return; }
    if (!formStartDate || !formEndDate) { addToast('請選擇開始與結束日期', 'error'); return; }

    setIsSaving(true);
    let start = formStartDate;
    let end = formEndDate;
    if (new Date(start) > new Date(end)) {
      [start, end] = [end, start];
      addToast('開始日晚於結束日，已自動互換', 'error');
    }

    const eventData = {
      title: formTitle, description: formDesc,
      startDate: start, endDate: end,
      isAllDay: formIsAllDay, startTime: formStartTime, endTime: formEndTime,
      color: formColor, eventType: formEventType
    };

    try {
      if (editingId) {
        await updateDoc(doc(db, 'artifacts', appId, 'users', targetUid, 'bibi_events', editingId), eventData);
      } else {
        await addDoc(collection(db, 'artifacts', appId, 'users', targetUid, 'bibi_events'), eventData);
      }
      
      setViewingDate(start);

      setIsEditModalOpen(false);
      setIsDayViewModalOpen(true);
      addToast(editingId ? '行程已更新 ✨' : '行程已建立 🎉');
    } catch (e) { 
        console.error("Save Error:", e); 
        addToast('發生錯誤，請重試', 'error');
    } finally {
        setIsSaving(false); 
    }
  };

  const deleteEvent = async () => {
    triggerHaptic();
    const targetUid = customUserId || user?.uid;
    if (!targetUid || !editingId) return;
    if (!window.confirm(`確定要刪除「${formTitle || '此行程'}」嗎？`)) return;
    try {
      await deleteDoc(doc(db, 'artifacts', appId, 'users', targetUid, 'bibi_events', editingId));
      setIsEditModalOpen(false);
      if (viewingDate) setIsDayViewModalOpen(true);
      addToast('行程已刪除 🗑️');
    } catch (e) {
      console.error("Delete Error:", e);
      addToast('刪除失敗，請重試', 'error');
    }
  };

  if (loading) return <div className="h-dvh flex items-center justify-center" style={{ backgroundColor: theme.colors.bg }}><Loader2 className="w-8 h-8 animate-spin" style={{ color: theme.colors.accent }} /></div>;
  
  const dayViewEvents = viewingDate ? events.filter(ev => viewingDate >= ev.startDate && viewingDate <= ev.endDate).sort((a,b) => (a.startTime||'00:00').localeCompare(b.startTime||'00:00')) : [];
  
  const todayStr = formatDate(new Date());
  
  const getDatesInRange = (startDate, endDate) => {
    const date = new Date(startDate);
    const end = new Date(endDate);
    const dates = [];
    while (date <= end) {
      dates.push(formatDate(new Date(date)));
      date.setDate(date.getDate() + 1);
    }
    return dates;
  };

  const activeEvents = events.filter(ev => ev.endDate >= todayStr);

  // 多日事件：以週 (週一~週日) 為單位切段，每段在 upcoming 列表佔一筆，
  // 不再每天重複顯示。同一週的多日事件 → 一筆 (帶迄日)；跨週 → 一週一筆。
  const groupedUpcomingRaw = activeEvents.reduce((acc, ev) => {
    let segStartStr = ev.startDate < todayStr ? todayStr : ev.startDate;
    const evEnd = ev.endDate;
    while (segStartStr <= evEnd) {
      const startDate = new Date(segStartStr + 'T00:00:00');
      const dowMon = dayOfWeekMonFirst(startDate); // 0=Mon, 6=Sun
      const daysToSun = 6 - dowMon;
      const weekEnd = new Date(startDate);
      weekEnd.setDate(startDate.getDate() + daysToSun);
      const weekEndStr = formatDate(weekEnd);
      const segEndStr = weekEndStr < evEnd ? weekEndStr : evEnd;
      if (!acc[segStartStr]) acc[segStartStr] = [];
      acc[segStartStr].push({
        ...ev,
        _segStartDate: segStartStr,
        _segEndDate: segEndStr,
      });
      const nextStart = new Date(weekEnd);
      nextStart.setDate(weekEnd.getDate() + 1);
      segStartStr = formatDate(nextStart);
    }
    return acc;
  }, {});

  const sortedDates = Object.keys(groupedUpcomingRaw).sort();
  const groupedUpcoming = sortedDates.reduce((acc, date) => {
    acc[date] = groupedUpcomingRaw[date].sort((a, b) => {
         if (a.isAllDay && !b.isAllDay) return -1;
         if (!a.isAllDay && b.isAllDay) return 1;
         return (a.startTime || '00:00').localeCompare(b.startTime || '00:00');
    });
    return acc;
  }, {});

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const now = new Date();
  const isCurrentMonth = year === now.getFullYear() && month === now.getMonth();
  const daysInMonth = getDaysInMonth(year, month);
  const firstDay = getFirstDayOfMonth(year, month);
  const days = [];
  for (let i = firstDay - 1; i >= 0; i--) days.push({ day: null, fullDate: '' });
  for (let i = 1; i <= daysInMonth; i++) {
    const dStr = String(i).padStart(2, '0');
    const mStr = String(month + 1).padStart(2, '0');
    days.push({ day: i, fullDate: `${year}-${mStr}-${dStr}` });
  }
  const remainingCells = 42 - days.length;
  for (let i = 1; i <= remainingCells; i++) days.push({ day: null, fullDate: '' });

  return (
    <div className={`h-dvh flex flex-col ${currentFont.bodyClass}`} onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} style={{ backgroundColor: theme.colors.bg, color: theme.colors.text }}>
      <HolidayAnimation type={holidayType} onDismiss={() => setHolidayType(null)} />
      <ToastContainer toasts={toasts} />

      {view === 'calendar' && (<>
      <header className="flex-none flex items-center justify-between px-4 pb-3 pt-[calc(env(safe-area-inset-top)+12px)] z-10 transition-colors duration-300" style={{ backgroundColor: theme.colors.headerBg, borderBottom: `1px solid ${theme.colors.border}40` }}>
        <div className="flex items-center gap-3">
           <div
             onClick={handleLogoClick}
             onMouseDown={handleLogoPressStart}
             onMouseUp={handleLogoPressEnd}
             onMouseLeave={handleLogoPressEnd}
             onTouchStart={handleLogoPressStart}
             onTouchMove={handleLogoPressMove}
             onTouchEnd={handleLogoPressEnd}
             onTouchCancel={handleLogoPressEnd}
             onContextMenu={(e) => e.preventDefault()}
             className="cursor-pointer mr-1 active:opacity-70 transition-opacity select-none"
             style={{ WebkitTouchCallout: 'none' }}
           >
             <img src="icon.png" className="w-8 h-8 object-contain pointer-events-none" alt="Logo" draggable={false} />
           </div>
           <div onClick={handleToday} className="cursor-pointer active:opacity-70 transition-opacity">
             <h1 className="text-xl font-title font-bold tracking-tight text-2xl" style={{ color: theme.colors.text }}>BiBi❣</h1>
             <p className="text-[12px] font-title font-bold uppercase tracking-widest hidden sm:block" style={{ color: theme.colors.secondaryText }}>{year} . {month + 1}</p>
           </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 p-1.5 rounded-2xl border backdrop-blur-sm mr-2" style={{ backgroundColor: theme.colors.gridEmptyBg, borderColor: theme.colors.border + '20' }}>
            <button onClick={handlePrevMonth} className="p-2 rounded-xl transition-colors hover:opacity-70 active:scale-95" style={{ color: theme.colors.secondaryText }} aria-label="上個月"><ChevronLeft className="w-5 h-5" /></button>
            <button onClick={handleToday} className="text-xl font-bold font-num-naikai min-w-[80px] text-center hover:opacity-70 active:scale-95 transition-all rounded-lg" style={{ color: theme.colors.text }} aria-label="回到今天">
              {month + 1}月 <span className="text-base" style={{ color: theme.colors.secondaryText }}>{year}</span>
            </button>
            <button onClick={handleNextMonth} className="p-2 rounded-xl transition-colors hover:opacity-70 active:scale-95" style={{ color: theme.colors.secondaryText }} aria-label="下個月"><ChevronRight className="w-5 h-5" /></button>
            {!isCurrentMonth && (
              <button
                onClick={handleToday}
                className="ml-1 px-2.5 py-1 text-xs font-bold rounded-lg active:scale-95 transition-all flex items-center gap-1"
                style={{ backgroundColor: theme.colors.accent, color: theme.colors.onAccent }}
                aria-label="回到本月"
              >
                <Calendar className="w-3.5 h-3.5" />
                今天
              </button>
            )}
          </div>
          <button onClick={() => { triggerHaptic(); setView('chat'); }} className="p-2.5 rounded-xl shadow-sm border hover:brightness-95 transition-all active:scale-95" style={{ backgroundColor: theme.colors.modalBg, color: theme.colors.secondaryText, borderColor: theme.colors.border }} aria-label="聊天室"><MessageCircle className="w-5 h-5" /></button>
          <button onClick={openSettings} className="p-2.5 rounded-xl shadow-sm border hover:brightness-95 transition-all active:scale-95" style={{ backgroundColor: theme.colors.modalBg, color: theme.colors.secondaryText, borderColor: theme.colors.border }}><Settings className="w-5 h-5" /></button>
        </div>
      </header>

      <div className="flex-none grid grid-cols-7" style={{ backgroundColor: theme.colors.gridHeaderBg, borderBottom: `1px solid ${theme.colors.border}40` }}>
        {['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'].map((d, i) => (
          <div key={i} className="py-2 text-center text-[12px] font-bold font-num-naikai tracking-widest" style={{ color: (i === 5 || i === 6) ? theme.colors.weekendText : theme.colors.weekdayText }}>{d}</div>
        ))}
      </div>

      <div key={animationKey} className={`flex-1 grid grid-cols-7 grid-rows-6 w-full h-full ${slideDirection}`}>
        {days.map((cell, idx) => {
          const hasDate = cell.day !== null;
          const segments = hasDate ? getEventSegments(cell.fullDate) : [];
          const isToday = hasDate && cell.fullDate === formatDate(new Date());
          const holidayInfo = hasDate ? holidayData[year]?.[cell.fullDate] : null;
          const isHoliday = holidayInfo?.isHoliday === true;
          const dayOfWeek = idx % 7; // 0=Mon, 5=Sat, 6=Sun
          const isWeekend = dayOfWeek === 5 || dayOfWeek === 6;

          let cellBg = theme.colors.gridBg;
          if (!hasDate) cellBg = theme.colors.gridEmptyBg;
          else if (isHoliday || isWeekend) cellBg = theme.colors.gridWeekendBg;

          // 國定假日 + 週日用 weekendText 色 (週六照常)
          const dateTextColor = (isHoliday || dayOfWeek === 6) ? theme.colors.weekendText : theme.colors.text;

          // 農曆小字（設定裡開了才有）：初一顯示月名，其他日顯示初二…三十
          const lunarText = (showLunar && hasDate) ? lunarLabel(cell.fullDate) : '';
          const lunarIsMonthStart = lunarText.endsWith('月');
          // 今天的圓圈底下要放農曆時，圓圈縮小一點、往上靠 1px，字才不會壓在圓圈上（佔的高度一樣是 28px）
          const dayNumberSize = (isToday && lunarText && !isHoliday) ? 'h-6 w-6 mt-px mb-[3px]' : 'h-7 w-7';

          return (
            <div 
              key={idx} 
              onClick={() => hasDate && handleDayClick(cell.fullDate)} 
              onContextMenu={(e) => hasDate && handleDayContextMenu(e, cell.fullDate)}
              className="relative border-b border-r flex flex-col active:brightness-95 transition-colors cursor-pointer select-none" 
              style={{ backgroundColor: cellBg, borderColor: theme.colors.border + '20' }}
            >
              {hasDate && (
                <div className="flex flex-col items-center pt-1 mb-0.5 px-0 min-h-[38px] justify-start">
                   <span 
                     className={`text-lg sm:text-xl font-bold font-num-naikai ${dayNumberSize} flex items-center justify-center rounded-full transition-all ${isToday ? 'shadow-md' : ''}`}
                     style={{ backgroundColor: isToday ? theme.colors.accent : 'transparent', color: isToday ? theme.colors.onAccent : dateTextColor }}
                   >
                     {cell.day}
                   </span>
                   {(isHoliday) && (
                     <span className="text-[10px] text-[#9F1239] font-medium -mt-1 truncate max-w-full px-1 leading-tight flex items-center justify-center" style={{ color: theme.colors.weekendText }}>
                       {holidayInfo.name}
                       {/* 假日名稱優先；格子夠寬（平板、電腦）才把農曆接在後面 */}
                       {lunarText ? <span className="hidden sm:inline ml-1.5 font-normal" style={{ color: theme.colors.secondaryText }}>{lunarText}</span> : null}
                     </span>
                   )}
                   {(!isHoliday && lunarText) && (
                     <span
                       className={`text-[10px] h-[10px] -mt-1 max-w-full px-1 leading-none whitespace-nowrap flex items-center justify-center ${lunarIsMonthStart ? 'font-bold' : 'font-medium'}`}
                       style={{ color: lunarIsMonthStart ? theme.colors.text : theme.colors.secondaryText }}
                     >
                       {lunarText}
                     </span>
                   )}
                </div>
              )}
              <div className="flex-1 flex flex-col gap-[2px] w-full pb-1 px-0 min-w-0">
                {(() => {
                  const MAX_LANES = 4;
                  const slots = new Array(MAX_LANES).fill(null);
                  let maxOccupied = -1;
                  segments.forEach((s) => {
                    if (s.lane < MAX_LANES) {
                      slots[s.lane] = s;
                      if (s.lane > maxOccupied) maxOccupied = s.lane;
                    }
                  });
                  const overflowCount = segments.filter((s) => s.lane >= MAX_LANES).length;
                  const visibleSlots = slots.slice(0, maxOccupied + 1);

                  return (
                    <>
                      {visibleSlots.map((ev, slotIdx) => {
                        // 非 run 起始日：保留高度但不畫內容 (bar 由起始日 absolute 覆蓋過來)
                        if (!ev || !ev.isRunStart) {
                          return (
                            <div
                              key={ev ? `${ev.id}-cont` : `ph-${slotIdx}`}
                              className="h-[18px] sm:h-[20px]"
                              aria-hidden
                            />
                          );
                        }
                        const colorObj = TECHO_COLORS[ev.color] || TECHO_COLORS.latte;
                        const ml = 4;
                        const mr = ev.runEndsAtEventEnd ? 4 : 0;
                        return (
                          <div
                            key={ev.id}
                            className="h-[18px] sm:h-[20px] relative"
                          >
                            <div
                              onClick={(e) => { e.stopPropagation(); openEditModal(null, ev); }}
                              className="absolute inset-y-0 text-[10px] font-bold font-num-naikai sm:text-xs flex items-center justify-center px-1 transition-all hover:brightness-95 active:scale-95 z-10 overflow-hidden cursor-pointer"
                              style={{
                                backgroundColor: colorObj.hex,
                                color: colorObj.text,
                                left: `${ml}px`,
                                width: `calc(${ev.runLength * 100}% - ${ml + mr}px)`,
                                borderTopLeftRadius: '6px',
                                borderBottomLeftRadius: '6px',
                                borderTopRightRadius: ev.runEndsAtEventEnd ? '6px' : '0',
                                borderBottomRightRadius: ev.runEndsAtEventEnd ? '6px' : '0',
                              }}
                            >
                              <span className="block w-full truncate text-center font-medium leading-none">
                                {ev.isStart && !ev.isAllDay && ev.startTime && (
                                  <span className="hidden sm:inline text-[10px] font-bold font-num-naikai mr-1">{ev.startTime}</span>
                                )}
                                {ev.title}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                      {overflowCount > 0 && (
                        <div
                          className="text-[10px] font-num-naikai text-center leading-none mt-auto font-bold mx-1 py-0.5 rounded transition-colors"
                          style={{ color: theme.colors.weekdayText, backgroundColor: theme.colors.gridHeaderBg }}
                        >
                          +{overflowCount} 個
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            </div>
          )
        })}
      </div>

      {/* 「+」左邊的小膠囊：搜尋行程、跳到指定年月。
          標題列在手機上已經排滿了，所以放在這裡；月曆最後一列的週三～週日永遠是空格，不會擋到日期。 */}
      <div
        className="fixed z-40 flex items-center rounded-full border shadow-lg"
        style={{
          right: 'calc(max(16px, env(safe-area-inset-right)) + 66px)',
          bottom: 'calc(max(16px, env(safe-area-inset-bottom)) + 16px)',
          backgroundColor: theme.colors.modalBg,
          borderColor: theme.colors.border,
        }}
      >
        <button
          onClick={openSearch}
          className="h-10 w-11 pl-1 flex items-center justify-center rounded-l-full hover:brightness-95 active:scale-95 transition-all"
          style={{ color: theme.colors.secondaryText }}
          aria-label="搜尋行程"
          title="搜尋行程（/）"
        >
          <Search className="w-5 h-5" />
        </button>
        <span className="h-5 w-px" style={{ backgroundColor: theme.colors.border }} aria-hidden />
        <button
          onClick={openMonthPicker}
          className="h-10 w-11 pr-1 flex items-center justify-center rounded-r-full hover:brightness-95 active:scale-95 transition-all"
          style={{ color: theme.colors.secondaryText }}
          aria-label="跳到指定年月"
          title="跳到指定年月（G）"
        >
          <CalendarSearch className="w-5 h-5" />
        </button>
      </div>

      {/* 浮動 + 新增按鈕（右下角）— 點開「新增行程」直接給今天 */}
      <button
        onClick={() => openEditModal(formatDate(new Date()))}
        className="fixed z-40 rounded-full shadow-xl flex items-center justify-center active:scale-95 transition-all hover:brightness-110"
        style={{
          right: 'max(16px, env(safe-area-inset-right))',
          bottom: 'calc(max(16px, env(safe-area-inset-bottom)) + 8px)',
          width: 56,
          height: 56,
          backgroundColor: theme.colors.accent,
          color: theme.colors.onAccent,
        }}
        aria-label="新增行程"
      >
        <Plus className="w-7 h-7" />
      </button>
      </>)}

      {/* ===== 帳務頁（隱藏頁：長按 logo / 設定 → 帳務） ===== */}
      {view === 'finance' && (
        <div className="flex-1 flex flex-col overflow-hidden">
          <header className="flex-none flex items-center justify-between px-4 pb-3 pt-[calc(env(safe-area-inset-top)+12px)] z-10" style={{ backgroundColor: theme.colors.headerBg, borderBottom: `1px solid ${theme.colors.border}40` }}>
            <div className="flex items-center gap-2">
              <button onClick={() => { triggerHaptic(); setView('calendar'); }} className="p-2 rounded-xl hover:opacity-70 active:scale-95 transition-all" style={{ color: theme.colors.secondaryText }} aria-label="返回月曆">
                <ArrowLeft className="w-5 h-5" />
              </button>
              <h1 className="text-lg font-bold flex items-center gap-1.5" style={{ color: theme.colors.text }}>💳 帳務</h1>
            </div>
            {financeId && (
              <button onClick={handleUnlinkFinanceId} className="text-[10px] px-2 py-1 rounded-lg hover:opacity-70 active:scale-95 transition-all" style={{ color: theme.colors.secondaryText }}>
                解除連結
              </button>
            )}
          </header>

          {!financeId ? (
            /* --- 引導頁：貼上帳務 ID --- */
            <div className="flex-1 overflow-y-auto p-6 flex flex-col items-center">
              <div className="w-full max-w-sm rounded-2xl border p-6 mt-4" style={{ backgroundColor: theme.colors.modalBg, borderColor: theme.colors.border }}>
                <div className="flex flex-col items-center text-center mb-5">
                  <div className="w-14 h-14 rounded-2xl border flex items-center justify-center text-2xl mb-3" style={{ backgroundColor: theme.colors.modalHeaderBg, borderColor: theme.colors.border }}>🔗</div>
                  <h2 className="font-bold mb-1" style={{ color: theme.colors.text }}>連結你的帳務空間</h2>
                  <p className="text-[11px] leading-snug" style={{ color: theme.colors.secondaryText }}>帳務獨立於行事曆，只顯示在貼過 ID 的裝置上</p>
                </div>
                <div className="space-y-3 mb-5">
                  {[
                    ['1', '用 LINE 私聊對 Bot 傳「帳務綁定」'],
                    ['2', '複製 Bot 回覆的帳務 ID（fin- 開頭）'],
                    ['3', '貼到下方欄位'],
                  ].map(([n, t]) => (
                    <div key={n} className="flex items-center gap-3">
                      <span className="w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center shrink-0" style={{ backgroundColor: theme.colors.accent, color: theme.colors.onAccent }}>{n}</span>
                      <span className="text-xs" style={{ color: theme.colors.text }}>{t}</span>
                    </div>
                  ))}
                </div>
                <input
                  type="text"
                  value={financeIdInput}
                  onChange={(e) => setFinanceIdInput(e.target.value)}
                  placeholder="fin-________"
                  className="w-full text-sm border rounded-xl p-2.5 mb-3 outline-none font-num-naikai"
                  style={{ borderColor: theme.colors.inputBorder, backgroundColor: theme.colors.inputBg, color: theme.colors.text }}
                />
                <button onClick={handleLinkFinanceId} className="w-full py-2.5 text-sm font-bold rounded-xl shadow-sm active:scale-95 transition-transform" style={{ backgroundColor: theme.colors.accent, color: theme.colors.onAccent }}>
                  連結帳務空間
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* --- 分頁切換 --- */}
              <div className="flex-none mx-4 mt-3 flex gap-1 p-1 rounded-xl" style={{ backgroundColor: theme.colors.gridHeaderBg }}>
                {[['bills', '帳單'], ['expenses', '記帳']].map(([key, label]) => (
                  <button
                    key={key}
                    onClick={() => { triggerHaptic(); setFinTab(key); }}
                    className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-all ${finTab === key ? 'shadow' : 'opacity-60'}`}
                    style={{ backgroundColor: finTab === key ? theme.colors.modalBg : 'transparent', color: finTab === key ? theme.colors.text : theme.colors.secondaryText }}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {finTab === 'bills' && (
                <div className="flex-1 overflow-y-auto p-4 space-y-3">
                  {finBills.length === 0 && (
                    <div className="rounded-2xl border p-4 text-xs leading-relaxed" style={{ backgroundColor: theme.colors.modalBg, borderColor: theme.colors.border, color: theme.colors.secondaryText }}>
                      還沒有卡片或貸款。在 LINE 私聊對 Bot 傳：<br />
                      「信用卡 國泰卡 15號 額度100000」<br />
                      「貸款 房貸 10號 25000」
                    </div>
                  )}
                  {finBills.map((b) => {
                    if (b.type === 'card') {
                      const cycle = cardCycleOf(b.day, todayStr);
                      const spent = finRecentExpenses
                        .filter((e) => e.card === b.name && e.date >= cycle.startStr && e.date <= cycle.endStr)
                        .reduce((s, e) => s + (Number(e.amount) || 0), 0);
                      const dLeft = dateStrDiffDays(cycle.endStr, todayStr);
                      const pct = b.limit ? Math.min(100, Math.round((spent / b.limit) * 100)) : 0;
                      return (
                        <div key={b.id} className="rounded-2xl border p-4 shadow-sm" style={{ backgroundColor: theme.colors.modalBg, borderColor: theme.colors.border }}>
                          <div className="flex justify-between items-center gap-2 mb-1">
                            <span className="font-bold text-sm min-w-0 truncate" style={{ color: theme.colors.text }}>💳 {b.name}</span>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap shrink-0" style={{ backgroundColor: dLeft <= 3 ? '#F6E3DF' : theme.colors.gridHeaderBg, color: dLeft <= 3 ? '#B96A5E' : theme.colors.secondaryText }}>
                              {dLeft === 0 ? '今天結帳' : `${cycle.endStr.slice(5).replace('-', '/')} 結帳・還 ${dLeft} 天`}
                            </span>
                          </div>
                          <p className="text-[11px] mb-2" style={{ color: theme.colors.secondaryText }}>
                            每月 {b.day} 號結帳・本期 {cycle.startStr.slice(5).replace('-', '/')} ~ {cycle.endStr.slice(5).replace('-', '/')}
                          </p>
                          <div className="flex justify-between items-baseline mb-1.5">
                            <span className="text-[11px]" style={{ color: theme.colors.secondaryText }}>本期已刷（＝本次應繳）</span>
                            <span className="font-bold font-num-naikai text-lg" style={{ color: theme.colors.text }}>${fmtMoney(spent)}</span>
                          </div>
                          {b.limit ? (
                            <>
                              <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: theme.colors.gridHeaderBg }}>
                                <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: pct >= 80 ? '#D48888' : theme.colors.accent }} />
                              </div>
                              <div className="flex justify-between mt-1 text-[10px]" style={{ color: theme.colors.secondaryText }}>
                                <span>額度已用 {pct}%</span>
                                <span>剩 ${fmtMoney(Math.max(0, b.limit - spent))} / ${fmtMoney(b.limit)}</span>
                              </div>
                            </>
                          ) : null}
                        </div>
                      );
                    }
                    const next = nextMonthlyDateStr(b.day, todayStr);
                    const dLeft = dateStrDiffDays(next, todayStr);
                    return (
                      <div key={b.id} className="rounded-2xl border p-4 shadow-sm" style={{ backgroundColor: theme.colors.modalBg, borderColor: theme.colors.border }}>
                        <div className="flex justify-between items-center gap-2 mb-1">
                          <span className="font-bold text-sm min-w-0 truncate" style={{ color: theme.colors.text }}>🏦 {b.name}</span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap shrink-0" style={{ backgroundColor: dLeft <= 3 ? '#F6E3DF' : theme.colors.gridHeaderBg, color: dLeft <= 3 ? '#B96A5E' : theme.colors.secondaryText }}>
                            {dLeft === 0 ? '今天繳款' : `${next.slice(5).replace('-', '/')} 繳款・還 ${dLeft} 天`}
                          </span>
                        </div>
                        <div className="flex justify-between items-baseline">
                          <span className="text-[11px]" style={{ color: theme.colors.secondaryText }}>每月 {b.day} 號繳款</span>
                          {b.amount ? <span className="font-bold font-num-naikai text-lg" style={{ color: theme.colors.text }}>${fmtMoney(b.amount)}</span> : null}
                        </div>
                      </div>
                    );
                  })}
                  <div className="rounded-xl p-3 text-[10px] leading-relaxed" style={{ backgroundColor: theme.colors.gridHeaderBg + '80', color: theme.colors.secondaryText }}>
                    新增／刪除卡片與貸款請在 LINE 私聊對 Bot 傳：<br />
                    「信用卡 名稱 15號 額度100000」・「貸款 名稱 10號 25000」・「刪除帳單 名稱」
                  </div>
                </div>
              )}

              {finTab === 'expenses' && (() => {
                const total = finMonthExpenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
                const cardSum = finMonthExpenses.filter((e) => e.card).reduce((s, e) => s + (Number(e.amount) || 0), 0);
                const byCat = {};
                finMonthExpenses.forEach((e) => {
                  const c = EXPENSE_CATEGORIES[e.category] ? e.category : 'other';
                  byCat[c] = (byCat[c] || 0) + (Number(e.amount) || 0);
                });
                const catRows = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
                const maxCat = catRows.length > 0 ? catRows[0][1] : 1;
                const dayGroups = {};
                finMonthExpenses.forEach((e) => {
                  if (!dayGroups[e.date]) dayGroups[e.date] = [];
                  dayGroups[e.date].push(e);
                });
                const sortedDays = Object.keys(dayGroups).sort().reverse();
                return (
                  <div className="flex-1 overflow-y-auto p-4 pb-24 relative">
                    <div className="flex items-center justify-center gap-5 mb-3">
                      <button onClick={() => setFinMonth(monthKeyAdd(finMonth, -1))} className="p-1.5 rounded-lg hover:opacity-70 active:scale-95" style={{ color: theme.colors.secondaryText }} aria-label="上個月"><ChevronLeft className="w-4 h-4" /></button>
                      <span className="font-bold font-num-naikai text-sm" style={{ color: theme.colors.text }}>{finMonth.slice(0, 4)} 年 {parseInt(finMonth.slice(5), 10)} 月</span>
                      <button onClick={() => setFinMonth(monthKeyAdd(finMonth, 1))} className="p-1.5 rounded-lg hover:opacity-70 active:scale-95" style={{ color: theme.colors.secondaryText }} aria-label="下個月"><ChevronRight className="w-4 h-4" /></button>
                    </div>

                    <div className="rounded-2xl border p-4 text-center mb-3 shadow-sm" style={{ backgroundColor: theme.colors.modalBg, borderColor: theme.colors.border }}>
                      <p className="text-[11px]" style={{ color: theme.colors.secondaryText }}>本月支出</p>
                      <p className="text-3xl font-bold font-num-naikai my-0.5" style={{ color: theme.colors.text }}>${fmtMoney(total)}</p>
                      <p className="text-[11px]" style={{ color: theme.colors.secondaryText }}>現金 ${fmtMoney(total - cardSum)}・刷卡 ${fmtMoney(cardSum)}</p>
                    </div>

                    {catRows.length > 0 && (
                      <div className="rounded-2xl border p-4 mb-3 space-y-2 shadow-sm" style={{ backgroundColor: theme.colors.modalBg, borderColor: theme.colors.border }}>
                        {catRows.map(([c, v]) => {
                          const cat = EXPENSE_CATEGORIES[c] || EXPENSE_CATEGORIES.other;
                          return (
                            <div key={c} className="flex items-center gap-2">
                              <span className="text-[11px] w-14 shrink-0" style={{ color: theme.colors.text }}>{cat.emoji} {cat.name}</span>
                              <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: theme.colors.gridHeaderBg }}>
                                <div className="h-full rounded-full" style={{ width: `${Math.max(4, Math.round((v / maxCat) * 100))}%`, backgroundColor: cat.hex }} />
                              </div>
                              <span className="text-[11px] font-bold font-num-naikai min-w-[64px] text-right shrink-0 whitespace-nowrap" style={{ color: theme.colors.text }}>${fmtMoney(v)}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {sortedDays.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-10 opacity-50" style={{ color: theme.colors.secondaryText }}>
                        <Coffee className="w-10 h-10 mb-2" /><p className="text-sm">這個月還沒有記帳</p>
                        <p className="text-[11px] mt-1">在 LINE 私聊打「品項 金額」，或按右下 ＋ 補記</p>
                      </div>
                    ) : (
                      sortedDays.map((d) => {
                        const daySum = dayGroups[d].reduce((s, e) => s + (Number(e.amount) || 0), 0);
                        return (
                          <div key={d} className="mb-3">
                            <div className="flex justify-between items-baseline text-[11px] font-bold rounded-lg px-2.5 py-1 mb-1.5" style={{ backgroundColor: theme.colors.accent, color: theme.colors.onAccent }}>
                              <span className="font-num-naikai">{d.slice(5).replace('-', '/')}（{new Date(d + 'T00:00:00').toLocaleDateString('zh-TW', { weekday: 'short' }).replace('週', '')}）</span>
                              <span className="font-num-naikai">${fmtMoney(daySum)}</span>
                            </div>
                            {dayGroups[d].map((e) => {
                              const cat = EXPENSE_CATEGORIES[e.category] || EXPENSE_CATEGORIES.other;
                              return (
                                <div key={e.id} onClick={() => setEditingExpense({ ...e })} className="flex items-center gap-2.5 px-2 py-2 rounded-xl cursor-pointer active:scale-[0.98] transition-transform" style={{ backgroundColor: theme.colors.modalBg, marginBottom: 4, border: `1px solid ${theme.colors.border}60` }}>
                                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: cat.hex }} />
                                  <span className="flex-1 text-sm truncate" style={{ color: theme.colors.text }}>{e.item}</span>
                                  {e.card && <span className="text-[9px] px-1.5 py-0.5 rounded shrink-0 max-w-[6rem] truncate" style={{ backgroundColor: theme.colors.gridHeaderBg, color: theme.colors.secondaryText }}>💳{e.card}</span>}
                                  <span className="text-sm font-bold font-num-naikai shrink-0" style={{ color: theme.colors.text }}>${fmtMoney(e.amount)}</span>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })
                    )}
                  </div>
                );
              })()}

              {finTab === 'expenses' && (
                <button
                  onClick={() => setEditingExpense({ isNew: true, date: todayStr, item: '', amount: '', category: 'other', card: '' })}
                  className="fixed z-40 rounded-full shadow-xl flex items-center justify-center active:scale-95 transition-all hover:brightness-110"
                  style={{
                    right: 'max(16px, env(safe-area-inset-right))',
                    bottom: 'calc(max(16px, env(safe-area-inset-bottom)) + 8px)',
                    width: 52, height: 52,
                    backgroundColor: theme.colors.accent, color: theme.colors.onAccent,
                  }}
                  aria-label="補記一筆"
                >
                  <Plus className="w-6 h-6" />
                </button>
              )}
            </>
          )}
        </div>
      )}

      {/* ===== 聊天室（兩人即時，Firestore 同步） ===== */}
      {view === 'chat' && (
        <div className="flex-1 flex flex-col overflow-hidden">
          <header className="flex-none z-10" style={{ backgroundColor: chatC.surface, borderBottom: `1px solid ${chatC.border}` }}>
            <div className="mx-auto w-full max-w-3xl flex items-center justify-between px-3 pb-2.5 pt-[calc(env(safe-area-inset-top)+10px)]">
              <div className="flex items-center gap-2">
                <button onClick={() => { triggerHaptic(); setChatReplyTo(null); setView('calendar'); }} className="p-2 rounded-full hover:opacity-60 active:scale-95 transition-all" style={{ color: chatC.secondary }} aria-label="返回月曆">
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <div className="w-7 h-7 rounded-full flex items-center justify-center text-sm" style={{ background: 'linear-gradient(135deg, #4285F4, #9B72CB, #D96570)' }}>💬</div>
                <h1 className="text-base font-bold" style={{ color: chatC.text }}>聊天室</h1>
              </div>
              {chatRole && (
                <button onClick={() => setChatRole('')} className="text-[11px] px-3 py-1.5 rounded-full hover:opacity-60 active:scale-95 transition-all" style={{ color: chatC.secondary, border: `1px solid ${chatC.border}` }}>
                  我是 {chatRole === 'me' ? roleSettings.role1 : roleSettings.role2}・切換
                </button>
              )}
            </div>
          </header>

          {!chatRole ? (
            /* 首次進入：選身分（決定訊息顯示在左邊還右邊）— Gemini 風格 */
            <div className="flex-1 flex items-center justify-center p-6" style={{ backgroundColor: chatC.bg }}>
              <div className="w-full max-w-sm rounded-3xl p-8 text-center shadow-sm" style={{ backgroundColor: chatC.surface, border: `1px solid ${chatC.border}` }}>
                <div className="w-14 h-14 rounded-full mx-auto mb-4 flex items-center justify-center text-2xl" style={{ background: 'linear-gradient(135deg, #4285F4, #9B72CB, #D96570)' }}>💬</div>
                <h2 className="font-bold mb-1 text-lg" style={{ color: chatC.text }}>你是誰？</h2>
                <p className="text-[11px] mb-6" style={{ color: chatC.secondary }}>只問這一次，存在這台裝置上（右上角隨時可切換）</p>
                <div className="flex gap-3">
                  {[['me', roleSettings.role1], ['partner', roleSettings.role2]].map(([r, name]) => (
                    <button key={r} onClick={() => { triggerHaptic(); pickChatRole(r); }} className="flex-1 py-3 text-sm font-bold text-white rounded-full shadow-sm active:scale-95 transition-transform hover:brightness-105" style={{ background: 'linear-gradient(135deg, #4285F4, #9B72CB)' }}>
                      {name}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* Gemini 風格：冷色底、置中欄（桌機寬度 max-w-3xl）、對方帶漸層頭像 */}
              <div ref={chatListRef} className="flex-1 overflow-y-auto" style={{ backgroundColor: chatC.bg }}>
                <div className="mx-auto w-full max-w-3xl px-4 py-4">
                  {chatMsgs.length === 0 && (
                    <div className="flex flex-col items-center justify-center py-20" style={{ color: chatC.secondary }}>
                      <div className="w-12 h-12 rounded-full mb-3 flex items-center justify-center" style={{ background: 'linear-gradient(135deg, #4285F4, #9B72CB, #D96570)' }}>
                        <MessageCircle className="w-6 h-6 text-white" />
                      </div>
                      <p className="text-sm font-medium">還沒有訊息，說點什麼吧！</p>
                      <p className="text-[10px] mt-1 opacity-70">訊息即時同步，兩人都看得到</p>
                    </div>
                  )}
                  {(() => {
                    let prevDay = '';
                    return chatMsgs.map((m) => {
                      const mine = m.by === chatRole;
                      const partnerName = m.by === 'me' ? roleSettings.role1 : roleSettings.role2;
                      const d = m.at?.seconds ? new Date(m.at.seconds * 1000) : null;
                      const dayStr = d ? formatDate(d) : '';
                      const showDay = dayStr && dayStr !== prevDay;
                      if (dayStr) prevDay = dayStr;
                      const timeStr = d
                        ? `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
                        : '…';
                      return (
                        <React.Fragment key={m.id}>
                          {showDay && (
                            <div className="flex justify-center my-4">
                              <span className="text-[10px] px-3 py-1 rounded-full font-num-naikai" style={{ backgroundColor: chatC.datePill, color: chatC.secondary }}>
                                {dayStr.slice(5).replace('-', '/')}
                              </span>
                            </div>
                          )}
                          <div className={`group flex items-end gap-2 mb-2 ${mine ? 'flex-row-reverse' : ''}`}>
                            {!mine && (
                              <div className="w-7 h-7 rounded-full shrink-0 flex items-center justify-center text-white text-[11px] font-bold" style={{ background: 'linear-gradient(135deg, #4285F4, #9B72CB, #D96570)' }}>
                                {(partnerName || '?').slice(0, 1)}
                              </div>
                            )}
                            <div
                              ref={(el) => { if (el) chatMsgEls.current[m.id] = el; else delete chatMsgEls.current[m.id]; }}
                              onClick={() => { if (chatPressFired.current) { chatPressFired.current = false; return; } if (mine) deleteChatMsg(m); }}
                              onTouchStart={() => bubblePressStart(m, true)}
                              onTouchEnd={() => bubblePressEnd(true)}
                              onTouchMove={() => bubblePressEnd(true)}
                              onMouseDown={() => bubblePressStart(m, false)}
                              onMouseUp={() => bubblePressEnd(false)}
                              onMouseLeave={() => bubblePressEnd(false)}
                              onContextMenu={(e) => e.preventDefault()}
                              className={`max-w-[75%] px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words ${mine ? 'rounded-3xl rounded-br-lg cursor-pointer' : 'rounded-3xl rounded-bl-lg shadow-sm'}${chatFlashId === m.id ? ' chat-flash' : ''}`}
                              style={mine
                                ? { backgroundColor: chatC.ownBubble, color: chatC.ownText }
                                : { backgroundColor: chatC.surface, color: chatC.text, border: `1px solid ${chatC.border}` }}
                            >
                              {m.replyTo && (
                                <button
                                  onClick={(e) => { e.stopPropagation(); if (chatPressFired.current) { chatPressFired.current = false; return; } jumpToChatMsg(m.replyTo.id); }}
                                  className="block w-full text-left mb-1.5 px-2.5 py-1.5 rounded-lg text-[11px] leading-snug active:opacity-70"
                                  style={{ backgroundColor: mine ? chatC.quoteOwnBg : chatC.quoteOtherBg, borderLeft: `3px solid ${chatC.quoteBar}` }}
                                >
                                  <span className="block font-bold opacity-80">{m.replyTo.by === 'me' ? roleSettings.role1 : roleSettings.role2}</span>
                                  <span className="block opacity-70 line-clamp-2 break-words">{m.replyTo.text}</span>
                                </button>
                              )}
                              {m.text}
                            </div>
                            {/* 桌機 hover 才出現的回覆鈕；手機直接長按氣泡 */}
                            <button
                              onClick={() => startReplyTo(m)}
                              className="hidden sm:group-hover:flex w-7 h-7 rounded-full items-center justify-center shrink-0 self-center active:scale-90 transition-all hover:opacity-80"
                              style={{ backgroundColor: chatC.datePill, color: chatC.secondary }}
                              aria-label="回覆這則訊息"
                            >
                              <Reply className="w-3.5 h-3.5" />
                            </button>
                            <span className="text-[9px] shrink-0 font-num-naikai pb-1" style={{ color: '#9AA0A6' }}>{timeStr}</span>
                          </div>
                        </React.Fragment>
                      );
                    });
                  })()}
                </div>
              </div>
              {/* Gemini 風格輸入列：置中膠囊、送出鈕在膠囊內 */}
              <div className="flex-none" style={{ backgroundColor: chatC.bg, paddingBottom: 'calc(max(12px, env(safe-area-inset-bottom)) + 2px)' }}>
                {chatReplyTo && (
                  <div className="mx-auto w-full max-w-3xl px-4 pt-2">
                    <div className="flex items-center gap-2 rounded-xl px-3 py-2" style={{ backgroundColor: chatC.surface, border: `1px solid ${chatC.border}`, borderLeft: `3px solid ${chatC.quoteBar}` }}>
                      <Reply className="w-4 h-4 shrink-0" style={{ color: chatC.secondary }} />
                      <div className="flex-1 min-w-0">
                        <p className="text-[11px] font-bold" style={{ color: chatC.text }}>回覆 {chatReplyTo.by === 'me' ? roleSettings.role1 : roleSettings.role2}</p>
                        <p className="text-[11px] truncate" style={{ color: chatC.secondary }}>{chatReplyTo.text}</p>
                      </div>
                      <button onClick={() => setChatReplyTo(null)} className="p-1 rounded-full hover:opacity-60 active:scale-90 shrink-0" style={{ color: chatC.secondary }} aria-label="取消回覆">
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}
                <div className="mx-auto w-full max-w-3xl px-4 pt-1">
                  <div className="flex items-center gap-1 rounded-full pl-5 pr-1.5 py-1.5 shadow-sm" style={{ backgroundColor: chatC.surface, border: `1px solid ${chatC.inputBorder}` }}>
                    <input
                      ref={chatInputRef}
                      type="text"
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) sendChatMsg(); }}
                      placeholder="輸入訊息…"
                      className="flex-1 min-w-0 text-sm outline-none bg-transparent py-1.5"
                      style={{ color: chatC.text }}
                    />
                    <button
                      onClick={sendChatMsg}
                      disabled={chatSending || !chatInput.trim()}
                      className="w-9 h-9 rounded-full flex items-center justify-center text-white active:scale-95 transition-all disabled:opacity-30 shrink-0 hover:brightness-105"
                      style={{ background: 'linear-gradient(135deg, #4285F4, #9B72CB)' }}
                      aria-label="傳送"
                    >
                      {chatSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ===== 記帳編輯 / 補記 Modal ===== */}
      {editingExpense && (
        <div className="fixed inset-0 z-50 flex items-center justify-center backdrop-blur-[2px] p-4" style={{ backgroundColor: theme.colors.text + '30' }}>
          <div className="w-full max-w-sm rounded-2xl shadow-2xl overflow-hidden border flex flex-col max-h-[85vh] modal-enter" style={{ backgroundColor: theme.colors.modalBg, borderColor: theme.colors.border }}>
            <div className="px-5 py-4 border-b flex justify-between items-center shrink-0" style={{ backgroundColor: theme.colors.modalHeaderBg, borderColor: theme.colors.border }}>
              <h3 className="font-bold text-sm" style={{ color: theme.colors.text }}>{editingExpense.isNew ? '🧾 補記一筆' : '🧾 編輯記帳'}</h3>
              <button onClick={() => setEditingExpense(null)} className="p-1 rounded-full hover:opacity-70 active:scale-95" style={{ color: theme.colors.secondaryText }}><X className="w-5 h-5" /></button>
            </div>
            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              {/* 手機直向排列，避免 date input 固有寬度撐爆兩欄格線造成重疊 */}
              <div className="space-y-4">
                <div className="min-w-0">
                  <label className="text-[10px] font-bold uppercase block mb-1" style={{ color: theme.colors.secondaryText }}>日期</label>
                  <input type="date" value={editingExpense.date} max={todayStr} onChange={(e) => setEditingExpense((p) => ({ ...p, date: e.target.value }))} className="w-full box-border border rounded-lg px-2 py-1.5 text-sm font-num-naikai" style={{ backgroundColor: theme.colors.inputBg, borderColor: theme.colors.inputBorder, color: theme.colors.text }} />
                </div>
                <div className="min-w-0">
                  <label className="text-[10px] font-bold uppercase block mb-1" style={{ color: theme.colors.secondaryText }}>金額</label>
                  <input type="number" inputMode="numeric" min="1" value={editingExpense.amount} onChange={(e) => setEditingExpense((p) => ({ ...p, amount: e.target.value }))} placeholder="0" className="w-full box-border border rounded-lg px-2 py-1.5 text-sm font-bold font-num-naikai" style={{ backgroundColor: theme.colors.inputBg, borderColor: theme.colors.inputBorder, color: theme.colors.text }} />
                </div>
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase block mb-1" style={{ color: theme.colors.secondaryText }}>品項</label>
                <input type="text" value={editingExpense.item} onChange={(e) => setEditingExpense((p) => ({ ...p, item: e.target.value }))} placeholder="例：早餐（可留空，記為「消費」）" className="w-full border rounded-lg px-2 py-1.5 text-sm" style={{ backgroundColor: theme.colors.inputBg, borderColor: theme.colors.inputBorder, color: theme.colors.text }} />
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase block mb-1.5" style={{ color: theme.colors.secondaryText }}>分類</label>
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(EXPENSE_CATEGORIES).map(([key, cat]) => (
                    <button key={key} onClick={() => setEditingExpense((p) => ({ ...p, category: key }))} className="text-[11px] px-2.5 py-1 rounded-full border font-bold active:scale-95 transition-transform" style={{ backgroundColor: editingExpense.category === key ? cat.hex : theme.colors.inputBg, color: editingExpense.category === key ? '#FFF' : theme.colors.secondaryText, borderColor: editingExpense.category === key ? cat.hex : theme.colors.border }}>
                      {cat.emoji} {cat.name}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase block mb-1.5" style={{ color: theme.colors.secondaryText }}>支付方式</label>
                <div className="flex flex-wrap gap-1.5">
                  <button onClick={() => setEditingExpense((p) => ({ ...p, card: '' }))} className="text-[11px] px-2.5 py-1 rounded-full border font-bold active:scale-95 transition-transform" style={{ backgroundColor: !editingExpense.card ? theme.colors.secondaryText : theme.colors.inputBg, color: !editingExpense.card ? '#FFF' : theme.colors.secondaryText, borderColor: !editingExpense.card ? theme.colors.secondaryText : theme.colors.border }}>
                    現金
                  </button>
                  {finBills.filter((b) => b.type === 'card').map((b) => (
                    <button key={b.id} onClick={() => setEditingExpense((p) => ({ ...p, card: b.name }))} className="text-[11px] px-2.5 py-1 rounded-full border font-bold active:scale-95 transition-transform" style={{ backgroundColor: editingExpense.card === b.name ? '#6D4C41' : theme.colors.inputBg, color: editingExpense.card === b.name ? '#FFF' : theme.colors.secondaryText, borderColor: editingExpense.card === b.name ? '#6D4C41' : theme.colors.border }}>
                      💳 {b.name}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="px-5 py-4 border-t flex gap-2 shrink-0" style={{ backgroundColor: theme.colors.modalHeaderBg, borderColor: theme.colors.border }}>
              {!editingExpense.isNew && (
                <button onClick={deleteExpense} className="flex-1 py-2.5 text-xs font-bold rounded-xl border active:scale-95 transition-transform flex items-center justify-center gap-1" style={{ borderColor: theme.colors.danger, color: theme.colors.danger }}>
                  <Trash2 className="w-3.5 h-3.5" /> 刪除
                </button>
              )}
              <button onClick={saveExpense} disabled={finSaving} className="flex-[1.6] py-2.5 text-xs font-bold rounded-xl shadow-md active:scale-95 transition-transform disabled:opacity-50 flex items-center justify-center gap-1" style={{ backgroundColor: theme.colors.accent, color: theme.colors.onAccent }}>
                {finSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} 儲存
              </button>
            </div>
          </div>
        </div>
      )}

      {/* iOS Safari Install Guide */}
      {showIOSInstallGuide && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center backdrop-blur-[2px] p-4"
          style={{ backgroundColor: theme.colors.text + '40' }}
          onClick={() => setShowIOSInstallGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl shadow-2xl overflow-hidden border modal-enter"
            style={{ backgroundColor: theme.colors.modalBg, borderColor: theme.colors.border }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b flex justify-between items-center" style={{ backgroundColor: theme.colors.modalHeaderBg, borderColor: theme.colors.border }}>
              <h3 className="font-bold flex items-center gap-2" style={{ color: theme.colors.text }}>
                <Download className="w-5 h-5"/> 加入 iPhone 桌面
              </h3>
              <button onClick={() => setShowIOSInstallGuide(false)} className="p-1 rounded-full hover:opacity-70 active:scale-95" style={{ color: theme.colors.secondaryText }}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs leading-relaxed" style={{ color: theme.colors.secondaryText }}>
                iOS Safari 不能直接安裝，需要 3 步驟手動加：
              </p>
              <div className="space-y-3">
                <div className="flex gap-3 items-start">
                  <div className="rounded-full w-7 h-7 flex items-center justify-center font-bold text-sm shrink-0" style={{ backgroundColor: theme.colors.accent, color: theme.colors.onAccent }}>1</div>
                  <div className="flex-1">
                    <p className="text-sm font-bold" style={{ color: theme.colors.text }}>點分享按鈕</p>
                    <p className="text-xs mt-1 flex items-center gap-1" style={{ color: theme.colors.secondaryText }}>
                      畫面下方中央
                      <span className="inline-flex items-center justify-center w-5 h-5 rounded border" style={{ borderColor: theme.colors.border }}>
                        <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ color: theme.colors.accent }}>
                          <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/>
                          <polyline points="16 6 12 2 8 6"/>
                          <line x1="12" y1="2" x2="12" y2="15"/>
                        </svg>
                      </span>
                      圖示
                    </p>
                  </div>
                </div>
                <div className="flex gap-3 items-start">
                  <div className="rounded-full w-7 h-7 flex items-center justify-center font-bold text-sm shrink-0" style={{ backgroundColor: theme.colors.accent, color: theme.colors.onAccent }}>2</div>
                  <div className="flex-1">
                    <p className="text-sm font-bold" style={{ color: theme.colors.text }}>選「加入主畫面」</p>
                    <p className="text-xs mt-1" style={{ color: theme.colors.secondaryText }}>往下捲一點找到 ➕「加入主畫面」</p>
                  </div>
                </div>
                <div className="flex gap-3 items-start">
                  <div className="rounded-full w-7 h-7 flex items-center justify-center font-bold text-sm shrink-0" style={{ backgroundColor: theme.colors.accent, color: theme.colors.onAccent }}>3</div>
                  <div className="flex-1">
                    <p className="text-sm font-bold" style={{ color: theme.colors.text }}>點右上「加入」</p>
                    <p className="text-xs mt-1" style={{ color: theme.colors.secondaryText }}>主畫面就會出現 BiBi 圖示，跟原生 App 一樣用</p>
                  </div>
                </div>
              </div>
              <div className="text-[10px] p-2 rounded-lg" style={{ color: theme.colors.secondaryText, backgroundColor: theme.colors.gridHeaderBg }}>
                💡 注意：必須用 <b>Safari</b> 開啟才能加。Chrome / LINE 內建瀏覽器都不行。
              </div>
              <button onClick={() => setShowIOSInstallGuide(false)} className="w-full py-2.5 text-xs font-bold rounded-lg shadow-sm active:scale-95 transition-transform" style={{ backgroundColor: theme.colors.accent, color: theme.colors.onAccent }}>
                知道了
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Settings Modal - Floating Centered */}
      {isSettingsModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center backdrop-blur-[2px] p-4" style={{ backgroundColor: theme.colors.text + '30' }}>
           <div className="w-full max-w-sm rounded-2xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200 border flex flex-col max-h-[80vh] modal-enter" style={{ backgroundColor: theme.colors.modalBg, borderColor: theme.colors.border }}>
              <div className="px-5 py-4 border-b flex justify-between items-center shrink-0 flex-none" style={{ backgroundColor: theme.colors.modalHeaderBg, borderColor: theme.colors.border }}>
                 <h3 className="font-bold flex items-center gap-2" style={{ color: theme.colors.text }}><Settings className="w-5 h-5"/> 設定 & 同步</h3>
                 <button onClick={() => setIsSettingsModalOpen(false)} className="p-1 rounded-full hover:opacity-70 active:scale-95" style={{ color: theme.colors.secondaryText }}><X className="w-5 h-5" /></button>
              </div>
              
              <div className="p-6 space-y-5 overflow-y-auto flex-1">
                {/* Theme Switcher */}
                <div className="space-y-2">
                  <label className="text-xs font-bold uppercase flex items-center gap-1" style={{ color: theme.colors.secondaryText }}><Palette className="w-3 h-3"/> 主題風格</label>
                  <div className="grid grid-cols-3 gap-2">
                    {Object.values(THEMES).map(t => (
                      <ThemePreviewCard
                        key={t.id}
                        t={t}
                        selected={currentThemeId === t.id}
                        ringColor={theme.colors.accent}
                        ringOffsetColor={theme.colors.modalBg}
                        onSelect={() => changeTheme(t.id)}
                      />
                    ))}
                  </div>
                </div>

                {/* 月曆顯示：農曆開關（只存在這台裝置，預設關） */}
                <div className="space-y-2">
                  <label className="text-xs font-bold uppercase flex items-center gap-1" style={{ color: theme.colors.secondaryText }}><Moon className="w-3 h-3"/> 月曆顯示</label>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={showLunar}
                    onClick={toggleLunar}
                    className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border text-left transition-all active:scale-[0.98]"
                    style={{ backgroundColor: theme.colors.inputBg, borderColor: theme.colors.border }}
                  >
                    <span className="min-w-0">
                      <span className="block text-sm font-bold" style={{ color: theme.colors.text }}>顯示農曆</span>
                      <span className="block text-[11px] leading-snug" style={{ color: theme.colors.secondaryText }}>日期下面用小字顯示初一、十五…</span>
                    </span>
                    <span className="relative shrink-0 h-6 w-10 rounded-full transition-colors" style={{ backgroundColor: showLunar ? theme.colors.accent : theme.colors.inputBorder }}>
                      <span
                        className="absolute top-0.5 left-0.5 h-5 w-5 rounded-full shadow transition-transform"
                        style={{
                          backgroundColor: showLunar ? theme.colors.onAccent : (theme.dark ? theme.colors.secondaryText : '#FFFFFF'),
                          transform: showLunar ? 'translateX(16px)' : 'none'
                        }}
                      />
                    </span>
                  </button>
                </div>

                <hr style={{ borderColor: theme.colors.border }} />

                {/* Install PWA Button */}
                {!isStandalone && (deferredPrompt || isIOSSafari) && (
                  <div className="space-y-2">
                    <label className="text-xs font-bold uppercase flex items-center gap-1" style={{ color: theme.colors.secondaryText }}><Download className="w-3 h-3"/> 安裝應用程式</label>
                    <button
                      onClick={() => {
                        if (deferredPrompt) handleInstallApp();
                        else if (isIOSSafari) setShowIOSInstallGuide(true);
                      }}
                      className="w-full py-2.5 text-xs font-bold rounded-lg shadow-sm transition-transform active:scale-95 hover:opacity-90 flex items-center justify-center gap-2"
                      style={{ backgroundColor: theme.colors.accent, color: theme.colors.onAccent }}
                    >
                      <Download className="w-4 h-4" /> 加入桌面
                    </button>
                    <hr style={{ borderColor: theme.colors.border }} />
                  </div>
                )}
                {isStandalone && (
                  <div className="space-y-2">
                    <div className="w-full py-2 text-xs font-bold rounded-lg flex items-center justify-center gap-2" style={{ color: theme.colors.secondaryText, backgroundColor: theme.colors.gridHeaderBg }}>
                      <Check className="w-4 h-4" /> 已加入桌面
                    </div>
                    <hr style={{ borderColor: theme.colors.border }} />
                  </div>
                )}

                {/* ID Sync Section */}
                <div className="space-y-2">
                  <label className="text-xs font-bold uppercase" style={{ color: theme.colors.secondaryText }}>裝置識別碼 (ID)</label>
                  <div className="flex gap-2 items-center border p-2 rounded-lg" style={{ backgroundColor: theme.colors.gridHeaderBg, borderColor: theme.colors.border }}>
                    <code className="text-[10px] break-all flex-1" style={{ color: theme.colors.text }}>{user?.uid || 'Loading...'}</code>
                    <button onClick={handleCopyId} className="p-1 rounded hover:opacity-60 active:scale-90 transition-transform" style={{ color: theme.colors.accent }}><Copy className="w-4 h-4" /></button>
                  </div>
                  <div className="pt-2">
                    <input 
                      type="text" 
                      value={customUserId} 
                      onChange={(e) => setCustomUserId(e.target.value)}
                      placeholder="手動輸入 ID 以同步資料..."
                      className="w-full text-sm border rounded-lg p-2 focus:ring-1 outline-none"
                      style={{ borderColor: theme.colors.border, backgroundColor: theme.colors.inputBg, color: theme.colors.text }}
                    />
                  </div>
                  <div className="flex gap-2 pt-1">
                    <button onClick={handleResetUid} className="flex-1 py-2 text-xs font-bold rounded-lg active:scale-95 transition-transform" style={{ backgroundColor: theme.colors.gridHeaderBg, color: theme.colors.secondaryText }}>重置</button>
                    <button onClick={handleSaveCustomUid} className="flex-1 py-2 text-xs font-bold rounded-lg shadow-sm active:scale-95 transition-transform" style={{ backgroundColor: theme.colors.accent, color: theme.colors.onAccent }}>切換帳號</button>
                  </div>
                </div>

                <hr style={{ borderColor: theme.colors.border }} />

                {/* LINE 通知綁定 Section */}
                <div className="space-y-2">
                  <label className="text-xs font-bold uppercase flex items-center gap-1" style={{ color: theme.colors.secondaryText }}>
                    💬 LINE 通知
                  </label>
                  <p className="text-[11px] leading-snug" style={{ color: theme.colors.secondaryText }}>
                    1. 加 BiBi Schedule Bot 為好友<br/>
                    2. 點下方按鈕複製綁定指令<br/>
                    3. 在 LINE 對 Bot 貼上並送出
                  </p>
                  <button
                    onClick={() => {
                      const targetUid = customUserId || user?.uid || '';
                      if (!targetUid) { addToast('尚未登入，請重新整理頁面', 'error'); return; }
                      const cmd = `綁定 ${targetUid}`;
                      if (navigator.clipboard && navigator.clipboard.writeText) {
                        navigator.clipboard.writeText(cmd).then(
                          () => addToast('已複製，貼到 LINE Bot 對話即可 ✨'),
                          () => addToast('複製失敗，請手動複製 ID', 'error')
                        );
                      } else {
                        try {
                          const ta = document.createElement('textarea');
                          ta.value = cmd;
                          document.body.appendChild(ta);
                          ta.select();
                          document.execCommand('copy');
                          document.body.removeChild(ta);
                          addToast('已複製，貼到 LINE Bot 對話即可 ✨');
                        } catch (e) {
                          addToast('複製失敗，請手動複製 ID', 'error');
                        }
                      }
                    }}
                    className="w-full py-2 text-xs font-bold rounded-lg active:scale-95 transition-transform shadow-sm"
                    style={{ backgroundColor: theme.colors.accent, color: theme.colors.onAccent }}
                  >
                    複製「綁定」指令
                  </button>
                  <p className="text-[10px] leading-snug opacity-70" style={{ color: theme.colors.secondaryText }}>
                    取消通知請在 LINE 對 Bot 傳：解除綁定
                  </p>
                </div>

                <hr style={{ borderColor: theme.colors.border }} />

                {/* 訂閱到我的日曆 (iCal) */}
                <div className="space-y-2">
                  <label className="text-xs font-bold uppercase flex items-center gap-1" style={{ color: theme.colors.secondaryText }}>
                    <Calendar className="w-3 h-3"/> 訂閱到我的日曆
                  </label>
                  <p className="text-[11px] leading-snug" style={{ color: theme.colors.secondaryText }}>
                    把行程同步到 Google / iPhone 日曆，包含過去 90 天與未來 2 年，之後新增的行程也會自動更新。
                  </p>
                  {!icalHttpsUrl ? (
                    <button
                      onClick={handleGetIcalLink}
                      disabled={icalBusy}
                      className="w-full py-2 text-xs font-bold rounded-lg active:scale-95 transition-transform shadow-sm flex items-center justify-center gap-2 disabled:opacity-60"
                      style={{ backgroundColor: theme.colors.accent, color: theme.colors.onAccent }}
                    >
                      {icalBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} 取得訂閱連結
                    </button>
                  ) : (
                    <>
                      <a
                        href={icalGoogleUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full py-2 text-xs font-bold rounded-lg active:scale-95 transition-transform shadow-sm flex items-center justify-center"
                        style={{ backgroundColor: theme.colors.accent, color: theme.colors.onAccent }}
                      >
                        加到 Google 日曆
                      </a>
                      <a
                        href={icalWebcalUrl}
                        className="w-full py-2 text-xs font-bold rounded-lg active:scale-95 transition-transform shadow-sm flex items-center justify-center"
                        style={{ backgroundColor: theme.colors.accent, color: theme.colors.onAccent }}
                      >
                        加到 iPhone / Mac 日曆
                      </a>
                      <button
                        onClick={handleCopyIcalUrl}
                        className="w-full py-2 text-xs font-bold rounded-lg active:scale-95 transition-transform flex items-center justify-center gap-1.5"
                        style={{ backgroundColor: theme.colors.gridHeaderBg, color: theme.colors.secondaryText }}
                      >
                        <Copy className="w-3.5 h-3.5" /> 複製網址（其他日曆 App）
                      </button>
                    </>
                  )}
                  <p className="text-[10px] leading-snug opacity-70" style={{ color: theme.colors.secondaryText }}>
                    Google 日曆每隔數小時才更新一次。網址內含私人 token，請勿外流；外流時在 LINE 對 Bot 傳：重設匯出連結
                  </p>
                </div>

                <hr style={{ borderColor: theme.colors.border }} />

                {/* 帳務入口（低調）：也可以直接長按月曆 logo 進入 */}
                <button
                  onClick={openFinanceFromSettings}
                  className="w-full py-2 text-xs font-bold rounded-lg active:scale-95 transition-transform flex items-center justify-center gap-1.5"
                  style={{ backgroundColor: theme.colors.gridHeaderBg, color: theme.colors.secondaryText }}
                >
                  <Wallet className="w-3.5 h-3.5" /> 帳務
                </button>

                <hr style={{ borderColor: theme.colors.border }} />

                {/* Role Names Section */}
                <div className="space-y-3">
                  <label className="text-xs font-bold uppercase flex items-center gap-1" style={{ color: theme.colors.secondaryText }}><Users className="w-3 h-3"/> 角色名稱設定</label>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                       <span className="text-[10px] font-bold" style={{ color: theme.colors.text }}>角色 A (我)</span>
                       <input type="text" value={tempRole1} onChange={(e) => setTempRole1(e.target.value)} className="w-full text-sm border rounded-lg p-2 outline-none text-center" style={{ borderColor: theme.colors.border, backgroundColor: theme.colors.inputBg, color: theme.colors.text }} />
                    </div>
                    <div className="space-y-1">
                       <span className="text-[10px] font-bold" style={{ color: theme.colors.text }}>角色 B (夥伴)</span>
                       <input type="text" value={tempRole2} onChange={(e) => setTempRole2(e.target.value)} className="w-full text-sm border rounded-lg p-2 outline-none text-center" style={{ borderColor: theme.colors.border, backgroundColor: theme.colors.inputBg, color: theme.colors.text }} />
                    </div>
                  </div>
                  <button onClick={handleSaveRoles} className="w-full py-2.5 text-xs font-bold text-white rounded-lg shadow-sm transition-transform active:scale-95 hover:opacity-90" style={{ backgroundColor: theme.colors.secondaryText }}>儲存名稱設定</button>
                </div>
              </div>
           </div>
        </div>
      )}

      {/* Day View Modal - Floating Centered */}
      {isDayViewModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center backdrop-blur-[2px] p-4" style={{ backgroundColor: theme.colors.text + '30' }}>
           <div className="w-full max-w-sm rounded-2xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200 border flex flex-col max-h-[80vh] modal-enter" style={{ backgroundColor: theme.colors.modalBg, borderColor: theme.colors.border }}>
              <div className="px-5 py-4 border-b flex justify-between items-center shrink-0 flex-none" style={{ backgroundColor: theme.colors.modalHeaderBg, borderColor: theme.colors.border }}>
                 <div className="flex items-baseline gap-2">
                   <span className={`text-2xl font-bold font-num-naikai`} style={{ color: theme.colors.text }}>{viewingDate}</span>
                   <span className="text-xs font-bold uppercase" style={{ color: theme.colors.secondaryText }}>
                    {viewingDate && !isNaN(new Date(viewingDate).getTime()) 
                       ? new Date(viewingDate + 'T00:00:00').toLocaleDateString('zh-TW', { weekday: 'long' }) 
                       : ''}
                   </span>
                   {showLunar && lunarFullText(viewingDate) ? (
                     <span className="text-xs font-bold whitespace-nowrap" style={{ color: theme.colors.secondaryText }}>農曆{lunarFullText(viewingDate)}</span>
                   ) : null}
                 </div>
                 <button onClick={() => setIsDayViewModalOpen(false)} className="p-1.5 rounded-full transition-colors hover:opacity-70 active:scale-95" style={{ color: theme.colors.secondaryText }}><X className="w-5 h-5" /></button>
              </div>
              <div className="p-4 overflow-y-auto flex-1 space-y-3" style={{ backgroundColor: theme.colors.modalHeaderBg }}>
                 {dayViewEvents.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-10 opacity-50" style={{ color: theme.colors.secondaryText }}>
                       <Coffee className="w-10 h-10 mb-2" /><p className="font-hand text-lg">今天沒有行程，享受生活吧！</p>
                    </div>
                 ) : (
                    dayViewEvents.map(ev => {
                       const colorObj = TECHO_COLORS[ev.color] || TECHO_COLORS.latte;
                       let ownerLabel = '';
                       if (ev.eventType === 'me') ownerLabel = roleSettings.role1;
                       else if (ev.eventType === 'partner') ownerLabel = roleSettings.role2;
                       else ownerLabel = '共同';

                       return (
                         <div key={ev.id} onClick={() => openEditModal(null, ev)} className="p-3 rounded-xl border shadow-sm flex items-start gap-3 cursor-pointer hover:shadow-md transition-shadow active:scale-[0.98]" style={{ backgroundColor: theme.colors.inputBg, borderColor: theme.colors.border }}>
                            <div className="w-3 h-3 rounded-full shrink-0 mt-1.5" style={{ backgroundColor: colorObj.hex }}></div>
                            <div className="flex-1 min-w-0">
                               <div className="flex justify-between items-start">
                                  <h4 className="font-bold truncate" style={{ color: theme.colors.text }}>{ev.title}</h4>
                                  <span className="text-[10px] px-1.5 py-0.5 rounded ml-2 whitespace-nowrap" style={{ backgroundColor: theme.colors.gridHeaderBg, color: theme.colors.secondaryText }}>{ownerLabel}</span>
                               </div>
                               <div className="flex items-center gap-2 text-xs" style={{ color: theme.colors.secondaryText }}>{ev.isAllDay ? <span className="px-1.5 rounded" style={{ backgroundColor: theme.colors.inputBorder, color: theme.colors.text }}>全天</span> : <span className="font-bold font-num-naikai text-sm">{ev.startTime} - {ev.endTime}</span>}</div>
                               {ev.description && (
                                 <p className="mt-1.5 text-xs whitespace-pre-wrap break-words leading-snug" style={{ color: theme.colors.secondaryText }}>{ev.description}</p>
                               )}
                            </div>
                            <Edit className="w-4 h-4 mt-1 shrink-0" style={{ color: theme.colors.secondaryText }} />
                         </div>
                       )
                    })
                 )}
              </div>
              <div className="p-4 border-t shrink-0 flex-none" style={{ backgroundColor: theme.colors.modalBg, borderColor: theme.colors.border }}>
                 <button onClick={() => openEditModal(viewingDate)} className="w-full py-3 rounded-xl shadow-md font-bold flex items-center justify-center gap-2 transition-transform active:scale-95 hover:opacity-90" style={{ backgroundColor: theme.colors.accent, color: theme.colors.onAccent }}><Plus className="w-5 h-5" /> 新增行程</button>
              </div>
           </div>
        </div>
      )}

      {/* Edit Modal - Floating Centered */}
      {isEditModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center backdrop-blur-[2px] p-4" style={{ backgroundColor: theme.colors.text + '30' }}>
          <div className="w-full max-w-sm rounded-2xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200 border flex flex-col max-h-[90vh] modal-enter" style={{ backgroundColor: theme.colors.modalBg, borderColor: theme.colors.border }}>
            <div className="px-5 py-4 border-b flex justify-between items-center shrink-0 flex-none" style={{ backgroundColor: theme.colors.modalHeaderBg, borderColor: theme.colors.border }}>
               <h3 className="font-bold flex items-center gap-2" style={{ color: theme.colors.text }}><Leaf className="w-4 h-4" style={{ color: theme.colors.accent }} /> {editingId ? '編輯行程' : '建立行程'}</h3>
               <div className="flex gap-2">
                 {editingId && <button onClick={deleteEvent} className="p-1.5 hover:opacity-70 rounded-full transition-colors active:scale-95" style={{ color: theme.colors.secondaryText }}><Trash2 className="w-4 h-4" /></button>}
                 <button onClick={() => setIsEditModalOpen(false)} className="p-1.5 hover:opacity-70 rounded-full transition-colors active:scale-95" style={{ color: theme.colors.secondaryText }}><X className="w-4 h-4" /></button>
               </div>
            </div>
            <div className="p-6 space-y-5 overflow-y-auto flex-1">
              <div className="flex gap-2 p-1 rounded-xl" style={{ backgroundColor: theme.colors.gridHeaderBg }}>
                 {['me', 'partner', 'common'].map(type => (
                    <button key={type} onClick={() => { setFormEventType(type); if(type === 'me') setFormColor('smokedPlum'); if(type === 'partner') setFormColor('pastelCream'); if(type === 'common') setFormColor('latte'); }} className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-all ${formEventType === type ? 'shadow' : 'opacity-60'}`} style={{ backgroundColor: formEventType === type ? theme.colors.modalBg : 'transparent', color: formEventType === type ? theme.colors.text : theme.colors.secondaryText }}>
                      {type === 'me' ? roleSettings.role1 : type === 'partner' ? roleSettings.role2 : '共同'}
                    </button>
                 ))}
              </div>
              <input type="text" value={formTitle} onChange={(e) => setFormTitle(e.target.value)} placeholder="行程標題..." className="w-full text-xl font-bold border-b-2 bg-transparent py-1 transition-colors outline-none" style={{ color: theme.colors.text, borderColor: theme.colors.border, '--tw-ring-color': theme.colors.accent }} autoFocus />
              <div className="space-y-3 p-3 rounded-xl border" style={{ backgroundColor: theme.colors.modalHeaderBg, borderColor: theme.colors.border }}>
                 <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 font-bold text-sm" style={{ color: theme.colors.text }}><Clock className="w-4 h-4" style={{ color: theme.colors.accent }} /> 時間</div>
                    <label className="flex items-center gap-2 text-xs font-bold cursor-pointer" style={{ color: theme.colors.secondaryText }}><input type="checkbox" checked={formIsAllDay} onChange={e => setFormIsAllDay(e.target.checked)} className="accent-current" style={{ color: theme.colors.accent }} /> 全天</label>
                 </div>
                 <div className="grid grid-cols-[auto_1fr] gap-2 items-center text-sm">
                    <span className="text-xs font-bold" style={{ color: theme.colors.secondaryText }}>開始</span>
                    <div className="flex gap-2">
                       <input type="date" value={formStartDate} onChange={e => setFormStartDate(e.target.value)} className="border rounded px-2 py-1 w-full text-lg font-bold font-num-naikai" style={{ backgroundColor: theme.colors.inputBg, borderColor: theme.colors.inputBorder, color: theme.colors.text }} />
                       {!formIsAllDay && <input type="time" value={formStartTime} onChange={handleStartTimeChange} className="border rounded px-1 py-1 text-lg font-bold font-num-naikai" style={{ backgroundColor: theme.colors.inputBg, borderColor: theme.colors.inputBorder, color: theme.colors.text }} />}
                    </div>
                    <span className="text-xs font-bold" style={{ color: theme.colors.secondaryText }}>結束</span>
                    <div className="flex gap-2">
                       <input type="date" value={formEndDate} onChange={e => setFormEndDate(e.target.value)} className="border rounded px-2 py-1 w-full text-lg font-bold font-num-naikai" style={{ backgroundColor: theme.colors.inputBg, borderColor: theme.colors.inputBorder, color: theme.colors.text }} />
                       {!formIsAllDay && <input type="time" value={formEndTime} onChange={e => setFormEndTime(e.target.value)} className="border rounded px-1 py-1 text-lg font-bold font-num-naikai" style={{ backgroundColor: theme.colors.inputBg, borderColor: theme.colors.inputBorder, color: theme.colors.text }} />}
                    </div>
                 </div>
              </div>
              <div className="flex gap-3">
                 <AlignLeft className="w-4 h-4 mt-1 shrink-0" style={{ color: theme.colors.accent }} />
                 <textarea placeholder="備註說明..." value={formDesc} onChange={e => setFormDesc(e.target.value)} className="w-full rounded-xl p-3 text-sm h-20 outline-none border resize-none" style={{ backgroundColor: theme.colors.modalHeaderBg, color: theme.colors.text, borderColor: theme.colors.border }} />
              </div>
              
              {/* Fixed Color Picker */}
              <div className="flex gap-3 overflow-x-auto pb-2 no-scrollbar items-center">
                {Object.entries(TECHO_COLORS).map(([key, style]) => (
                  <button key={key} onClick={() => setFormColor(key)} className={`w-8 h-8 rounded-full shrink-0 transition-transform flex items-center justify-center ${formColor === key ? 'ring-2 ring-offset-2 scale-110' : 'hover:scale-105 opacity-80 hover:opacity-100'}`} style={{ backgroundColor: style.hex, '--tw-ring-color': theme.colors.secondaryText }}>
                    {formColor === key && <CheckSquare className="w-4 h-4 drop-shadow-md" style={{ color: style.text }} />}
                  </button>
                ))}
              </div>
            </div>
            <div className="px-5 py-4 border-t flex justify-end shrink-0" style={{ backgroundColor: theme.colors.modalHeaderBg, borderColor: theme.colors.border }}>
              <button onClick={saveEvent} disabled={isSaving} className="text-sm font-bold py-2.5 px-6 rounded-xl shadow-md transition-transform active:scale-95 flex items-center gap-2 disabled:opacity-50" style={{ backgroundColor: theme.colors.accent, color: theme.colors.onAccent }}>
                {isSaving ? <Loader2 className="w-4 h-4 animate-spin"/> : <Save className="w-4 h-4" />} 
                {isSaving ? '儲存中...' : '儲存行程'}
              </button>
            </div>
          </div>
        </div>
      )}
      
      {/* [NEW] Upcoming Events Modal (Floating Centered) */}
      {isUpcomingModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center backdrop-blur-[2px] p-4" style={{ backgroundColor: theme.colors.text + '30' }}>
           <div className="w-full max-w-sm rounded-2xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200 border flex flex-col max-h-[80vh] modal-enter" style={{ backgroundColor: theme.colors.modalBg, borderColor: theme.colors.border }}>
              <div className="px-5 py-4 border-b flex justify-between items-center shrink-0 flex-none" style={{ backgroundColor: theme.colors.modalHeaderBg, borderColor: theme.colors.border }}>
                 <h3 className="font-bold flex items-center gap-2" style={{ color: theme.colors.text }}>
                   <List className="w-5 h-5" style={{ color: theme.colors.accent }} /> 接下來的行程
                 </h3>
                 <button onClick={() => setIsUpcomingModalOpen(false)} className="p-1.5 rounded-full transition-colors hover:opacity-70 active:scale-95" style={{ color: theme.colors.secondaryText }}><X className="w-5 h-5" /></button>
              </div>
              
              <div className="p-4 overflow-y-auto flex-1 space-y-4" style={{ backgroundColor: theme.colors.modalHeaderBg }}>
                 {Object.keys(groupedUpcoming).length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-10 opacity-50" style={{ color: theme.colors.secondaryText }}>
                       <Coffee className="w-10 h-10 mb-2" /><p className="font-hand text-lg">目前沒有待辦事項，好好休息！</p>
                    </div>
                 ) : (
                    Object.entries(groupedUpcoming).map(([date, events]) => (
                      <div key={date} className="space-y-2">
                         <div className="sticky top-0 z-10 py-1 px-2 text-xs font-bold uppercase rounded-md shadow-sm" style={{ backgroundColor: theme.colors.accent, color: theme.colors.onAccent }}>
                           {date} ({new Date(date + 'T00:00:00').toLocaleDateString('zh-TW', { weekday: 'short' })})
                         </div>
                         {events.map(ev => {
                            const colorObj = TECHO_COLORS[ev.color] || TECHO_COLORS.latte;
                            let ownerLabel = '';
                            if (ev.eventType === 'me') ownerLabel = roleSettings.role1;
                            else if (ev.eventType === 'partner') ownerLabel = roleSettings.role2;
                            else ownerLabel = '共同';

                            return (
                              <div key={`${ev.id}-${ev._segStartDate}`} onClick={() => openEditModal(null, ev)} className="p-3 rounded-xl border shadow-sm flex items-center gap-3 cursor-pointer hover:shadow-md transition-shadow active:scale-[0.98]" style={{ backgroundColor: theme.colors.inputBg, borderColor: theme.colors.border }}>
                                 <div className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: colorObj.hex }}></div>
                                 <div className="flex-1 min-w-0">
                                    <div className="flex justify-between items-start">
                                       <h4 className="font-bold truncate" style={{ color: theme.colors.text }}>{ev.title}</h4>
                                       <span className="text-[10px] px-1.5 py-0.5 rounded ml-2 whitespace-nowrap" style={{ backgroundColor: theme.colors.gridHeaderBg, color: theme.colors.secondaryText }}>{ownerLabel}</span>
                                    </div>
                                    <div className="flex items-center gap-2 text-xs" style={{ color: theme.colors.secondaryText }}>
                                      {ev.isAllDay ? <span className="px-1.5 rounded" style={{ backgroundColor: theme.colors.inputBorder, color: theme.colors.text }}>全天</span> : <span className="font-bold font-num-naikai text-sm">{ev.startTime} - {ev.endTime}</span>}
                                    </div>
                                 </div>
                                 <Edit className="w-4 h-4" style={{ color: theme.colors.secondaryText }} />
                              </div>
                            )
                         })}
                      </div>
                    ))
                 )}
              </div>
           </div>
        </div>
      )}

      {/* 搜尋行程：靠上顯示，手機鍵盤跳出來時輸入框和結果才不會被擋住 */}
      {isSearchOpen && (() => {
        const res = searchResults || { terms: [], total: 0, upcoming: [], past: [] };
        const hasQuery = res.terms.length > 0;
        const today = formatDate(new Date());
        const mark = (text) => splitHighlight(text, res.terms).map((part, i) => (
          part.hit
            ? <mark key={i} className="rounded-sm" style={{ backgroundColor: theme.colors.accent + '33', boxShadow: `inset 0 -2px 0 ${theme.colors.accent}`, color: 'inherit' }}>{part.text}</mark>
            : <React.Fragment key={i}>{part.text}</React.Fragment>
        ));
        const weekdayOf = (dateStr) => new Date(dateStr + 'T00:00:00').toLocaleDateString('zh-TW', { weekday: 'short' });
        // 沒有結束日期（或不是文字）的舊資料，當成只有開始那一天
        const endDateOf = (ev) => (typeof ev.endDate === 'string' && ev.endDate) || ev.startDate;
        const dateTextOf = (ev) => {
          const end = endDateOf(ev);
          if (end === ev.startDate) return `${ev.startDate} (${weekdayOf(ev.startDate)})`;
          return `${ev.startDate} ~ ${end.slice(0, 4) === ev.startDate.slice(0, 4) ? end.slice(5) : end}`;
        };
        // 「今天／明天／N 天後／N 天前」：一個月內的才標，太遠的看日期就好
        const relativeOf = (ev) => {
          const end = endDateOf(ev);
          if (ev.startDate <= today && end >= today) return ev.startDate === end ? '今天' : '進行中';
          const diff = dateStrDiffDays(ev.startDate > today ? ev.startDate : end, today);
          if (diff === 1) return '明天';
          if (diff > 1 && diff <= 31) return `${diff} 天後`;
          if (diff === -1) return '昨天';
          if (diff < -1 && diff >= -31) return `${-diff} 天前`;
          return '';
        };
        const renderRow = ({ event: ev, count }) => {
          const colorObj = TECHO_COLORS[ev.color] || TECHO_COLORS.latte;
          const ownerLabel = ev.eventType === 'me' ? roleSettings.role1 : ev.eventType === 'partner' ? roleSettings.role2 : '共同';
          const relative = relativeOf(ev);
          const desc = snippetAround(ev.description, res.terms);
          return (
            <div key={ev.id} onClick={() => openFromSearch(ev)} className="p-3 rounded-xl border shadow-sm flex items-start gap-3 cursor-pointer hover:shadow-md transition-shadow active:scale-[0.98]" style={{ backgroundColor: theme.colors.inputBg, borderColor: theme.colors.border }}>
              <div className="w-3 h-3 rounded-full shrink-0 mt-1.5" style={{ backgroundColor: colorObj.hex }}></div>
              <div className="flex-1 min-w-0">
                <div className="flex justify-between items-start">
                  <h4 className="font-bold truncate" style={{ color: theme.colors.text }}>{mark(ev.title)}</h4>
                  <span className="text-[10px] px-1.5 py-0.5 rounded ml-2 whitespace-nowrap" style={{ backgroundColor: theme.colors.gridHeaderBg, color: theme.colors.secondaryText }}>{ownerLabel}</span>
                </div>
                <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-xs" style={{ color: theme.colors.secondaryText }}>
                  <span className="font-bold font-num-naikai text-sm">{dateTextOf(ev)}</span>
                  {ev.isAllDay ? <span className="px-1.5 rounded" style={{ backgroundColor: theme.colors.inputBorder, color: theme.colors.text }}>全天</span> : <span className="font-bold font-num-naikai text-sm">{ev.startTime} - {ev.endTime}</span>}
                  {relative && <span className="font-bold" style={{ color: theme.colors.text }}>{relative}</span>}
                  {count > 1 && <span className="px-1.5 rounded" style={{ backgroundColor: theme.colors.gridHeaderBg, color: theme.colors.text }}>重複・共 {count} 次</span>}
                </div>
                {desc && (
                  <p className="mt-1.5 text-xs break-words leading-snug" style={{ color: theme.colors.secondaryText }}>{mark(desc)}</p>
                )}
              </div>
            </div>
          );
        };
        const renderSection = (title, rows) => rows.length > 0 && (
          <div className="space-y-2">
            <div className="py-1 px-2 text-xs font-bold rounded-md shadow-sm flex justify-between" style={{ backgroundColor: theme.colors.accent, color: theme.colors.onAccent }}>
              <span>{title}</span>
              <span className="font-num-naikai">{rows.length}</span>
            </div>
            {rows.slice(0, SEARCH_ROWS_PER_SECTION).map(renderRow)}
            {rows.length > SEARCH_ROWS_PER_SECTION && (
              <p className="text-xs text-center py-1" style={{ color: theme.colors.secondaryText }}>還有 {rows.length - SEARCH_ROWS_PER_SECTION} 筆，多打幾個字可以縮小範圍</p>
            )}
          </div>
        );
        return (
          <div className="fixed inset-0 z-50 flex items-start justify-center backdrop-blur-[2px] px-4 pb-4 pt-[calc(env(safe-area-inset-top)+16px)] sm:pt-[10vh]" style={{ backgroundColor: theme.colors.text + '30' }}>
            <div className="w-full max-w-sm rounded-2xl shadow-2xl overflow-hidden border flex flex-col max-h-[80vh] modal-enter" style={{ backgroundColor: theme.colors.modalBg, borderColor: theme.colors.border }}>
              <div className="px-4 py-3 border-b flex items-center gap-2 shrink-0 flex-none" style={{ backgroundColor: theme.colors.modalHeaderBg, borderColor: theme.colors.border }}>
                <Search className="w-5 h-5 shrink-0" style={{ color: theme.colors.accent }} />
                <input
                  type="text"
                  inputMode="search"
                  enterKeyHint="search"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  value={searchQuery}
                  ref={searchInputRef}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    // 手機：按鍵盤上的「搜尋」就收起鍵盤，被鍵盤擋住的那幾筆結果才看得到。
                    // 還在選字（注音、倉頡）時的 Enter 不算；電腦上按 Enter 不做事，游標留著可以繼續打。
                    if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) e.currentTarget.blur();
                  }}
                  placeholder="搜尋行程標題或說明…"
                  aria-label="搜尋行程"
                  className="flex-1 min-w-0 bg-transparent outline-none text-base font-bold py-1"
                  style={{ color: theme.colors.text }}
                  autoFocus
                />
                {searchQuery && (
                  <button onClick={() => { setSearchQuery(''); searchInputRef.current?.focus(); }} className="px-2 py-1 text-xs font-bold rounded-lg hover:opacity-70 active:scale-95 shrink-0" style={{ backgroundColor: theme.colors.gridHeaderBg, color: theme.colors.secondaryText }}>清除</button>
                )}
                <button onClick={() => setIsSearchOpen(false)} className="p-1.5 rounded-full transition-colors hover:opacity-70 active:scale-95 shrink-0" style={{ color: theme.colors.secondaryText }} aria-label="關閉搜尋"><X className="w-5 h-5" /></button>
              </div>
              {/* 手指在結果清單上滑動時也收起鍵盤（跟手機內建的搜尋一樣），下面幾筆才不會一直被鍵盤擋住 */}
              <div
                className="p-4 overflow-y-auto flex-1 space-y-4"
                style={{ backgroundColor: theme.colors.modalHeaderBg }}
                onTouchMove={() => { const el = searchInputRef.current; if (el && document.activeElement === el) el.blur(); }}
              >
                {!hasQuery ? (
                  <div className="flex flex-col items-center justify-center py-8 text-center" style={{ color: theme.colors.secondaryText }}>
                    <Search className="w-9 h-9 mb-2 opacity-50" />
                    <p className="text-sm font-bold">輸入關鍵字，找標題或說明裡有這些字的行程</p>
                    <p className="text-xs mt-1 opacity-80">用空白隔開可以一次找多個字，例如「牙醫 回診」</p>
                  </div>
                ) : res.total === 0 ? (
                  <div className="flex flex-col items-center justify-center py-8 text-center" style={{ color: theme.colors.secondaryText }}>
                    <Coffee className="w-9 h-9 mb-2 opacity-50" />
                    <p className="text-sm font-bold break-all">找不到「{searchQuery.trim()}」的行程</p>
                    <p className="text-xs mt-1 opacity-80">換個字試試看，或是少打幾個字</p>
                  </div>
                ) : (
                  <>
                    {renderSection('即將到來', res.upcoming)}
                    {renderSection('已過去', res.past)}
                  </>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* 跳到指定年月 */}
      {isMonthPickerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center backdrop-blur-[2px] p-4" style={{ backgroundColor: theme.colors.text + '30' }}>
          <div className="w-full max-w-xs rounded-2xl shadow-2xl overflow-hidden border flex flex-col modal-enter" style={{ backgroundColor: theme.colors.modalBg, borderColor: theme.colors.border }}>
            <div className="px-5 py-4 border-b flex justify-between items-center shrink-0 flex-none" style={{ backgroundColor: theme.colors.modalHeaderBg, borderColor: theme.colors.border }}>
              <h3 className="font-bold flex items-center gap-2" style={{ color: theme.colors.text }}>
                <CalendarSearch className="w-5 h-5" style={{ color: theme.colors.accent }} /> 跳到指定年月
              </h3>
              <button onClick={() => setIsMonthPickerOpen(false)} className="p-1.5 rounded-full transition-colors hover:opacity-70 active:scale-95" style={{ color: theme.colors.secondaryText }} aria-label="關閉"><X className="w-5 h-5" /></button>
            </div>
            <div className="p-4 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <button
                  onClick={() => setPickerYear(y => Math.max(PICKER_MIN_YEAR, y - 1))}
                  disabled={pickerYear <= PICKER_MIN_YEAR}
                  className="p-2 rounded-xl border hover:brightness-95 active:scale-95 transition-all disabled:opacity-30"
                  style={{ backgroundColor: theme.colors.inputBg, borderColor: theme.colors.border, color: theme.colors.secondaryText }}
                  aria-label="上一年"
                ><ChevronLeft className="w-5 h-5" /></button>
                <select
                  value={pickerYear}
                  onChange={(e) => setPickerYear(Number(e.target.value))}
                  className="text-2xl font-bold font-num-naikai bg-transparent outline-none text-center cursor-pointer rounded-lg px-2 py-1"
                  style={{ color: theme.colors.text, colorScheme: theme.dark ? 'dark' : 'light' }}
                  aria-label="年份"
                >
                  {PICKER_YEARS.map(y => <option key={y} value={y}>{y} 年</option>)}
                </select>
                <button
                  onClick={() => setPickerYear(y => Math.min(PICKER_MAX_YEAR, y + 1))}
                  disabled={pickerYear >= PICKER_MAX_YEAR}
                  className="p-2 rounded-xl border hover:brightness-95 active:scale-95 transition-all disabled:opacity-30"
                  style={{ backgroundColor: theme.colors.inputBg, borderColor: theme.colors.border, color: theme.colors.secondaryText }}
                  aria-label="下一年"
                ><ChevronRight className="w-5 h-5" /></button>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {Array.from({ length: 12 }, (_, m) => {
                  const isViewing = pickerYear === year && m === month;
                  const isThisMonth = pickerYear === now.getFullYear() && m === now.getMonth();
                  const count = pickerMonthCounts ? pickerMonthCounts[m] : 0;
                  return (
                    <button
                      key={m}
                      onClick={() => jumpToMonth(pickerYear, m)}
                      className="relative h-12 rounded-xl border font-bold font-num-naikai text-base flex flex-col items-center justify-center hover:brightness-95 active:scale-95 transition-all"
                      style={{
                        backgroundColor: isViewing ? theme.colors.accent : theme.colors.inputBg,
                        color: isViewing ? theme.colors.onAccent : theme.colors.text,
                        borderColor: (isViewing || isThisMonth) ? theme.colors.accent : theme.colors.border,
                        borderWidth: isThisMonth && !isViewing ? 2 : 1,
                      }}
                      aria-label={`${pickerYear} 年 ${m + 1} 月${isThisMonth ? '（本月）' : ''}${count > 0 ? `，${count} 筆行程` : ''}`}
                      aria-current={isViewing ? 'true' : undefined}
                    >
                      <span className="leading-none">{m + 1}月</span>
                      <span className="mt-1 h-1 w-1 rounded-full" style={{ backgroundColor: count > 0 ? (isViewing ? theme.colors.onAccent : theme.colors.accent) : 'transparent' }} />
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center justify-between gap-3">
                <p className="text-[11px] flex items-center gap-1.5" style={{ color: theme.colors.secondaryText }}>
                  <span className="inline-block h-1 w-1 rounded-full" style={{ backgroundColor: theme.colors.accent }} /> 有行程的月份
                </p>
                <button
                  onClick={() => { setIsMonthPickerOpen(false); handleToday(); }}
                  className="px-3 py-2 text-xs font-bold rounded-lg shadow-sm active:scale-95 transition-all flex items-center gap-1 hover:opacity-90"
                  style={{ backgroundColor: theme.colors.accent, color: theme.colors.onAccent }}
                >
                  <Calendar className="w-3.5 h-3.5" /> 回到今天
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export { App, ErrorBoundary };
