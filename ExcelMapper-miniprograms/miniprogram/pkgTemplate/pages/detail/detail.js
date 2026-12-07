/**
 * pkgTemplate/pages/detail —— 模板详情
 * 展示基本信息、逐列绑定说明与输入表头快照（只读）；
 * 支持套用此模板 / 重命名 / 删除。
 */
const templateService = require('../../../services/template');
const store = require('../../../utils/store');
const { formatDateTime } = require('../../../utils/format');
const { truncate } = require('../../../utils/format');
const share = require('../../../utils/share');

Page({
  data: {
    id: '',
    name: '',
    columnCount: 0,
    createdText: '',
    usedText: '',
    bindings: [], // { no, name, desc, warn }
    inHeaders: []
  },

  onLoad(options) {
    const id = (options && options.id) || '';
    const tpl = templateService.getSafe(id);
    if (!tpl) {
      wx.showToast({ title: '模板数据异常，已跳过 1 个', icon: 'none' });
      setTimeout(() => wx.navigateBack({ fail: () => wx.reLaunch({ url: '/pages/index/index' }) }), 600);
      return;
    }
    this._id = id;
    this.setData(this.buildView(tpl));
  },

  buildView(tpl) {
    const bindings = tpl.outHeaders.map((h, i) => {
      const m = tpl.mappings[i] || {};
      let desc = '未绑定';
      let warn = true;
      switch (m.kind) {
        case 'map': {
          const nm = tpl.inHeaders[m.source];
          desc = '← ' + (nm !== undefined && nm !== null ? nm : '第 ' + ((m.source || 0) + 1) + ' 列');
          // 折算模板：标注运算规则，与普通绑定模板区分
          if (m.conv && m.conv.op) {
            const sym = { '+': '+', '-': '−', '*': '×', '/': '÷' }[m.conv.op] || m.conv.op;
            desc += '（折算 ' + sym + m.conv.v + '）';
          }
          warn = false;
          break;
        }
        case 'fixed':
          desc = '固定值：' + truncate(m.value || '（空）', 12);
          warn = false;
          break;
        case 'seq':
          desc = '自动生成 1—N';
          warn = false;
          break;
        case 'link': {
          const nm = tpl.inHeaders[m.declared];
          desc = '关联声明列：' + (nm !== undefined && nm !== null ? nm : '第 ' + ((m.declared || 0) + 1) + ' 列') + '（' + (m.entries || []).length + ' 项）';
          warn = false;
          break;
        }
        default:
          break;
      }
      return { no: i + 1, name: h, desc, warn };
    });
    return {
      id: tpl.id,
      name: tpl.name,
      columnCount: tpl.columnCount,
      createdText: tpl.createdAt ? formatDateTime(tpl.createdAt) : '—',
      usedText: tpl.usedAt ? formatDateTime(tpl.usedAt) : '未使用',
      bindings,
      inHeaders: tpl.inHeaders.filter((h) => h !== null && h !== '')
    };
  },

  /** 套用此模板并回到文件页开始映射 */
  onApply() {
    const tpl = templateService.getSafe(this._id);
    if (!tpl) {
      wx.showToast({ title: '模板数据异常，已跳过 1 个', icon: 'none' });
      return;
    }
    store.applyTemplate(tpl);
    templateService.touch(this._id);
    wx.showToast({ title: '已套用', icon: 'success' });
    setTimeout(() => {
      const pages = getCurrentPages();
      if (pages.length >= 2) {
        wx.navigateBack({ delta: Math.min(pages.length - 1, 2) });
      } else {
        wx.reLaunch({ url: '/pages/index/index' });
      }
    }, 500);
  },

  onRename() {
    wx.showModal({
      title: '重命名模板',
      editable: true,
      placeholderText: '输入新名称（1—20 字）',
      success: (res) => {
        if (!res.confirm) return;
        try {
          const name = templateService.rename(this._id, res.content);
          this.setData({ name });
          wx.showToast({ title: '已重命名', icon: 'success' });
        } catch (err) {
          wx.showToast({ title: err.message || '重命名失败', icon: 'none' });
        }
      }
    });
  },

  onDelete() {
    wx.showModal({
      title: '删除模板',
      content: '删除后不可恢复，确定删除「' + this.data.name + '」？',
      confirmColor: '#ef4444',
      success: (res) => {
        if (!res.confirm) return;
        templateService.remove(this._id);
        wx.showToast({ title: '已删除', icon: 'success' });
        setTimeout(() => wx.navigateBack({ fail: () => {} }), 500);
      }
    });
  },

  /** 右上角菜单「转发给朋友」（V1.2，统一落到文件页） */
  onShareAppMessage() {
    return share.appMessage();
  },

  /** 右上角菜单「分享到朋友圈」（V1.2） */
  onShareTimeline() {
    return share.timeline();
  }
});
