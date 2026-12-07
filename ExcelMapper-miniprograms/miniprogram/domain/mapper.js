/**
 * domain/mapper.js —— 映射引擎（SDD 4.4）
 * 输入 Session（mappings / aoa / 表头），输出长度为数据行数 + 1 的 AoA。
 * 类型处理：数字与布尔保留原类型；Date 转 YYYY-MM-DD；字符串原样；空值统一写空串。
 */
const { AppError } = require('../utils/error');
const { formatDate } = require('../utils/format');

/** 单元格清洗：null/undefined → ''；Date → YYYY-MM-DD；数字/布尔原样；字符串原样（关联查表才 trim） */
function cleanCell(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return formatDate(v);
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  return String(v);
}

/** 数值解析：数字或数字字符串返回数字，其余返回 null（保留原始文本语义） */
function toNumber(v) {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  if (typeof v === 'string') {
    const t = v.trim();
    if (!t) return null;
    const n = Number(t);
    return isFinite(n) ? n : null;
  }
  return null;
}

/**
 * 折算：对数值单元格做加 / 减 / 乘 / 除运算。
 * 非数值单元格、除数为 0、运算参数无效时原样返回，避免破坏编码类文本列。
 */
function applyConv(value, conv) {
  if (!conv || !conv.op) return value;
  const operand = toNumber(conv.v);
  const num = toNumber(value);
  if (operand === null || num === null) return value;
  let result;
  switch (conv.op) {
    case '+':
      result = num + operand;
      break;
    case '-':
      result = num - operand;
      break;
    case '*':
      result = num * operand;
      break;
    case '/':
      if (operand === 0) return value;
      result = num / operand;
      break;
    default:
      return value;
  }
  if (!isFinite(result)) return value;
  return Math.round(result * 1e6) / 1e6; // 规避浮点尾差（如 0.1+0.2）
}

/** 单个映射项在数据行 i（0 起）上的取值 */
function cellOf(mapping, i, row) {
  if (!mapping) return '';
  switch (mapping.kind) {
    case 'map': {
      if (mapping.source === null || mapping.source === undefined) return '';
      const raw = cleanCell(row[mapping.source]);
      return applyConv(raw, mapping.conv);
    }
    case 'fixed':
      return mapping.value === undefined || mapping.value === null ? '' : String(mapping.value);
    case 'seq':
      return i + 1; // 自动生成 1—N
    case 'link': {
      if (mapping.declared === null || mapping.declared === undefined) return '';
      let key = row[mapping.declared];
      if (key === null || key === undefined || key === '') return '';
      key = typeof key === 'string' ? key.trim() : String(key); // 关联查表按 trim 命中（IT-03）
      const entries = mapping.entries || [];
      for (let e = 0; e < entries.length; e++) {
        if (entries[e].k === key) return entries[e].v || '';
      }
      return ''; // 未命中写空串
    }
    default:
      return ''; // kind=none 写空串
  }
}

/** 构建导出 AoA（首行为输出表头） */
function build(session) {
  const { inputFile, outputHeaders, mappings } = session;
  if (!inputFile || !inputFile.aoa || !inputFile.aoa.length) throw new AppError('E04');
  const aoa = inputFile.aoa;
  const width = outputHeaders.length;
  if (!width) throw new AppError('E04');
  const out = new Array(aoa.length);
  out[0] = outputHeaders.slice();
  for (let r = 1; r < aoa.length; r++) {
    const row = aoa[r] || [];
    const line = new Array(width);
    for (let c = 0; c < width; c++) {
      line[c] = cellOf(mappings[c], r - 1, row);
    }
    out[r] = line;
  }
  return out;
}

/** 去重取值：某输入列的非空去重键（保持出现顺序），用于关联映射表初始化 */
function dedupColumnValues(aoa, colIndex) {
  const seen = {};
  const out = [];
  for (let r = 1; r < aoa.length; r++) {
    const v = aoa[r] ? aoa[r][colIndex] : null;
    if (v === null || v === undefined || v === '') continue;
    const k = typeof v === 'string' ? v.trim() : String(v);
    if (!k || seen[k]) continue;
    seen[k] = true;
    out.push({ k, v: '' });
  }
  return out;
}

/** 预览只取前 20 行，不复制全量数据（SDD 第 6 章） */
function buildPreview(session, limit) {
  const rows = limit || 20;
  const full = build(session);
  return { headers: full[0], rows: full.slice(1, rows + 1) };
}

/** 未匹配（不绑定）的输出列名列表，导出确认弹层展示用 */
function unmatchedNames(session) {
  const names = [];
  session.outputHeaders.forEach((h, i) => {
    const m = session.mappings[i];
    if (!m || m.kind === 'none') names.push(h);
  });
  return names;
}

/** 已配对数量（非 none 视为已配对） */
function pairedCount(session) {
  let n = 0;
  session.mappings.forEach((m) => {
    if (m && m.kind !== 'none') n++;
  });
  return n;
}

module.exports = { build, cellOf, cleanCell, applyConv, dedupColumnValues, buildPreview, unmatchedNames, pairedCount };
