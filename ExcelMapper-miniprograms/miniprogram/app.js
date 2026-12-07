// app.js —— 全局入口：能力检测与兼容标记（SDD 第 7 章 兼容性与降级）
const logger = require('./utils/logger');
const store = require('./utils/store');
const { compareVersion } = require('./utils/format');

App({
  onLaunch(options) {
    logger.info('launch', { ts: Date.now() });
    this.checkCompat();
    // 电脑端微信支持把本地 Excel 拖入小程序打开（scene 1173，基础库 ≥3.7.6）：
    // 框架会 reLaunch 到 app.json supportedMaterials 声明的页面，启动参数里携带 forwardMaterials。
    this.captureDropped(options);
    // 模板分享卡片进入（个人微信手机/电脑端、企业微信电脑端均通过同一 query 传参）
    this.captureShared(options);
  },

  onShow(options) {
    // 小程序在后台时打开新的分享卡片，热启动参数在此补齐
    this.captureShared(options);
  },

  onHide() {
    // 退到后台时把未落盘的映射草稿刷入 Storage（SDD 2.5 主流程第 4 步）
    store.flushDraft();
  },

  onThemeChange() {
    // 深浅色切换由 CSS 变量与 theme.json 自动接管，这里仅作记录
    logger.info('theme-change');
  },

  checkCompat() {
    const base = wx.getAppBaseInfo ? wx.getAppBaseInfo() : {};
    const sdk = (base && base.SDKVersion) || '0.0.0';
    // 企业微信运行环境：environment 为 wxwork（部分基础库仅在 getSystemInfoSync 返回）
    let sys = {};
    try {
      sys = wx.getSystemInfoSync ? wx.getSystemInfoSync() : {};
    } catch (e) {
      sys = {};
    }
    const environment = (sys && sys.environment) || '';
    const isWxWork =
      environment === 'wxwork' || /enterprisewechat/i.test((base && base.host) || (sys && sys.host) || '');
    // 电脑端微信（个人 / 企业微信 Windows、Mac）与开发者工具：添加文件改为选择本地 Excel
    let platform = '';
    try {
      const device = wx.getDeviceInfo ? wx.getDeviceInfo() : sys;
      platform = String((device && device.platform) || (sys && sys.platform) || '').toLowerCase();
    } catch (e) {
      platform = '';
    }
    const isPC = platform === 'windows' || platform === 'mac' || platform === 'devtools';
    this.globalData.sdkVersion = sdk;
    this.globalData.environment = environment;
    this.globalData.isWxWork = isWxWork;
    this.globalData.platform = platform;
    this.globalData.isPC = isPC;
    this.globalData.compat = {
      // wx.chooseMessageFile 需 2.0.0，低于该版本页面禁用"选择文件"（表 13）
      chooseMessageFile: wx.canIUse('chooseMessageFile') && compareVersion(sdk, '2.0.0') >= 0,
      // shareFileMessage 需 2.11.0，不支持时提示手动转发
      shareFileMessage: !!wx.shareFileMessage && compareVersion(sdk, '2.11.0') >= 0,
      // 分享到朋友圈需 2.11.3；企业微信无朋友圈入口
      timelineShare: !isWxWork && compareVersion(sdk, '2.11.3') >= 0,
      // 分包预下载需 2.3.0，不支持时按需下载
      preloadRule: compareVersion(sdk, '2.3.0') >= 0,
      // 分包异步化（require.async 加载表格引擎）需 2.17.3
      requireAsync: compareVersion(sdk, '2.17.3') >= 0,
      // 隐私授权需 2.32.3，低版本跳过授权直接选择文件
      privacy: !!wx.requirePrivacyAuthorize
    };
    logger.info('compat', this.globalData.compat);
  },

  /** 记录电脑端拖入的文件，由首页消费（避免在 onShow 中重复触发） */
  captureDropped(options) {
    let opts = options || {};
    // onLaunch 部分基础库未透传 forwardMaterials 时，从启动参数兜底读取
    if (!(opts.forwardMaterials && opts.forwardMaterials.length) && wx.getLaunchOptionsSync) {
      try {
        const sync = wx.getLaunchOptionsSync() || {};
        if (sync.forwardMaterials && sync.forwardMaterials.length) opts = sync;
      } catch (e) {
        /* 忽略读取失败 */
      }
    }
    const scene = Number(opts.scene);
    const list = opts.forwardMaterials || [];
    if (scene !== 1173 || !list.length) return;
    const material = list[0] || {};
    this.globalData.pendingDropped = {
      path: material.path || '',
      name: material.name || '',
      size: Number(material.size) || 0
    };
    logger.info('drop-material', { size: this.globalData.pendingDropped.size });
  },

  /** 记录模板分享参数，由首页消费；同一编码（lastSharedCode）不重复触发 */
  captureShared(options) {
    let opts = options || {};
    let code = opts.query && opts.query.tpl;
    if (!code && wx.getLaunchOptionsSync) {
      try {
        const sync = wx.getLaunchOptionsSync() || {};
        code = sync.query && sync.query.tpl;
      } catch (e) {
        /* 忽略读取失败 */
      }
    }
    if (!code || code === this.globalData.lastSharedCode) return;
    this.globalData.pendingShareCode = code;
    logger.info('share-template-captured', { scene: Number(opts.scene) || 0 });
  },

  globalData: {
    sdkVersion: '',
    environment: '',
    isWxWork: false,
    platform: '',
    isPC: false,
    pendingDropped: null,
    pendingShareCode: '',
    lastSharedCode: '',
    compat: {
      chooseMessageFile: true,
      shareFileMessage: false,
      timelineShare: false,
      preloadRule: false,
      requireAsync: false,
      privacy: false
    }
  }
});
