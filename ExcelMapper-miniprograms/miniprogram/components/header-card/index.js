/**
 * components/header-card —— 输出列卡片（SDD 4.8）
 * 只接收视图模型与事件，不持有全局状态；点击上抛 cardtap，由页面决定打开选列抽屉或列属性抽屉。
 */
Component({
  properties: {
    /** 视图模型：{ index, no, name, sub, subWarn, badgeType: ok|info|bad, badgeText } */
    item: { type: Object, value: null }
  },
  methods: {
    onTap() {
      if (!this.data.item) return;
      this.triggerEvent('cardtap', { index: this.data.item.index });
    }
  }
});
