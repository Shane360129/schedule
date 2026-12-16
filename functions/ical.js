// iCal (.ics) 匯出格式：純函式，不碰 Firestore / LINE，可以單獨測試 (在 functions/ 底下跑 npm test)。
//
// ⚠️ 這份輸出有別的程式在讀：CIM 聊天室的「我的行事曆」(Shane360129/CIM 的 src/ical.js) 會解析它。
//    改這裡的格式時：
//    1. 跑 npm test。樣本檔 test/fixtures/bibi-export.ics 對不上是預期的，確認差異後用
//       npm run ical:sample 重新產生。
//    2. 把新的樣本檔複製到 CIM 的 test/fixtures/bibi-export.ics，在 CIM 跑 npm test，
//       確認 CIM 還讀得懂 (兩個專案各自部署，這裡改了格式，CIM 不會自動知道)。

'use strict';

// 匯出的預設提醒：有時間的行程 → 開始前 30 分鐘；整天的行程 → 當天早上 9:00
const ICAL_ALARM_MINUTES_BEFORE = 30;
const ICAL_ALLDAY_ALARM_HOUR = 9;

// 'YYYY-MM-DD' 加減天數
function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  return `${date.getUTCFullYear()}-${mm}-${dd}`;
}

// iCal 文字跳脫 (RFC 5545 §3.3.11)：保留逗號、分號、換行，而不是換成空格
function icsEscape(str) {
  return String(str)
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

// iCal 每行最多 75 bytes (UTF-8)，超過要折行：CRLF + 一個空白 (RFC 5545 §3.1)
// 中文一個字 3 bytes，標題稍長就會超過；以字元為單位切，避免把一個中文字切成兩半
function icsFold(line) {
  if (Buffer.byteLength(line, 'utf8') <= 75) return line;
  const parts = [];
  let cur = '';
  let curBytes = 0;
  let limit = 75;
  for (const ch of line) {
    const b = Buffer.byteLength(ch, 'utf8');
    if (curBytes + b > limit) {
      parts.push(cur);
      cur = '';
      curBytes = 0;
      limit = 74; // 續行開頭的空白也算 1 byte
    }
    cur += ch;
    curBytes += b;
  }
  parts.push(cur);
  return parts.join('\r\n ');
}

function icsAlarm(trigger, title) {
  return [
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `TRIGGER:${trigger}`,
    `DESCRIPTION:${icsEscape(title)}`,
    'END:VALARM',
  ];
}

// 產出 iCal 格式 .ics 字串
// events：Firestore 的行程資料，另外帶 _eventId (文件 ID，當作 UID)
// opts.ownerLabelOf(event)：這筆行程是誰的 (「小美 / 阿明 / 共同」)，由呼叫端依角色設定決定
// opts.now：DTSTAMP 用的時間，預設現在 (測試時固定，輸出才會每次一樣)
function buildICS(events, opts = {}) {
  const ownerLabelOf = opts.ownerLabelOf || (() => '');
  const dtstamp = (opts.now || new Date()).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//BiBi-Schedule//ZH-TW',
    'X-WR-CALNAME:BiBi 行事曆',
    'X-WR-TIMEZONE:Asia/Taipei',
    // 建議訂閱端每小時更新 (Apple / Outlook 會參考，Google 依自己的排程)
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
    // 有些客戶端 (Apple / Outlook) 需要 VTIMEZONE 定義才認得 TZID=Asia/Taipei
    'BEGIN:VTIMEZONE',
    'TZID:Asia/Taipei',
    'BEGIN:STANDARD',
    'DTSTART:19700101T000000',
    'TZOFFSETFROM:+0800',
    'TZOFFSETTO:+0800',
    'TZNAME:CST',
    'END:STANDARD',
    'END:VTIMEZONE',
  ];
  for (const e of events) {
    if (!e.title || !e.startDate) continue;
    // 已取消 (「取消」指令標記 status='cancelled') 的行程不匯出；
    // 訂閱的日曆下次更新時就會自動把它拿掉
    if (e.status === 'cancelled') continue;
    const uid = `${e._eventId || Math.random().toString(36).slice(2)}@bibi-schedule`;
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${uid}`);
    lines.push(`DTSTAMP:${dtstamp}`);
    // 誰的行程：標題前加【名字】(Google 不支援分類，這樣每個 App 都看得到)，並寫進 CATEGORIES
    const owner = ownerLabelOf(e);
    const personal = e.eventType === 'me' || e.eventType === 'partner';
    const summary = owner && personal ? `【${owner}】${e.title}` : e.title;
    lines.push(`SUMMARY:${icsEscape(summary)}`);
    if (owner) lines.push(`CATEGORIES:${icsEscape(owner)}`);
    if (e.description) {
      // 先截斷再跳脫，避免把跳脫用的反斜線切掉
      lines.push(`DESCRIPTION:${icsEscape(String(e.description).slice(0, 500))}`);
    }
    if (e.isAllDay) {
      const dtStart = e.startDate.replace(/-/g, '');
      // iCal DTEND 是 exclusive，要 +1 天
      const endNext = addDays(e.endDate || e.startDate, 1).replace(/-/g, '');
      lines.push(`DTSTART;VALUE=DATE:${dtStart}`);
      lines.push(`DTEND;VALUE=DATE:${endNext}`);
      lines.push(...icsAlarm(`PT${ICAL_ALLDAY_ALARM_HOUR}H`, summary));
    } else {
      const dtStart = `${e.startDate.replace(/-/g, '')}T${(e.startTime || '09:00').replace(':', '')}00`;
      const dtEnd = `${(e.endDate || e.startDate).replace(/-/g, '')}T${(e.endTime || '10:00').replace(':', '')}00`;
      lines.push(`DTSTART;TZID=Asia/Taipei:${dtStart}`);
      lines.push(`DTEND;TZID=Asia/Taipei:${dtEnd}`);
      lines.push(...icsAlarm(`-PT${ICAL_ALARM_MINUTES_BEFORE}M`, summary));
    }
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(icsFold).join('\r\n') + '\r\n';
}

module.exports = {
  buildICS,
  icsEscape,
  icsFold,
  ICAL_ALARM_MINUTES_BEFORE,
  ICAL_ALLDAY_ALARM_HOUR,
};
