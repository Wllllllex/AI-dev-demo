/**
 * services/file.js —— 文件接入（SDD 4.1）
 * 手机端：通过 wx.chooseMessageFile 从会话选择；先校验扩展名与体积（≤10MB），再读入 ArrayBuffer。
 * 电脑端（Windows / Mac 微信，含企业微信桌面版）：chooseMessageFile 打开本地文件选择框，
 *   并可接收拖入小程序的文件（scene 1173 的 forwardMaterials，由 app.js 记录）。
 * V1.5：电脑端 readFile 可能按文本返回字符串，读入时改为显式 base64 解码，保证拿到原始二进制。
 * V1.6：电脑端跳过异步隐私授权、在点击手势内直接调起文件选择框；企业微信电脑版接口不回调时
 *   给出拖入 / 换端提示，不再卡在「解析中」。
 * 失败分支：取消 E00 静默；体积超限 E02；扩展名不符 E01。
 */
const { AppError } = require('../utils/error');
const logger = require('../utils/logger');

const MAX_SIZE = 10 * 1024 * 1024; // 单文件不超过 10 MB（SDD 1.5）
const EXT_RE = /\.(xlsx|xls)$/i;

/** 手机端企业微信无法读取微信聊天文件时的操作指引（V1.2） */
function showWxWorkFileTip() {
  wx.showModal({
    title: '企业微信暂不支持选择聊天文件',
    content:
      '企业微信小程序无法读取微信聊天中的 Excel 文件。\n请点击右上角「···」→「转发给朋友」发送到微信，在微信中打开本小程序后选择文件，即可完成映射与导出。',
    showCancel: false,
    confirmText: '我知道了'
  });
}

/** 企业微信电脑版无法点击选择本地文件时的替代路径（V1.6） */
function showWxWorkPCFileTip() {
  wx.showModal({
    title: '企业微信电脑版暂不支持点击选择文件',
    content:
      '请任选一种方式添加 Excel：\n1. 把文件直接拖入小程序窗口，按提示选择作为输入文件或输出模板；\n2. 在个人微信电脑版打开本小程序后点击卡片选择；\n3. 在手机微信中打开本小程序，从聊天文件中选择。',
    showCancel: false,
    confirmText: '我知道了'
  });
}

/** 运行时环境：电脑端 / 企业微信（由 app.js 统一识别） */
function runtimeEnv() {
  const app = getApp();
  const globalData = (app && app.globalData) || {};
  return {
    globalData,
    isWxWork: !!globalData.isWxWork,
    isPC: !!globalData.isPC
  };
}

/**
 * 隐私授权：选择文件前完成，说明用途为"读取所选 Excel 的表头以完成映射"（SDD 第 8 章）
 * V1.6：企业微信没有隐私弹窗，接口存在但不回调；企微 1.5 秒、微信 10 秒后兜底放行，避免卡住。
 * @param {number} timeoutMs 0 表示不超时
 */
function ensurePrivacy(timeoutMs) {
  return new Promise((resolve) => {
    if (!wx.requirePrivacyAuthorize) {
      resolve(true); // 低版本跳过授权，直接进入选择文件（表 13）
      return;
    }
    let done = false;
    let timer = null;
    const finish = (ok) => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      resolve(ok);
    };
    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        logger.warn('privacy-timeout');
        finish(true);
      }, timeoutMs);
    }
    wx.requirePrivacyAuthorize({
      success: () => finish(true),
      fail: (err) => {
        const msg = String((err && err.errMsg) || '');
        // 仅用户明确拒绝时拦截；环境未配置隐私协议等环境性失败记录后放行，避免完全不可用
        if (/deny|reject|cancel/i.test(msg)) {
          logger.warn('privacy-denied');
          finish(false);
        } else {
          logger.warn('privacy-skip', { msg });
          finish(true);
        }
      }
    });
  });
}

const PICK_HINT_MS = 20000; // 接口无回调时给出替代路径提示（不结束等待，避免丢掉稍后返回的选择）

/**
 * 打开文件选择框。
 * V1.6：电脑端（尤其企微桌面版）chooseMessageFile 可能既不 success 也不 fail，
 * 这里在 20 秒后给一次非阻塞提示，但继续等待，防止用户已打开对话框却被判定失败。
 */
function chooseMessageFile(isWxWork, isPC) {
  return new Promise((resolve, reject) => {
    let done = false;
    const hint = isPC
      ? setTimeout(() => {
          if (done) return;
          logger.warn('choose-timeout', { wxwork: !!isWxWork });
          if (isWxWork) showWxWorkPCFileTip();
          else wx.showToast({ title: '未打开文件选择框，请重试', icon: 'none', duration: 3000 });
        }, PICK_HINT_MS)
      : null;
    const finish = (fn, arg) => {
      if (done) return;
      done = true;
      clearTimeout(hint);
      fn(arg);
    };
    try {
      wx.chooseMessageFile({
        count: 1,
        type: 'file',
        extension: ['xlsx', 'xls'],
        success: (res) => finish(resolve, (res.tempFiles && res.tempFiles[0]) || null),
        fail: (err) => finish(reject, err)
      });
    } catch (err) {
      finish(reject, err);
    }
  });
}

/** readFile 返回的是否为二进制（ArrayBuffer / TypedArray） */
function isBinaryData(data) {
  if (!data || typeof data === 'string') return false;
  if (typeof ArrayBuffer === 'undefined') return false;
  return data instanceof ArrayBuffer || (typeof ArrayBuffer.isView === 'function' && ArrayBuffer.isView(data));
}

/** 统一转换为 ArrayBuffer */
function toArrayBuffer(data) {
  if (data instanceof ArrayBuffer) return data;
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
}

/** base64 → ArrayBuffer：优先官方接口，缺失或失败时用本地解码兜底 */
function decodeBase64(text) {
  const base64 = String(text || '');
  if (typeof wx.base64ToArrayBuffer === 'function') {
    try {
      return wx.base64ToArrayBuffer(base64);
    } catch (e) {
      logger.warn('base64-decode', { msg: String((e && e.errMsg) || e) });
    }
  }
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = base64.replace(/[^A-Za-z0-9+/=]/g, '');
  const padding = clean.slice(-2) === '==' ? 2 : clean.slice(-1) === '=' ? 1 : 0;
  const bytes = new Uint8Array(Math.floor((clean.length * 3) / 4) - padding);
  let p = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n =
      (chars.indexOf(clean.charAt(i)) << 18) |
      (chars.indexOf(clean.charAt(i + 1)) << 12) |
      ((chars.indexOf(clean.charAt(i + 2)) & 0x3f) << 6) |
      (chars.indexOf(clean.charAt(i + 3)) & 0x3f);
    if (p < bytes.length) bytes[p++] = (n >> 16) & 0xff;
    if (p < bytes.length) bytes[p++] = (n >> 8) & 0xff;
    if (p < bytes.length) bytes[p++] = n & 0xff;
  }
  return bytes.buffer;
}

/** 按 base64 读取并解码为 ArrayBuffer（编码显式指定，避免被当作文本解码） */
function readBase64(filePath) {
  return new Promise((resolve, reject) => {
    wx.getFileSystemManager().readFile({
      filePath,
      encoding: 'base64',
      success: (res) => resolve(decodeBase64(res.data)),
      fail: (err) => reject(err)
    });
  });
}

/**
 * 读入文件二进制。
 * 电脑端（Windows / Mac 微信、开发者工具）未指定 encoding 时可能按 UTF-8 文本返回字符串，
 * xlsx 压缩包字节被破坏后会解析出 "PK□□" 之类的乱码（V1.5 修复），因此电脑端显式按 base64 读取；
 * 手机端保持默认 ArrayBuffer 读取，若仍返回字符串则用 base64 重读兜底。
 */
function readBuffer(filePath) {
  const { isPC } = runtimeEnv();
  if (isPC) return readBase64(filePath);
  return new Promise((resolve, reject) => {
    wx.getFileSystemManager().readFile({
      filePath,
      success: (res) => {
        if (isBinaryData(res.data)) {
          resolve(toArrayBuffer(res.data));
          return;
        }
        logger.warn('readFile-text', { type: typeof res.data });
        readBase64(filePath).then(resolve, reject);
      },
      fail: (err) => reject(err)
    });
  });
}

/**
 * 校验扩展名 / 体积并读入 ArrayBuffer
 * @param {string} filePath 临时文件路径
 * @param {string} name 文件名
 * @param {number} [sizeHint] 已知文件大小
 * @returns {Promise<{name:string, size:number, buffer:ArrayBuffer}>}
 * @throws E01 扩展名 / E02 体积 / E03 读取失败
 */
async function loadFromPath(filePath, name, sizeHint) {
  const fileName = String(name || '');
  const hint = Number(sizeHint) || 0;

  if (!EXT_RE.test(fileName)) {
    logger.warn('E01', { src: 'path', size: hint });
    throw new AppError('E01');
  }
  if (hint > MAX_SIZE) {
    logger.warn('E02', { src: 'path', size: hint });
    throw new AppError('E02');
  }

  let buffer;
  try {
    buffer = await readBuffer(filePath);
  } catch (err) {
    logger.error('E03', { stage: 'readFile', msg: String((err && err.errMsg) || err) });
    throw new AppError('E03');
  }
  const size = (buffer && buffer.byteLength) || hint;
  if (size > MAX_SIZE) {
    logger.warn('E02', { src: 'buffer', size });
    throw new AppError('E02');
  }
  // 读入后立即记录文件名，用于导出默认命名（SDD 4.1）
  return { name: fileName, size, buffer };
}

/**
 * 选择并读取文件
 * 手机端从聊天记录选择；电脑端（个人 / 企业微信）打开本地文件选择框。
 * @param {'input'|'output'} kind 输入文件或输出模板
 * @returns {Promise<{name:string, size:number, buffer:ArrayBuffer}>}
 * @throws E00 取消 / E01 扩展名 / E02 体积 / E03 读取失败
 */
async function pickFile(kind) {
  const { globalData, isWxWork, isPC } = runtimeEnv();
  // 手机端沿用原有能力判断；电脑端始终尝试 chooseMessageFile（打开本地文件选择框）
  if (!isPC && globalData.compat && !globalData.compat.chooseMessageFile) {
    if (isWxWork) {
      // 手机端企业微信不支持 chooseMessageFile，引导转发到微信打开（V1.2）
      showWxWorkFileTip();
    } else {
      wx.showModal({
        title: '微信版本过低',
        content: '当前微信不支持选择聊天文件，请升级微信后重试',
        showCancel: false
      });
    }
    throw new AppError('E00');
  }
  if (isPC && typeof wx.chooseMessageFile !== 'function') {
    // 企微电脑版没有可用的本地文件选择接口，给出拖入 / 换端替代路径（V1.6）
    if (isWxWork) showWxWorkPCFileTip();
    else wx.showToast({ title: '当前微信版本过低，请升级后重试', icon: 'none', duration: 2500 });
    throw new AppError('E00');
  }

  // V1.6：电脑端必须在点击手势内直接调起文件选择框。
  // 若先 await 隐私授权，手势上下文丢失，企微 / 微信窗口不会弹出原生对话框，表现为一直加载。
  if (!isPC) {
    const granted = await ensurePrivacy(isWxWork ? 1500 : 10000);
    if (!granted) {
      wx.showToast({ title: '未完成隐私授权，无法选择文件', icon: 'none' });
      throw new AppError('E00');
    }
  }

  let file;
  try {
    file = await chooseMessageFile(isWxWork, isPC);
  } catch (err) {
    const msg = String((err && err.errMsg) || err);
    logger.warn('choose-fail', { msg, wxwork: isWxWork, pc: isPC });
    // 用户主动取消：静默返回（E00）
    if (/cancel/i.test(msg)) throw new AppError('E00');
    // 电脑端：无法打开本地文件选择框
    if (isPC) {
      if (isWxWork) showWxWorkPCFileTip();
      else wx.showToast({ title: '无法打开本地文件选择框，请升级微信后重试', icon: 'none', duration: 2500 });
      throw new AppError('E00');
    }
    // 手机端企业微信：接口存在但调用失败（部分版本不支持），给出替代路径
    if (isWxWork) {
      showWxWorkFileTip();
      throw new AppError('E00');
    }
    // 隐私拦截 / 权限问题：给出可操作的指引，避免"一闪而过"无任何反馈
    if (/privacy|auth|permission|scope/i.test(msg)) {
      wx.showModal({
        title: '无法打开聊天文件',
        content:
          '可能原因：\n1. 小程序后台未配置《用户隐私保护指引》（需声明"选取的文件"），游客模式无法配置；\n2. "真机调试"模式下部分能力受限。\n建议：配置隐私指引后，用工具栏"预览"扫码在手机微信中测试。',
        showCancel: false
      });
      throw new AppError('E00');
    }
    // 其他失败：提示换预览方式重试
    wx.showToast({ title: '无法打开文件选择器，请用"预览"在真机上重试', icon: 'none', duration: 2500 });
    throw new AppError('E00');
  }
  if (!file) throw new AppError('E00');

  return loadFromPath(file.path, file.name, file.size);
}

/**
 * 读取电脑端拖入小程序的文件（scene 1173 / forwardMaterials）
 * @param {{path:string, name?:string, size?:number}} material 框架携带的文件信息
 * @returns {Promise<{name:string, size:number, buffer:ArrayBuffer}>}
 */
async function loadDropped(material) {
  const path = String((material && material.path) || '');
  const fallbackName = path.split(/[\\/]/).pop() || '';
  const name = String((material && material.name) || fallbackName);
  if (!path) {
    logger.error('E03', { stage: 'drop', msg: 'empty path' });
    throw new AppError('E03');
  }
  return loadFromPath(path, name, Number(material && material.size) || 0);
}

module.exports = { pickFile, loadDropped, MAX_SIZE };
