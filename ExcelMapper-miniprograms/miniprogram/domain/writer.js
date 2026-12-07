/**
 * domain/writer.js —— xlsx 生成（SDD 4.5）
 * 组装 AoA → aoa_to_sheet → 按表头长度设置列宽（最小 8、最大 30 字符）
 * → book_new + 单张工作表"导出结果" → XLSX.write({ bookType:'xlsx', type:'array' })。
 */
const { AppError } = require('../utils/error');
const logger = require('../utils/logger');
const { loadEngine } = require('./parser');

/** 可视宽度：CJK 记 2 字符 */
function visualLength(v) {
  if (v === null || v === undefined) return 0;
  const s = v instanceof Date ? '' : String(v);
  let n = 0;
  for (let i = 0; i < s.length; i++) n += s.charCodeAt(i) > 255 ? 2 : 1;
  return n;
}

/** 每列宽度取全列最大可视长度，夹在 8—30 之间 */
function calcColWidths(aoa) {
  const head = aoa[0] || [];
  const widths = new Array(head.length);
  for (let c = 0; c < head.length; c++) {
    let max = visualLength(head[c]);
    for (let r = 1; r < aoa.length; r++) {
      const len = visualLength(aoa[r] ? aoa[r][c] : '');
      if (len > max) max = len;
    }
    widths[c] = { wch: Math.min(30, Math.max(8, max + 2)) };
  }
  return widths;
}

/** 表头样式：加粗 + 水平垂直居中（xlsx-js-style 分支支持样式，官方社区版不支持） */
const HEADER_STYLE = { font: { bold: true }, alignment: { horizontal: 'center', vertical: 'center' } };

/** 数据样式：全部水平垂直居中 */
const DATA_STYLE = { alignment: { horizontal: 'center', vertical: 'center' } };

/** 为工作表设置样式：首行表头加粗居中，数据区全部居中 */
function applySheetStyles(XLSX, ws, aoa) {
  const head = aoa[0] || [];
  for (let c = 0; c < head.length; c++) {
    const addr = XLSX.utils.encode_cell({ r: 0, c });
    if (ws[addr]) ws[addr].s = HEADER_STYLE;
  }
  for (let r = 1; r < aoa.length; r++) {
    const row = aoa[r] || [];
    for (let c = 0; c < row.length; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      if (ws[addr]) ws[addr].s = DATA_STYLE;
    }
  }
}

/** AoA → ArrayBuffer（xlsx）；opts.meta 提供时追加"分享说明"页（接收方打开文件可见来源与分享人） */
async function toBuffer(aoa, opts = {}) {
  if (!aoa || !aoa.length) throw new AppError('E04');
  const XLSX = await loadEngine();
  try {
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = calcColWidths(aoa);
    applySheetStyles(XLSX, ws, aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '导出结果');
    if (opts.meta) {
      const m = opts.meta;
      const info = [
        ['分享说明'],
        ['来源', 'ExcelMapper 小程序（表头映射导出）']
      ];
      // 分享人仅在外部显式提供时写入（默认不采集任何用户身份信息）
      if (m.shareBy) info.push(['分享人', m.shareBy]);
      info.push(
        ['生成时间', m.generatedAt || ''],
        ['数据量', (m.rows || 0) + ' 行 × ' + (m.cols || 0) + ' 列'],
        ['未匹配列', m.unmatched && m.unmatched.length ? m.unmatched.join('、') : '无']
      );
      const wsInfo = XLSX.utils.aoa_to_sheet(info);
      wsInfo['!cols'] = [{ wch: 12 }, { wch: 44 }];
      applySheetStyles(XLSX, wsInfo, info);
      XLSX.utils.book_append_sheet(wb, wsInfo, '分享说明');
    }
    const buffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    return buffer;
  } catch (e) {
    logger.error('E09', { stage: 'write', msg: String(e && e.message || e) });
    throw new AppError('E09');
  }
}

module.exports = { toBuffer };
