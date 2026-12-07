/**
 * components/prop-sheet —— 列属性抽屉（SDD 4.8，UI-A4）
 * 固定值 / 折算 / 匹配关联 / 不绑定，首列额外含"序号"；
 * 固定值输入实时计数并限制 100 字；确定后触发 propchange，页面只重绘对应卡片。
 * 已匹配列可通过"折算"对绑定输入列的数值加 / 减 / 乘 / 除后再输出。
 * 顶部"当前绑定"行可点击重新选列（bindrequest），kind=map 时不选中任何属性项。
 */
const mapper = require('../../domain/mapper');

const VALUE_MAX = 100;

const CONV_OPS = [
  { key: '+', label: '加 +' },
  { key: '-', label: '减 −' },
  { key: '*', label: '乘 ×' },
  { key: '/', label: '除 ÷' }
];

const CONV_SYMBOL = { '+': '+', '-': '−', '*': '×', '/': '÷' };

Component({
  properties: {
    visible: { type: Boolean, value: false },
    columnName: { type: String, value: '' },
    /** 当前绑定展示文案：输入列名 / 声明列名 / '' */
    bindingText: { type: String, value: '' },
    /** 当前是否已有列绑定（kind=map），决定"重新选列"是否可点 */
    hasBinding: { type: Boolean, value: false },
    /** 当前映射类型（kind=map 时无选中项） */
    kind: { type: String, value: 'none' },
    /** kind=fixed 时的固定值 */
    value: { type: String, value: '' },
    /** 是否首列（首列额外含"序号"） */
    isFirst: { type: Boolean, value: false },
    /** 额外显示"序号"选项：预设序列流程或当前列已是序列时，非首列也需展示 */
    showSeqOption: { type: Boolean, value: false },
    /** 当前列是否已折算 */
    hasConv: { type: Boolean, value: false },
    /** 折算规则展示文案，如 "×2" */
    convText: { type: String, value: '' },
    /** 是否显示"折算"选项：已绑定输入列的普通映射，且尚未折算 */
    showConvOption: { type: Boolean, value: false },
    /** 绑定输入列的示例值，用于折算预览 */
    convSample: { type: String, value: '' }
  },
  data: {
    valueMax: VALUE_MAX,
    selected: '',
    fixedValue: '',
    convOps: CONV_OPS,
    convOp: '+',
    convOpLabel: '+',
    convValue: '',
    convSampleBefore: '—',
    convSampleAfter: '—',
    convValid: false
  },
  observers: {
    'visible, kind, value, isFirst': function () {
      if (!this.data.visible) return;
      const kind = this.data.kind;
      this.setData(
        {
          selected: kind === 'map' ? '' : kind,
          fixedValue: this.data.value || '',
          convOp: '+',
          convValue: '',
          convValid: false
        },
        () => this.previewConv()
      );
    }
  },
  methods: {
    noop() {},

    onSelect(e) {
      const key = e.currentTarget.dataset.key;
      this.setData({ selected: key });
      if (key === 'conv') this.previewConv();
    },

    /** 折算运算符选择 */
    onConvOp(e) {
      this.setData({ convOp: e.currentTarget.dataset.key }, () => this.previewConv());
    },

    /** 折算数值输入 */
    onConvValue(e) {
      this.setData({ convValue: e.detail.value }, () => this.previewConv());
    },

    /** 用绑定输入列的示例值预览折算结果 */
    previewConv() {
      const op = this.data.convOp;
      const v = String(this.data.convValue || '').trim();
      const before = this.data.convSample;
      const num = v === '' ? NaN : Number(v);
      const valid = v !== '' && isFinite(num) && !(op === '/' && num === 0);
      let after = '—';
      if (before !== '' && before !== null && before !== undefined) {
        after = valid ? String(mapper.applyConv(before, { op, v })) : String(before);
      }
      this.setData({
        convOpLabel: CONV_SYMBOL[op] || '+',
        convValid: valid,
        convSampleBefore: before === '' || before === null || before === undefined ? '—' : String(before),
        convSampleAfter: after
      });
    },

    onRebind() {
      // 已绑定 → 重新选列；未绑定 → 直接选择输入列，两种状态均开放点击
      this.triggerEvent('bindrequest');
      this.triggerEvent('closed');
    },

    /** 修改折算：打开折算面板（沿用当前输入列与规则） */
    onConvEdit() {
      this.triggerEvent('convrequest');
      this.triggerEvent('closed');
    },

    /** 取消折算：恢复原始数据（保留列绑定） */
    onConvClear() {
      this.triggerEvent('convclear');
    },

    onFixedInput(e) {
      const v = String(e.detail.value || '');
      this.setData({ fixedValue: v.slice(0, VALUE_MAX) });
    },

    onClearFixed() {
      this.setData({ fixedValue: '' });
    },

    onCancel() {
      this.triggerEvent('closed');
    },

    onConfirm() {
      // 折算：校验数值后按 kind=map + conv 上抛，保留当前输入列绑定
      if (this.data.selected === 'conv') {
        const v = String(this.data.convValue || '').trim();
        const num = v === '' ? NaN : Number(v);
        if (v === '' || !isFinite(num)) {
          wx.showToast({ title: '请输入折算数值', icon: 'none' });
          return;
        }
        if (this.data.convOp === '/' && num === 0) {
          wx.showToast({ title: '除数不能为 0', icon: 'none' });
          return;
        }
        this.triggerEvent('propchange', {
          kind: 'map',
          value: '',
          conv: { op: this.data.convOp, v }
        });
        this.triggerEvent('closed');
        return;
      }
      const kind = this.data.selected || this.data.kind;
      // kind=map 且未选择任何属性项：视为取消
      if (!this.data.selected && this.data.kind === 'map') {
        this.triggerEvent('closed');
        return;
      }
      this.triggerEvent('propchange', {
        kind: kind === 'map' ? 'map' : kind,
        value: this.data.fixedValue || ''
      });
      this.triggerEvent('closed');
    }
  }
});
