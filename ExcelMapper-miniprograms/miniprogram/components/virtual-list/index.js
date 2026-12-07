/**
 * components/virtual-list —— 分页虚拟列表容器（SDD 4.8）
 * scroll-view + 分页 setData：组件持有滚动容器，滚动临近底部触发 loadmore 事件，
 * 由页面每次追加 20 项（首项下标作为 key 前缀，减少 diff 开销）。
 */
Component({
  properties: {
    /** 追加中标记：底部显示"加载中…" */
    loading: { type: Boolean, value: false },
    /** 是否还有更多 */
    hasMore: { type: Boolean, value: true },
    height: { type: String, value: '' }
  },
  methods: {
    onLower() {
      if (this.data.loading || !this.data.hasMore) return;
      this.triggerEvent('loadmore');
    }
  }
});
