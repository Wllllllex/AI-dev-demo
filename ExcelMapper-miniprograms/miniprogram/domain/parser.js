/**
 * domain/parser.js —— 表格解析（SDD 4.2）
 * SheetJS（xlsx.mini）位于 pkgEngine 分包，首次导入文件时 require.async 按需加载（分包异步化，SDD 2.4）。
 * XLSX.read(arrayBuffer, { type:'array', cellDates:true, dense:true })，只取 SheetNames[0]。
 * 超过 500 行时按 200 行一段让出主线程（有 Worker 的环境可整体迁入 Worker，接口不变）。
 */
const { AppError } = require('../utils/error');
const logger = require('../utils/logger');
const { formatDate, truncate } = require('../utils/format');

const LIMITS = {
  MAX_ROWS: 99999999, // E06
  MAX_COLS: 60, // E05
  SAMPLE_LIMIT: 20, // 示例值取前 20 行
  CHUNK_THRESHOLD: 500, // 超过 500 行分片
  CHUNK_ROWS: 200 // 每段 200 行
};

/** 按需加载表格引擎（主包 → 分包，require.async）
 *  引擎为 xlsx-js-style（SheetJS 社区样式分支，API 兼容）——官方社区版不支持单元格样式，
 *  表头加粗居中 / 数据对齐样式依赖该分支实现。 */
function loadEngine() {
  return require.async('../pkgEngine/libs/xlsx.bundle.js').catch((err) => {
    logger.error('E90', { stage: 'loadEngine', msg: String(err && err.errMsg || err && err.message || err) });
    throw new AppError('E90');
  });
}

const yieldTick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** 行数组补齐 / 截断到有效列数 */
function normalizeRow(row, cols) {
  const out = new Array(cols);
  for (let c = 0; c < cols; c++) out[c] = row && row[c] !== undefined ? row[c] : null;
  return out;
}

/** 去除尾部全空列：列数取各行最大长度并去除尾部全空列（SDD 4.2） */
function effectiveCols(aoa) {
  let maxLen = 0;
  for (let r = 0; r < aoa.length; r++) {
    if (aoa[r] && aoa[r].length > maxLen) maxLen = aoa[r].length;
  }
  let cols = maxLen;
  while (cols > 0) {
    let hasValue = false;
    for (let r = 0; r < aoa.length; r++) {
      const v = aoa[r] ? aoa[r][cols - 1] : null;
      if (v !== null && v !== undefined && v !== '') {
        hasValue = true;
        break;
      }
    }
    if (hasValue) break;
    cols--;
  }
  return cols;
}

/** 表头取 AoA[0]，去首尾空白；空表头列记为 null（不参与映射但保留列位） */
function normalizeHeaders(row, cols) {
  const headers = new Array(cols).fill(null);
  for (let c = 0; c < cols; c++) {
    const v = row ? row[c] : null;
    if (v === null || v === undefined) continue;
    const s = String(v).trim();
    headers[c] = s === '' ? null : s;
  }
  return headers;
}

function hasAnyHeader(headers) {
  return headers.some((h) => h !== null && h !== '');
}

/** 示例值：每个输入列在前 20 行内取首个非空值；日期 YYYY-MM-DD，文本截断 12 字补省略号 */
function extractSamples(aoa, cols) {
  const rows = Math.min(aoa.length - 1, LIMITS.SAMPLE_LIMIT);
  const samples = new Array(cols).fill('');
  for (let c = 0; c < cols; c++) {
    for (let r = 1; r <= rows; r++) {
      const v = aoa[r] ? aoa[r][c] : null;
      if (v === null || v === undefined || v === '') continue;
      if (v instanceof Date) samples[c] = formatDate(v);
      else if (typeof v === 'string') samples[c] = truncate(v.trim(), 12);
      else samples[c] = truncate(String(v), 12);
      break;
    }
  }
  return samples;
}

/**
 * 解析入口 parse(buffer, opts)
 * @param {ArrayBuffer} buffer 文件二进制
 * @param {Object} [opts] { headerRows: 1, sampleLimit: 20, headerOnly: false, onProgress }
 * @returns {{headers, samples, aoa, rows, cols}}
 * @throws E03 解析异常 / E04 首行无有效表头 / E05 列超限 / E06 行超限
 */
async function parse(buffer, opts = {}) {
  const XLSX = await loadEngine();
  let wb;
  try {
    wb = XLSX.read(buffer, { type: 'array', cellDates: true, dense: true });
  } catch (e) {
    logger.error('E03', { stage: 'read' });
    throw new AppError('E03');
  }
  const sheetName = wb.SheetNames && wb.SheetNames[0];
  const ws = sheetName ? wb.Sheets[sheetName] : null;
  if (!ws) {
    logger.error('E03', { stage: 'empty-workbook' });
    throw new AppError('E03');
  }

  // 只解析首行得到输出表头（SDD 2.5 第 2 步）
  if (opts.headerOnly) {
    let headRows;
    try {
      // 首行最多读 512 列用于规模校验（实际槽位上限 60，见下方 E05）
      headRows = XLSX.utils.sheet_to_json(ws, {
        header: 1,
        raw: true,
        defval: null,
        blankrows: false,
        range: { s: { r: 0, c: 0 }, e: { r: 0, c: 512 } }
      });
    } catch (e) {
      logger.error('E03', { stage: 'header-row' });
      throw new AppError('E03');
    }
    const raw = (headRows && headRows[0]) || [];
    const cols = effectiveCols([raw]);
    if (cols > LIMITS.MAX_COLS) throw new AppError('E05', cols);
    const headers = normalizeHeaders(raw, cols);
    if (!hasAnyHeader(headers)) {
      logger.error('E04', { stage: 'header-only' });
      throw new AppError('E04');
    }
    return { headers, samples: [], aoa: [headers], rows: 0, cols: headers.length };
  }

  let aoa;
  try {
    aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: false });
  } catch (e) {
    logger.error('E03', { stage: 'sheet-to-json' });
    throw new AppError('E03');
  }
  if (!aoa.length) {
    logger.error('E04', { stage: 'empty-sheet' });
    throw new AppError('E04');
  }

  const cols = effectiveCols(aoa);
  if (cols > LIMITS.MAX_COLS) throw new AppError('E05', cols);
  const rows = aoa.length - 1;
  if (rows > LIMITS.MAX_ROWS) throw new AppError('E06', rows);
  if (rows < 1) throw new AppError('E04');

  // 大文件分片：按 200 行一段让出主线程，页面上展示进度
  const total = aoa.length;
  if (total > LIMITS.CHUNK_THRESHOLD) {
    for (let start = 0; start < total; start += LIMITS.CHUNK_ROWS) {
      const end = Math.min(start + LIMITS.CHUNK_ROWS, total);
      for (let r = start; r < end; r++) aoa[r] = normalizeRow(aoa[r], cols);
      if (opts.onProgress) {
        opts.onProgress({ stage: 'parse', percent: Math.round((end / total) * 100) });
      }
      await yieldTick();
    }
  } else {
    for (let r = 0; r < total; r++) aoa[r] = normalizeRow(aoa[r], cols);
  }

  const headers = normalizeHeaders(aoa[0], cols);
  if (!hasAnyHeader(headers)) {
    logger.error('E04', { stage: 'headers' });
    throw new AppError('E04');
  }

  const samples = extractSamples(aoa, cols);
  return { headers, samples, aoa, rows, cols };
}

module.exports = { parse, loadEngine, LIMITS };
