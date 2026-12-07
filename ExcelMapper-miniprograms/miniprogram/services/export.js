/**
 * services/export.js —— 导出与打开（SDD 4.5 / 4.6）
 * 写入 USER_DATA_PATH/export/汇总结果_YYYYMMDD.xlsx，重名追加序号；
 * 写完校验文件大小 > 0；目录内保留最近 3 份。
 * open：openDocument(showMenu) 失败（E10）降级 shareFileMessage，再失败提示手动转发。
 * 企业微信（环境 wxwork）不支持 shareFileMessage，改为引导打开文件后转发（V1.2）。
 */
const { AppError } = require('../utils/error');
const logger = require('../utils/logger');
const mapper = require('../domain/mapper');
const writer = require('../domain/writer');
const store = require('../utils/store');
const { formatDayStamp, formatDateTime } = require('../utils/format');

const KEEP_COUNT = 3; // 保留最近 3 份

function fsm() {
  return wx.getFileSystemManager();
}

/** 是否运行在企业微信（V1.2） */
function inWxWork() {
  try {
    const app = getApp();
    return !!(app && app.globalData && app.globalData.isWxWork);
  } catch (e) {
    return false;
  }
}

function baseDir() {
  return wx.env.USER_DATA_PATH + '/export';
}

function ensureDir() {
  const dir = baseDir();
  return new Promise((resolve) => {
    fsm().access({
      path: dir,
      success: () => resolve(true),
      fail: () =>
        fsm().mkdir({
          dirPath: dir,
          recursive: true,
          complete: () => resolve(true)
        })
    });
  });
}

function exists(path) {
  try {
    fsm().accessSync(path);
    return true;
  } catch (e) {
    return false;
  }
}

/** 重名时追加序号：汇总结果_YYYYMMDD(2).xlsx */
function uniquePath(name) {
  let path = baseDir() + '/' + name;
  let i = 2;
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  while (exists(path)) {
    path = baseDir() + '/' + stem + '(' + i + ')' + ext;
    i++;
  }
  return path;
}

function writeFile(path, buffer) {
  return new Promise((resolve, reject) => {
    fsm().writeFile({
      filePath: path,
      data: buffer,
      encoding: 'binary',
      success: () => resolve(path),
      fail: (err) => reject(err)
    });
  });
}

function statSize(path) {
  return new Promise((resolve) => {
    fsm().stat({
      path,
      success: (res) => resolve(res.stats ? res.stats.size : res.size || 0),
      fail: () => resolve(0)
    });
  });
}

function removeQuiet(path) {
  try {
    fsm().unlink({ path, fail: () => {} });
  } catch (e) {
    /* 忽略清理失败 */
  }
}

/** 目录内保留最近 3 份，超出按修改时间删除最旧（SDD 4.5） */
function prune() {
  fsm().readdir({
    dirPath: baseDir(),
    success: (res) => {
      const names = (res.files || []).filter((n) => /\.xlsx$/i.test(n));
      const stats = [];
      let done = 0;
      if (!names.length) return;
      names.forEach((n) => {
        const p = baseDir() + '/' + n;
        fsm().stat({
          path: p,
          success: (s) => {
            stats.push({ path: p, mtime: (s.stats && s.stats.lastModifiedTime) || (s.stats && s.stats.lastAccessTime) || 0 });
          },
          complete: () => {
            done++;
            if (done === names.length) {
              stats.sort((a, b) => b.mtime - a.mtime);
              stats.slice(KEEP_COUNT).forEach((f) => removeQuiet(f.path));
            }
          }
        });
      });
    },
    fail: () => {}
  });
}

function save(buffer, name) {
  return ensureDir()
    .then(() => {
      const path = uniquePath(name);
      return writeFile(path, buffer);
    })
    .then(async (path) => {
      const size = await statSize(path);
      if (!size) {
        removeQuiet(path); // 写入失败删除临时文件（表 14 E09）
        logger.error('E09', { stage: 'verify', size });
        throw new AppError('E09');
      }
      logger.info('export-saved', { size });
      prune();
      return path;
    })
    .catch((err) => {
      if (err instanceof AppError) throw err;
      logger.error('E09', { stage: 'save', msg: String((err && err.errMsg) || err) });
      throw new AppError('E09');
    });
}

/**
 * 完整导出：映射 → xlsx 组装（含"分享说明"页）→ 写入 → 清空草稿标记
 * @param {Object} session 会话
 * @param {Object} [opts] { fileName: 导出文件名（缺省 汇总结果_YYYYMMDD.xlsx）, shareBy: 分享人昵称 }
 * @returns {Promise<{filePath:string, rows:number, cols:number}>}
 */
async function run(session, opts = {}) {
  const aoa = mapper.build(session);
  const meta = {
    shareBy: opts.shareBy || '',
    generatedAt: formatDateTime(Date.now()),
    rows: aoa.length - 1,
    cols: aoa[0].length,
    unmatched: mapper.unmatchedNames(session)
  };
  const buffer = await writer.toBuffer(aoa, { meta });
  const name = (opts && opts.fileName) || '汇总结果_' + formatDayStamp(new Date()) + '.xlsx';
  const filePath = await save(buffer, name);
  // 成功后清空草稿标记，避免下次误恢复旧草稿（SDD 4.6）
  store.clearDraft();
  return { filePath, rows: meta.rows, cols: meta.cols };
}

/**
 * 打开导出文件；失败（E10）降级 shareFileMessage；均失败提示手动转发（SDD 4.6）
 * @returns {Promise<boolean>} 是否已打开或转发
 */
function open(filePath) {
  return new Promise((resolve) => {
    const toastManual = () => {
      wx.showToast({ title: '可将文件转发到聊天中查看', icon: 'none', duration: 2500 });
      resolve(false);
    };
    const fallbackShare = () => {
      logger.warn('E10', { stage: 'openDocument' });
      // 企业微信不支持 shareFileMessage，直接提示手动转发（V1.2）
      if (inWxWork() || !wx.shareFileMessage) {
        wx.showToast({ title: '请手动转发导出文件', icon: 'none', duration: 2500 });
        resolve(false);
        return;
      }
      wx.shareFileMessage({
        filePath,
        fileName: filePath.split('/').pop(),
        success: () => resolve(true),
        fail: toastManual
      });
    };
    const opts = {
      filePath,
      fileType: 'xlsx',
      success: () => resolve(true),
      fail: fallbackShare
    };
    // 不支持 showMenu（<2.9.0）时仍可打开但不可转发（表 13）
    if (wx.canIUse('openDocument.showMenu')) opts.showMenu = true;
    wx.openDocument(opts);
  });
}

/**
 * 分享导出文件到微信聊天（好友 / 文件传输助手）。
 * displayFileName：聊天卡片上展示的文件名，可组成"昵称分享_原名"作为分享说明；
 * 小程序无法直接调用手机蓝牙传输文件（仅开放低功耗蓝牙，无经典蓝牙 OPP 文件通道）；
 * 需蓝牙交付时：先分享到聊天 → 在聊天中打开文件"保存到手机" → 再用系统分享菜单选蓝牙。
 * @param {string} filePath 导出文件路径
 * @param {string} [displayFileName] 聊天中展示的文件名（缺省用本地文件名）
 * @returns {Promise<boolean>} 是否分享成功
 */
function share(filePath, displayFileName) {
  return new Promise((resolve) => {
    // 企业微信不支持 wx.shareFileMessage：引导在微信中打开后分享（V1.2）
    if (inWxWork()) {
      wx.showToast({
        title: '企业微信暂不支持直接分享文件，请在微信中打开后分享',
        icon: 'none',
        duration: 2800
      });
      resolve(false);
      return;
    }
    if (!wx.shareFileMessage) {
      wx.showToast({ title: '当前微信不支持直接分享，请在文档预览中转发', icon: 'none', duration: 2500 });
      resolve(false);
      return;
    }
    wx.shareFileMessage({
      filePath,
      fileName: displayFileName || filePath.split('/').pop(),
      success: () => resolve(true),
      fail: (err) => {
        const msg = String((err && err.errMsg) || '');
        if (/cancel/i.test(msg)) return resolve(false); // 用户取消分享，静默
        logger.warn('share-fail', { msg });
        wx.showToast({ title: '分享失败，可在文档预览中转发', icon: 'none', duration: 2500 });
        resolve(false);
      }
    });
  });
}

module.exports = { run, save, open, share };
