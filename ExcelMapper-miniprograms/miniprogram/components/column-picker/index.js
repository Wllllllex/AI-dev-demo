/**
 * components/column-picker —— 选列抽屉（SDD 4.8，UI-A3）
 * 半屏抽屉；搜索输入 debounce 200ms；结果分组为"推荐"与"全部"；
 * 选中即触发 bindchange 并关闭；键盘弹起时调整列表下边距。
 */
const debounceDelay = 200;

Component({
  properties: {
    visible: { type: Boolean, value: false },
    /** 选择目标输出列名（抽屉标题右侧展示） */
    targetName: { type: String, value: '' },
    /** 候选输入列：[{ index, name, sample }]（空表头列不参与） */
    candidates: { type: Array, value: [] },
    /** 推荐项：{ index, score } | null */
    recommended: { type: Object, value: null },
    /** 输入列被引用次数：{ [sourceIndex]: n }，>1 时显示"已用于 N 列"（IT-04） */
    usedCounts: { type: Object, value: {} },
    /** 是否显示"设置为固定值"入口（绑定模式下显示，声明列选择时不显示） */
    showFixedOption: { type: Boolean, value: false },
    /** 是否显示"设置为序列"入口（绑定模式下显示） */
    showSeqOption: { type: Boolean, value: false },
    /** 是否显示"设置为匹配关联"入口（绑定模式下显示） */
    showLinkOption: { type: Boolean, value: false },
    /** 是否显示"设置为折算"入口（绑定模式下显示） */
    showConvOption: { type: Boolean, value: false },
    /** 抽屉模式：map（选绑定列）/ declared（选声明列）/ conv（选折算输入列） */
    mode: { type: String, value: 'map' },
    /** 被折算引用的输入列次数：{ [sourceIndex]: n }，>0 时显示"已折算"标记 */
    convCounts: { type: Object, value: {} }
  },
  data: {
    keyword: '',
    sortAlpha: false,
    filtered: [],
    totalCount: 0,
    recItem: null,
    keyboardHeight: 0
  },
  observers: {
    candidates(list) {
      this.setData({ totalCount: (list || []).length });
      this.recompute();
    },
    'visible, keyword, sortAlpha': function () {
      this.recompute();
    },
    /** 抽屉开合时清理键盘占位，避免残留 padding 在列表底部留下大片空白 */
    visible(v) {
      if (this.data.keyboardHeight) this.setData({ keyboardHeight: 0 });
      if (v) this._debounceTimer && clearTimeout(this._debounceTimer);
    }
  },
  lifetimes: {
    attached() {
      this._debounceTimer = null;
      this._kbHandler = (res) => {
        this.setData({ keyboardHeight: res.height || 0 });
      };
      if (wx.onKeyboardHeightChange) wx.onKeyboardHeightChange(this._kbHandler);
    },
    detached() {
      if (this._debounceTimer) clearTimeout(this._debounceTimer);
      if (wx.offKeyboardHeightChange && this._kbHandler) {
        wx.offKeyboardHeightChange(this._kbHandler);
      }
    }
  },
  methods: {
    noop() {},

    /** 过滤 + 排序（名称或示例值命中；按字母顺序 ⇅） */
    recompute() {
      const { candidates, keyword, sortAlpha, recommended, visible } = this.data;
      if (!visible) return;
      const kw = String(keyword || '').trim().toLowerCase();
      let list = (candidates || []).slice();
      if (kw) {
        list = list.filter(
          (c) =>
            String(c.name || '').toLowerCase().indexOf(kw) >= 0 ||
            String(c.sample || '').toLowerCase().indexOf(kw) >= 0
        );
      }
      if (sortAlpha) {
        list.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'zh-Hans-CN'));
      }
      // 推荐区：无搜索词且推荐项仍可用时展示
      let recItem = null;
      if (!kw && recommended) {
        const hit = (candidates || []).find((c) => c.index === recommended.index);
        if (hit) recItem = hit;
      }
      this.setData({ filtered: list, recItem });
    },

    onInput(e) {
      const value = e.detail.value;
      if (this._debounceTimer) clearTimeout(this._debounceTimer);
      this._debounceTimer = setTimeout(() => {
        this.setData({ keyword: value });
      }, debounceDelay);
    },

    /** 搜索框失焦：清空键盘占位，列表恢复铺满抽屉 */
    onInputBlur() {
      if (this.data.keyboardHeight) this.setData({ keyboardHeight: 0 });
    },

    toggleSort() {
      this.setData({ sortAlpha: !this.data.sortAlpha });
    },

    onPick(e) {
      const index = Number(e.currentTarget.dataset.index);
      // 折算模式：选中的是"要折算的输入列"，交由页面打开折算面板
      if (this.data.mode === 'conv') {
        this.triggerEvent('convbind', { sourceIndex: index });
      } else {
        this.triggerEvent('bindchange', { sourceIndex: index });
      }
      this.close();
    },

    /** 选择"设置为固定值"：上抛后由页面打开列属性面板录入文本 */
    onPickFixed() {
      this.triggerEvent('fixedrequest');
      this.close();
    },

    /** 选择"设置为序列"：上抛后由页面打开列属性面板预选序号 */
    onPickSeq() {
      this.triggerEvent('seqrequest');
      this.close();
    },

    /** 选择"设置为匹配关联"：上抛后由页面打开列属性面板预选关联 */
    onPickLink() {
      this.triggerEvent('linkrequest');
      this.close();
    },

    /** 选择"设置为折算"：不关闭抽屉，切换为选择折算输入列 */
    onPickConv() {
      this.triggerEvent('convrequest');
    },

    /** 折算选列模式返回普通选列 */
    onBackToMap() {
      this.triggerEvent('convcancel');
    },

    onMaskTap() {
      this.close();
    },

    close() {
      this.triggerEvent('closed');
    }
  }
});
