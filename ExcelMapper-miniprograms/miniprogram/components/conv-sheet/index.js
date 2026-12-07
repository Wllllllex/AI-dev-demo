/**
 * components/conv-sheet —— 折算抽屉
 * 对已选输入列的数值按 加 / 减 / 乘 / 除 折算后再输出；
 * 实时预览示例值；已折算的列可直接取消折算恢复原数据。
 */
const mapper = require('../../domain/mapper');

const OPS = [
  { key: '+', label: '加 +' },
  { key: '-', label: '减 −' },
  { key: '*', label: '乘 ×' },
  { key: '/', label: '除 ÷' }
];

const OP_SYMBOL = { '+': '+', '-': '−', '*': '×', '/': '÷' };

Component({
  properties: {
    visible: { type: Boolean, value: false },
    /** 目标输出列名 */
    columnName: { type: String, value: '' },
    /** 折算输入列名 */
    sourceName: { type: String, value: '' },
    /** 输入列示例值（用于折算预览） */
    sample: { type: String, value: '' },
    /** 已选运算符：+ - * / */
    op: { type: String, value: '+' },
    /** 已填折算数值 */
    value: { type: String, value: '' },
    /** 当前列是否已折算（显示"取消折算"） */
    hasConv: { type: Boolean, value: false }
  },
  data: {
    ops: OPS,
    opKey: '+',
    opLabel: '+',
    inputValue: '',
    sampleBefore: '—',
    sampleAfter: '—',
    valid: false
  },
  observers: {
    'visible, op, value, sample': function () {
      if (!this.data.visible) return;
      this.setData(
        { opKey: this.data.op || '+', inputValue: this.data.value || '' },
        () => this.preview()
      );
    }
  },
  methods: {
    noop() {},

    onOp(e) {
      this.setData({ opKey: e.currentTarget.dataset.key }, () => this.preview());
    },

    onValue(e) {
      this.setData({ inputValue: e.detail.value }, () => this.preview());
    },

    /** 用示例值实时计算折算结果，便于确认规则 */
    preview() {
      const op = this.data.opKey;
      const v = String(this.data.inputValue || '').trim();
      const before = this.data.sample;
      const num = v === '' ? NaN : Number(v);
      const valid = v !== '' && isFinite(num) && !(op === '/' && num === 0);
      let after = '—';
      if (before !== '' && before !== null && before !== undefined) {
        after = valid ? String(mapper.applyConv(before, { op, v })) : String(before);
      }
      this.setData({
        opLabel: OP_SYMBOL[op] || '+',
        valid,
        sampleBefore: before === '' || before === null || before === undefined ? '—' : String(before),
        sampleAfter: after
      });
    },

    onConfirm() {
      const v = String(this.data.inputValue || '').trim();
      const num = v === '' ? NaN : Number(v);
      if (v === '' || !isFinite(num)) {
        wx.showToast({ title: '请输入折算数值', icon: 'none' });
        return;
      }
      if (this.data.opKey === '/' && num === 0) {
        wx.showToast({ title: '除数不能为 0', icon: 'none' });
        return;
      }
      this.triggerEvent('convchange', { op: this.data.opKey, v });
      this.triggerEvent('closed');
    },

    onClear() {
      this.triggerEvent('convclear');
    },

    onCancel() {
      this.triggerEvent('closed');
    }
  }
});
