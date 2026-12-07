/**
 * utils/error.js —— 错误码与文案（SDD 第 9 章 表 14）
 * 统一把错误码转为用户文案；E00 用户取消不提示。
 */
const MESSAGES = {
  E00: '', // 用户取消选择，静默返回
  E01: '请选择 .xlsx 或 .xls 文件',
  E02: '文件超过 10MB，请精简后重试',
  E03: '文件已加密或损坏，无法读取',
  E04: '未识别到有效表头，请检查首行',
  E05: '当前文件共 {n} 列，超出 60 列上限',
  E06: '当前文件共 {n} 行，超出 99999999 行上限',
  E07: '模板数量已达上限，请删除后再保存',
  E08: '部分模板数据异常，已跳过 {n} 个',
  E09: '导出失败，请重试',
  E10: '无法打开，可转发到聊天中查看',
  // 内部扩展码：表格引擎（分包异步 require.async）未就绪，不在表 14 范围内
  E90: '解析引擎未就绪，请稍后重试或在帮助页运行引擎自检'
};

class AppError extends Error {
  /**
   * @param {string} code 错误码（E00—E10、E90）
   * @param {number|string} [extra] 替换文案中的 {n}
   * @param {string} [override] 直接覆盖文案（少数场景需要更精确的提示）
   */
  constructor(code, extra, override) {
    const tpl = MESSAGES[code] || '未知错误';
    const msg = String(
      override || tpl.replace('{n}', extra === undefined || extra === null ? '' : String(extra))
    );
    super(msg);
    this.name = 'AppError';
    this.code = code;
    this.extra = extra;
  }
}

function messageOf(code, extra) {
  return new AppError(code, extra).message;
}

function isCancel(err) {
  return !!(err && err.code === 'E00');
}

module.exports = { AppError, messageOf, isCancel, MESSAGES };
