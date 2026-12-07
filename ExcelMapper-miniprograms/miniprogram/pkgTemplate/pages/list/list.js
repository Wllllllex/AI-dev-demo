/**
 * pkgTemplate/pages/list —— 模板库列表（UI-A6）
 * mode=apply：点卡片整套套用到当前会话；mode=manage：进入详情。
 * 左滑删除 + 5 秒内撤销（IT-08）；右上角切换"最近使用 / 创建时间"排序；
 * 已保存 X / 50；损坏模板跳过并提示（E08）。
 */
const templateService = require('../../../services/template');
const store = require('../../../utils/store');
const logger = require('../../../utils/logger');
const { formatMonthDay, truncate } = require('../../../utils/format');
const share = require('../../../utils/share');

const UNDO_SECONDS = 5;

Page({
  data: {
    mode: 'manage', // apply | manage
    sortKey: 'used', // used | created
    sortLabel: '最近使用',
    templates: [], // { id, name, columnCount, usedText, open }
    savedCount: 0,
    limit: 50,
    pending: null, // { id, name, remain }
    empty: false
  },

  onLoad(options) {
    this._backup = null; // { position, indexEntry }
    this.setData({ mode: options && options.mode === 'apply' ? 'apply' : 'manage' });
    this.reload(false);
  },

  onUnload() {
    // 离开页面时未撤销的删除立即落盘
    this.commitPending();
  },

  reload(showSkipped) {
    const { templates, skipped } = templateService.list();
    if (skipped > 0 && showSkipped) {
      wx.showToast({ title: '部分模板数据异常，已跳过 ' + skipped + ' 个', icon: 'none' });
    }
    this.setData({ templates: this.toView(templates), savedCount: templates.length, empty: !templates.length, limit: templateService.LIMIT });
  },

  toView(list) {
    return list.map((e) => {
      const code = this.ensureShareCode(e.id);
      return {
        id: e.id,
        name: e.name,
        columnCount: e.columnCount,
        usedText: e.usedAt ? formatMonthDay(e.usedAt) + '使用' : '未使用',
        open: false,
        shareable: !!code && code.length <= share.MAX_TEMPLATE_CODE
      };
    });
  },

  /** 模板分享编码（按 id 缓存，列表渲染时判断是否可分享） */
  ensureShareCode(id) {
    if (!this._shareCodes) this._shareCodes = {};
    if (this._shareCodes[id] === undefined) {
      const tpl = templateService.getSafe(id);
      this._shareCodes[id] = tpl ? share.encodeTemplate(tpl) : '';
    }
    return this._shareCodes[id];
  },

  toggleSort() {
    const key = this.data.sortKey === 'used' ? 'created' : 'used';
    const { templates } = templateService.list();
    templates.sort((a, b) =>
      key === 'used' ? (b.usedAt || 0) - (a.usedAt || 0) : (b.createdAt || 0) - (a.createdAt || 0)
    );
    this.setData({
      sortKey: key,
      sortLabel: key === 'used' ? '最近使用' : '创建时间',
      templates: this.toView(templates)
    });
  },

  /* ---------- 左滑删除（IT-08：删除后 5 秒内可撤销） ---------- */

  onTouchStart(e) {
    this._sx = e.touches[0].clientX;
    this._sy = e.touches[0].clientY;
    this._dx = 0;
  },

  onTouchMove(e) {
    const dx = e.touches[0].clientX - this._sx;
    const dy = e.touches[0].clientY - this._sy;
    if (Math.abs(dx) > Math.abs(dy)) this._dx = dx;
  },

  onTouchEnd(e) {
    const id = e.currentTarget.dataset.id;
    const idx = this.data.templates.findIndex((t) => t.id === id);
    if (idx < 0) return;
    const isOpen = this.data.templates[idx].open;
    let open = false;
    if (!isOpen && this._dx < -40) open = true;
    else if (isOpen && this._dx > 40) open = false;
    else return;
    this.setData({ ['templates[' + idx + '].open']: open });
  },

  onDelete(e) {
    const id = e.currentTarget.dataset.id;
    const idx = this.data.templates.findIndex((t) => t.id === id);
    if (idx < 0 || this.data.pending) return;
    const item = this.data.templates[idx];
    const indexEntry = templateService.list().templates.find((t) => t.id === id);
    this._backup = { position: idx, indexEntry };
    this.setData({ ['templates[' + idx + '].open']: false });
    this.setData({
      templates: this.data.templates.filter((t) => t.id !== id),
      savedCount: this.data.savedCount - 1,
      empty: this.data.templates.length - 1 <= 0,
      pending: { id, name: item.name, remain: UNDO_SECONDS }
    });
    this.clearTimer();
    this._timer = setInterval(() => {
      const p = this.data.pending;
      if (!p) return this.clearTimer();
      if (p.remain <= 1) {
        this.commitPending();
        return;
      }
      this.setData({ 'pending.remain': p.remain - 1 });
    }, 1000);
  },

  clearTimer() {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  },

  /** 撤销时间耗尽：真正从存储删除（先删索引、后删明细） */
  commitPending() {
    this.clearTimer();
    const p = this.data.pending;
    if (!p) return;
    templateService.remove(p.id);
    this._backup = null;
    this.setData({ pending: null });
    logger.info('tpl-deleted', { id: p.id });
  },

  onUndo() {
    this.clearTimer();
    const p = this.data.pending;
    const backup = this._backup;
    if (!p || !backup || !backup.indexEntry) {
      this.setData({ pending: null });
      return;
    }
    const templates = this.data.templates.slice();
    const pos = Math.min(backup.position, templates.length);
    const code = this.ensureShareCode(backup.indexEntry.id);
    templates.splice(pos, 0, {
      id: backup.indexEntry.id,
      name: backup.indexEntry.name,
      columnCount: backup.indexEntry.columnCount,
      usedText: backup.indexEntry.usedAt ? formatMonthDay(backup.indexEntry.usedAt) + '使用' : '未使用',
      open: false,
      shareable: !!code && code.length <= share.MAX_TEMPLATE_CODE
    });
    this._backup = null;
    this.setData({ pending: null, templates, savedCount: templates.length, empty: !templates.length });
  },

  /* ---------- 卡片点击 ---------- */

  onCardTap(e) {
    const id = e.currentTarget.dataset.id;
    const idx = this.data.templates.findIndex((t) => t.id === id);
    if (idx < 0) return;
    if (this.data.templates[idx].open) {
      this.setData({ ['templates[' + idx + '].open']: false });
      return;
    }
    if (this.data.mode === 'apply') {
      this.applyTemplate(id);
    } else {
      wx.navigateTo({ url: '/pkgTemplate/pages/detail/detail?id=' + id });
    }
  },

  /** 套用模板：整套替换输出表头与映射（templateapply） */
  applyTemplate(id) {
    const tpl = templateService.getSafe(id);
    if (!tpl) {
      wx.showToast({ title: '部分模板数据异常，已跳过 1 个', icon: 'none' });
      this.reload(true);
      return;
    }
    store.applyTemplate(tpl);
    templateService.touch(id);
    wx.showToast({ title: '已套用「' + truncate(tpl.name, 8) + '」', icon: 'none' });
    setTimeout(() => {
      wx.navigateBack({
        fail: () => wx.reLaunch({ url: '/pages/index/index' })
      });
    }, 500);
  },

  goBack() {
    wx.navigateBack({ fail: () => wx.reLaunch({ url: '/pages/index/index' }) });
  },

  /** 点击卡片内的「分享」按钮时命中（from=button），其余入口保持 V1.2 的统一分享 */
  onShareAppMessage(res) {
    if (res && res.from === 'button') {
      const id = res.target && res.target.dataset ? res.target.dataset.id : '';
      const tpl = id ? templateService.getSafe(id) : null;
      const cfg = tpl ? share.templateMessage(tpl) : null;
      if (cfg) return cfg;
    }
    return share.appMessage();
  },

  /** 分享按钮的点击兜底：阻止冒泡到卡片（实际分享由 open-type=share 完成） */
  onShareTap() {},

  /** 模板过大（如匹配关联项很多）时无法编码进分享路径 */
  onShareBlocked() {
    wx.showToast({ title: '模板内容较大，暂不支持分享', icon: 'none' });
  },

  /** 右上角菜单「分享到朋友圈」（V1.2） */
  onShareTimeline() {
    return share.timeline();
  }
});
