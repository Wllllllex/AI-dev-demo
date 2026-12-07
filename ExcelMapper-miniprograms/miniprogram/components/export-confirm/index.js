/**
 * components/export-confirm —— 导出确认弹层（SDD 4.8，UI-A7）
 * 确认态：展示文件名、数据量与未匹配列，确认后触发 exportrequest；
 * 导出中按钮置为 loading 并禁用点击。
 * 成功态（exported）：提供"打开文件"与"分享给好友"（微信聊天交付；
 * 蓝牙交付路径见面板说明——小程序无法直接调用手机蓝牙传输文件）。
 */
Component({
  properties: {
    visible: { type: Boolean, value: false },
    fileName: { type: String, value: '' },
    rows: { type: Number, value: 0 },
    cols: { type: Number, value: 0 },
    /** 未匹配（不绑定）输出列名 */
    unmatched: { type: Array, value: [] },
    /** 导出中：按钮 loading 并禁用 */
    exporting: { type: Boolean, value: false },
    /** 导出成功：切换为"打开文件 / 分享给好友"成功态 */
    exported: { type: Boolean, value: false }
  },
  data: {
    unmatchedText: ''
  },
  observers: {
    unmatched(list) {
      this.setData({ unmatchedText: (list || []).join('、') });
    }
  },
  methods: {
    noop() {},

    onCancel() {
      if (this.data.exporting) return;
      this.triggerEvent('cancel');
    },

    onConfirm() {
      if (this.data.exporting || this.data.exported) return;
      this.triggerEvent('exportrequest');
    },

    onOpen() {
      if (this.data.exporting) return;
      this.triggerEvent('openrequest');
    },

    onShare() {
      if (this.data.exporting) return;
      this.triggerEvent('sharerequest');
    }
  }
});
