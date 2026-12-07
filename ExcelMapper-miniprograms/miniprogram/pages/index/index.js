/**
 * pages/index —— 文件页（SDD 2.5 主流程第 1、2 步，UI-A1）
 * 选择输入文件并解析（AoA + 表头 + 示例值入 session）；选择输出模板（只解析首行）；
 * 或从模板库整套套用。点击"开始映射"进入映射页。
 */
const store = require('../../utils/store');
const fileService = require('../../services/file');
const templateService = require('../../services/template');
const parser = require('../../domain/parser');
const recommender = require('../../domain/recommender');
const { isCancel } = require('../../utils/error');
const logger = require('../../utils/logger');
const { baseName, truncate } = require('../../utils/format');
const { VERSION, BUILD_DATE } = require('../../utils/version');
const share = require('../../utils/share');

Page({
  data: {
    version: `${VERSION}_${BUILD_DATE}`, // 首页标题下方展示的版本号+日期（utils/version.js 单一来源）
    inputFile: null, // { name, rows, cols }
    output: null, // { name, cols }
    canStart: false,
    parsing: false,
    isDevtools: false, // 开发者工具模拟器无法访问微信聊天记录，文案需相应调整
    isPC: false, // 电脑端微信（个人 / 企业微信）：选择本地 Excel，或拖入文件
    isWxWorkPC: false, // 企业微信电脑版：窗口标题栏已显示页面名，且不支持点击选择本地文件
    gridIn: [], // 输入卡片的 CSS 迷你表格装饰
    gridOut: []
  },

  onLoad(options) {
    let platform = '';
    try {
      const info = wx.getDeviceInfo ? wx.getDeviceInfo() : wx.getSystemInfoSync();
      platform = info.platform || '';
    } catch (e) {
      platform = '';
    }
    const app = getApp();
    const globalData = (app && app.globalData) || {};
    const isPC =
      typeof globalData.isPC === 'boolean'
        ? globalData.isPC
        : platform === 'windows' || platform === 'mac' || platform === 'devtools';
    this.setData({
      gridIn: this.buildGrid([1, 8]),
      gridOut: this.buildGrid([2, 9]),
      isDevtools: platform === 'devtools',
      isPC,
      isWxWorkPC: isPC && !!globalData.isWxWork
    });
    // 分享卡片冷启动：query 直接带模板编码（手机微信 / 电脑微信 / 企业微信一致）
    const code = options && options.tpl;
    if (code) this.handleSharedTemplate(code);
  },

  onShow() {
    this.syncView();
    this.consumeDropped();
    // 热启动兜底：App.onShow 捕获到的分享参数
    const app = getApp();
    const globalData = (app && app.globalData) || {};
    if (globalData.pendingShareCode) this.handleSharedTemplate(globalData.pendingShareCode);
    // 输出模板被替换或改套其他模板后，分享模板的按表头重绑不再适用
    if (this._sharedTemplate && this._sharedTemplate.id && store.snapshot().templateId !== this._sharedTemplate.id) {
      this._sharedTemplate = null;
    }
  },

  /** CSS 迷你表格：15 格中若干格带彩色圆点 */
  buildGrid(dots) {
    const cells = [];
    for (let i = 0; i < 15; i++) {
      const dotIdx = dots.indexOf(i);
      cells.push(dotIdx === 0 ? 'dot-b' : dotIdx === 1 ? 'dot-y' : '');
    }
    return cells;
  },

  syncView() {
    const s = store.snapshot();
    this.setData({
      inputFile: s.inputFile
        ? { name: s.inputFile.name, rows: s.inputFile.rows, cols: s.inputFile.cols }
        : null,
      output: s.outputHeaders.length
        ? { name: s.outputName || '输出模板', cols: s.outputHeaders.length }
        : null,
      canStart: store.hasInput() && store.hasOutput()
    });
  },

  /** 解析并写入会话：input → AoA / 表头 / 示例值；output → 输出表头 */
  async applyFile(kind, f) {
    if (kind === 'output') {
      const parsed = await parser.parse(f.buffer, { headerOnly: true });
      store.applyOutput(parsed.headers, baseName(f.name));
      this._sharedTemplate = null; // 输出模板已被替换，不再按分享模板重绑
      logger.info('output-parsed', { cols: parsed.cols });
      return '已读取 ' + parsed.cols + ' 列';
    }
    const parsed = await parser.parse(f.buffer, { headerRows: 1, sampleLimit: 20 });
    store.applyInput({
      name: f.name,
      size: f.size,
      rows: parsed.rows,
      cols: parsed.cols,
      headers: parsed.headers,
      samples: parsed.samples,
      aoa: parsed.aoa
    });
    // 分享模板在未选输入文件时套用，选好文件后按原输入表头名重新对齐绑定
    this.rebindSharedTemplate(parsed.headers);
    logger.info('input-parsed', { rows: parsed.rows, cols: parsed.cols });
    return '已读取 ' + parsed.rows + ' 行';
  },

  /**
   * 统一流程：读取 → loading → 解析 → 提示（选择文件与拖入文件共用）
   * V1.6：先打开文件选择框，拿到文件后再显示「解析中」。
   * 电脑端如果先弹 loading 遮罩，企微 / 微信窗口的原生文件对话框可能无法打开，
   * 且接口不回调时会一直停留在「解析中」。
   */
  async ingest(kind, load) {
    if (this.data.parsing) return;
    this.setData({ parsing: true });
    let loading = false;
    try {
      const f = await load();
      wx.showLoading({ title: '解析中…', mask: true });
      loading = true;
      const tip = await this.applyFile(kind, f);
      wx.hideLoading();
      loading = false;
      wx.showToast({ title: tip, icon: 'success' });
    } catch (e) {
      if (loading) {
        wx.hideLoading();
        loading = false;
      }
      if (isCancel(e)) return;
      wx.showToast({ title: e.message || '读取失败', icon: 'none' });
      logger.error(e.code || 'unknown', null);
    } finally {
      if (loading) wx.hideLoading();
      this.setData({ parsing: false });
      this.syncView();
    }
  },

  /** 选择输入文件（SDD 2.5 第 1 步）；电脑端打开本地文件选择框 */
  pickInput() {
    return this.ingest('input', () => fileService.pickFile('input'));
  },

  /** 选择输出模板（SDD 2.5 第 2 步）；电脑端打开本地文件选择框 */
  pickOutput() {
    return this.ingest('output', () => fileService.pickFile('output'));
  },

  /** 电脑端拖入文件：询问作为输入文件还是输出模板后直接读取 */
  consumeDropped() {
    const app = getApp();
    const globalData = (app && app.globalData) || {};
    const pending = globalData.pendingDropped;
    if (!pending) return;
    globalData.pendingDropped = null;
    wx.showActionSheet({
      alertText: '已拖入「' + (pending.name || 'Excel 文件') + '」，请选择用途',
      itemList: ['作为输入文件', '作为输出模板'],
      success: (res) => {
        const kind = res.tapIndex === 1 ? 'output' : 'input';
        this.ingest(kind, () => fileService.loadDropped(pending));
      },
      fail: () => {}
    });
  },

  /**
   * 处理模板分享卡片进入：解码 → 自动录入模板库 → 直接套用匹配规则。
   * 只依赖启动 query 参数，个人微信手机端、个人微信电脑端、企业微信电脑端行为一致。
   */
  handleSharedTemplate(code) {
    if (!code || code === this._handledShareCode) return;
    this._handledShareCode = code;
    const app = getApp();
    if (app && app.globalData) {
      app.globalData.pendingShareCode = '';
      app.globalData.lastSharedCode = code;
    }
    const tpl = share.decodeTemplate(code);
    if (!tpl) {
      wx.showToast({ title: '模板分享链接无效或已损坏', icon: 'none' });
      logger.warn('tpl-share-invalid');
      return;
    }
    let result;
    try {
      result = templateService.importShared(tpl);
    } catch (e) {
      wx.showToast({ title: e.message || '模板导入失败', icon: 'none' });
      logger.error(e.code || 'tpl-share-import', null);
      return;
    }
    const t = result.template;
    store.applyTemplate(t);
    this._sharedTemplate = t;
    // 已有输入文件（如热启动时）立即按表头名对齐，避免列顺序不同导致错位
    if (store.hasInput()) this.rebindSharedTemplate(store.snapshot().inputFile.headers);
    this.syncView();
    let tip;
    if (result.full) tip = '模板库已满，已临时套用「' + truncate(t.name, 8) + '」';
    else if (result.created) tip = '已导入并套用模板「' + truncate(t.name, 8) + '」';
    else tip = '已套用模板「' + truncate(t.name, 8) + '」';
    wx.showToast({ title: tip, icon: 'none', duration: 2500 });
    logger.info('tpl-share-applied', { created: !!result.created });
  },

  /** 分享模板先于输入文件套用：按模板记录的原输入表头名重新对齐到当前文件列 */
  rebindSharedTemplate(headers) {
    const tpl = this._sharedTemplate;
    if (!tpl || !Array.isArray(tpl.inHeaders) || !tpl.inHeaders.length) return;
    const pos = {};
    headers.forEach((h, i) => {
      const key = recommender.normalize(h);
      if (key && pos[key] === undefined) pos[key] = i;
    });
    const s = store.snapshot();
    let changed = 0;
    s.mappings.forEach((cur, i) => {
      const src = tpl.mappings[i];
      if (!src || (src.kind !== 'map' && src.kind !== 'link')) return;
      const fromIdx = src.kind === 'map' ? src.source : src.declared;
      if (fromIdx === null || fromIdx === undefined || tpl.inHeaders[fromIdx] === undefined) return;
      const key = recommender.normalize(tpl.inHeaders[fromIdx]);
      if (!key || pos[key] === undefined) return;
      const target = pos[key];
      if (src.kind === 'map') {
        store.patch(i, {
          kind: 'map',
          source: target,
          value: '',
          declared: null,
          entries: [],
          conv: src.conv ? { op: src.conv.op, v: src.conv.v } : null
        });
        changed++;
      } else {
        store.patch(i, {
          kind: 'link',
          source: null,
          value: '',
          declared: target,
          entries: src.entries,
          conv: null
        });
        changed++;
      }
    });
    if (changed) logger.info('tpl-share-rebound', { columns: changed });
  },

  goTemplates() {
    wx.navigateTo({ url: '/pkgTemplate/pages/list/list?mode=apply' });
  },

  goHelp() {
    wx.navigateTo({ url: '/pkgHelp/pages/help/help' });
  },

  startMap() {
    if (!store.hasInput()) {
      wx.showToast({ title: '请先选择输入文件', icon: 'none' });
      return;
    }
    if (!store.hasOutput()) {
      wx.showToast({ title: '请先选择输出模板', icon: 'none' });
      return;
    }
    wx.navigateTo({ url: '/pages/mapping/mapping' });
  },

  /** 右上角菜单「转发给朋友」（V1.2） */
  onShareAppMessage() {
    return share.appMessage();
  },

  /** 右上角菜单「分享到朋友圈」（V1.2，基础库 ≥2.11.3） */
  onShareTimeline() {
    return share.timeline();
  }
});
