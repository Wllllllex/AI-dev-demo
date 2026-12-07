/**
 * utils/logger.js —— 日志脱敏（SDD 第 8 章）
 * 只记录错误码、行列数与耗时等元信息，绝不打印单元格内容。
 */
const MAX_ENTRIES = 100;
const entries = [];

function push(level, code, meta) {
  const entry = {
    t: Date.now(),
    level,
    code,
    meta: meta === undefined ? null : meta
  };
  entries.push(entry);
  if (entries.length > MAX_ENTRIES) entries.shift();
  const line = '[ExcelMapper]' + code + (meta ? ' ' + JSON.stringify(meta) : '');
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

module.exports = {
  info(code, meta) {
    push('info', code, meta);
  },
  warn(code, meta) {
    push('warn', code, meta);
  },
  error(code, meta) {
    push('error', code, meta);
  },
  /** 仅用于诊断页展示，不含任何单元格数据 */
  dump() {
    return entries.slice();
  }
};
