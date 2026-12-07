/**
 * utils/format.js —— 日期与文本格式化（基础层）
 */

function pad2(n) {
  return (n < 10 ? '0' : '') + n;
}

/** 序号两位显示：1 → "01" */
function twoDigit(n) {
  return pad2(n);
}

/** Date → YYYY-MM-DD */
function formatDate(d) {
  if (!(d instanceof Date) || isNaN(d.getTime())) return '';
  return (
    d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate())
  );
}

/** Date → YYYYMMDD（导出默认文件名用） */
function formatDayStamp(d) {
  if (!(d instanceof Date)) d = new Date();
  return '' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate());
}

/** 毫秒时间戳 → "9月20日"（模板库"最近使用"展示用） */
function formatMonthDay(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  return d.getMonth() + 1 + '月' + d.getDate() + '日';
}

/** 毫秒时间戳 → YYYY-MM-DD HH:mm */
function formatDateTime(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  return (
    formatDate(d) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes())
  );
}

/** 文本截断 n 字并补省略号（示例值 12 字，SDD 4.2） */
function truncate(text, n) {
  const s = text === null || text === undefined ? '' : String(text);
  const limit = n || 12;
  const chars = Array.from(s);
  if (chars.length <= limit) return s;
  return chars.slice(0, limit).join('') + '…';
}

/** 字节 → KB 可读文本 */
function formatSize(bytes) {
  if (!bytes && bytes !== 0) return '';
  if (bytes < 1024) return bytes + 'B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + 'KB';
  return (bytes / 1024 / 1024).toFixed(2) + 'MB';
}

/** 文件名去掉扩展名 */
function baseName(name) {
  const s = String(name || '');
  const i = s.lastIndexOf('.');
  return i > 0 ? s.slice(0, i) : s;
}

/** 列下标 → Excel 列名（0 → A，25 → Z，26 → AA） */
function colLetter(i) {
  let n = Math.floor(i) + 1;
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** 语义化版本比较：-1 / 0 / 1（基础库兼容判断用） */
function compareVersion(v1, v2) {
  const a = String(v1 || '').split('.');
  const b = String(v2 || '').split('.');
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const x = parseInt(a[i] || '0', 10);
    const y = parseInt(b[i] || '0', 10);
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}

module.exports = {
  pad2,
  twoDigit,
  formatDate,
  formatDayStamp,
  formatMonthDay,
  formatDateTime,
  truncate,
  formatSize,
  baseName,
  colLetter,
  compareVersion
};
