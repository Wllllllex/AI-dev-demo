/**
 * pages/mapping —— 映射页（SDD 2.5 主流程第 3、4 步，UI-A2）
 * 进入时 signature 计算签名检索模板，命中整套用（可撤销）；
 * 逐列点选配对（column-picker）或设置属性（prop-sheet）；
 * 预览取前 20 行；导出经 export-confirm 确认后写本地并打开。
 * 改动实时写入 session 并同步草稿；列表每页 20 项分页渲染。
 */
const store = require('../../utils/store');
const mapper = require('../../domain/mapper');
const recommender = require('../../domain/recommender');
const signature = require('../../domain/signature');
const templateService = require('../../services/template');
const exportService = require('../../services/export');
const logger = require('../../utils/logger');
const { twoDigit, truncate, baseName, formatDate, pad2 } = require('../../utils/format');
const share = require('../../utils/share');

const PAGE_SIZE = 20;

/** 折算运算符展示符号 */
const CONV_SYMBOL = { '+': '+', '-': '−', '*': '×', '/': '÷' };

function convText(conv) {
  if (!conv || !conv.op) return '';
  return (CONV_SYMBOL[conv.op] || conv.op) + conv.v;
}

Page({
  data: {
    title: '映射',
    inputMeta: null,
    outputMeta: null,
    paired: 0,
    total: 0,
    percent: 0,
    allMatched: false,
    displayed: [],
    hasMore: false,
    loadingMore: false,
    // 选列抽屉
    pickerVisible: false,
    pickerMode: 'map',
    pickerTarget: '',
    pickerCandidates: [],
    pickerRecommended: null,
    pickerUsed: {},
    pickerConvCounts: {},
    // 折算抽屉
    convVisible: false,
    convName: '',
    convSourceName: '',
    convSample: '',
    convOp: '+',
    convValue: '',
    convHas: false,
    // 列属性抽屉
    propVisible: false,
    propName: '',
    propBinding: '',
    propHasBinding: false,
    propKind: 'none',
    propValue: '',
    propIsFirst: false,
    propHasConv: false,
    propConvText: '',
    propShowConv: false,
    propConvSample: '',
    // 导出确认
    confirmVisible: false,
    exporting: false,
    exported: false, // 导出成功后的成功态（打开文件 / 分享给好友）
    exportedFilePath: '',
    fileName: '',
    expRows: 0,
    expCols: 0,
    unmatchedNames: [],
    // 列属性抽屉
    propShowSeq: false,
    // 数据预览
    previewVisible: false,
    previewHeaders: [],
    previewRows: [],
    // 模板套用横幅（可撤销）
    banner: ''
  },

  onLoad() {
    this._editingIndex = -1;
    this._shownCount = PAGE_SIZE;
    this._preApply = null;
    this._convSource = null;
    this._convFromPicker = false;
    this._onRelationCommit = () => this.refreshView();
    store.on('relationcommit', this._onRelationCommit);

    if (!store.hasOutput()) {
      wx.showToast({ title: '请先选择输入与输出', icon: 'none' });
      setTimeout(() => {
        wx.navigateBack({ fail: () => wx.reLaunch({ url: '/pages/index/index' }) });
      }, 600);
      return;
    }
    this.tryRestoreDraft();
    this.tryAutoMatch();
    this.refreshView();
  },

  onShow() {
    this.refreshView();
  },

  onUnload() {
    store.off('relationcommit', this._onRelationCommit);
  },

  /**
   * 导出文件自动命名：输入模板-输出模板-已匹配映射_日期_时间
   * 例：测试输入_10列30行-测试输出_8列-已匹配映射_2026-11-29_152900.xlsx
   */
  composeFileName() {
    const s = store.snapshot();
    const clean = (n) => String(n || '').replace(/[\\/:*?"<>|]/g, '').trim();
    const input = clean(baseName(s.inputFile ? s.inputFile.name : '')) || '输入模板';
    const output = clean(baseName(s.outputName || '')) || '输出模板';
    const now = new Date();
    const time = pad2(now.getHours()) + pad2(now.getMinutes()) + pad2(now.getSeconds());
    return input + '-' + output + '-已匹配映射_' + formatDate(now) + '_' + time + '.xlsx';
  },

  /**
   * 全部配对（无未匹配列）时自动弹出导出确认窗（每次达成只弹一次，
   * 再次出现未匹配列后重置，重新补齐可再次触发）
   */
  checkAllMatched(paired, total) {
    const full = total > 0 && paired === total;
    if (!full) {
      this._allMatchedPrompted = false;
      return;
    }
    if (this._allMatchedPrompted) return;
    if (this.data.confirmVisible || this.data.exporting || this.data.exported) return;
    this._allMatchedPrompted = true;
    try {
      this.setData({
        confirmVisible: true,
        exporting: false,
        exported: false,
        exportedFilePath: '',
        fileName: this.composeFileName(),
        expRows: store.hasInput() ? store.snapshot().inputFile.rows : 0,
        expCols: total,
        unmatchedNames: []
      });
    } catch (e) {
      wx.showToast({ title: e.message || '导出失败', icon: 'none' });
    }
  },

  /* ================= 视图构建 ================= */

  /** 单张卡片视图模型（徽标 + 副标题，随 kind 变化） */
  cardView(i) {
    const s = store.snapshot();
    const m = s.mappings[i] || store.emptyMapping(i);
    const vm = {
      key: 'k' + i,
      index: i,
      no: twoDigit(i + 1),
      name: s.outputHeaders[i] || '列' + (i + 1),
      sub: '未绑定输入列',
      subWarn: true,
      badgeType: 'bad',
      badgeText: '未配对'
    };
    const headers = (s.inputFile && s.inputFile.headers) || [];
    const headerNameAt = (idx) =>
      idx !== null && headers[idx] !== undefined && headers[idx] !== null
        ? headers[idx]
        : '第 ' + ((idx || 0) + 1) + ' 列';
    switch (m.kind) {
      case 'map':
        vm.sub = '← ' + headerNameAt(m.source);
        vm.subWarn = false;
        // 折算过的列单独标记，便于与普通绑定区分
        if (m.conv && m.conv.op) {
          vm.sub += '（' + convText(m.conv) + '）';
          vm.badgeType = 'info';
          vm.badgeText = '折算';
        } else {
          vm.badgeType = 'ok';
          vm.badgeText = '已配对';
        }
        break;
      case 'fixed':
        vm.sub = '固定：' + truncate(m.value || '（空）', 12);
        vm.subWarn = false;
        vm.badgeType = 'info';
        vm.badgeText = '固定值';
        break;
      case 'seq':
        vm.sub = '自动生成 1—N';
        vm.subWarn = false;
        vm.badgeType = 'info';
        vm.badgeText = '序号';
        break;
      case 'link': {
        const entries = m.entries || [];
        const filled = entries.filter((e) => e.v && e.v !== '').length;
        vm.sub = '关联 ' + filled + ' / ' + entries.length + ' 项';
        vm.subWarn = entries.length > 0 && filled < entries.length;
        vm.badgeType = 'info';
        vm.badgeText = '关联';
        break;
      }
      default:
        break;
    }
    return vm;
  },

  buildCards() {
    const s = store.snapshot();
    return s.outputHeaders.map((h, i) => this.cardView(i));
  },

  refreshView() {
    const s = store.snapshot();
    if (!s.outputHeaders.length) return;
    const all = this.buildCards();
    const displayed = all.slice(0, this._shownCount);
    const paired = mapper.pairedCount(s);
    const total = s.outputHeaders.length;
    const title = s.inputFile
      ? '映射 · ' + truncate(baseName(s.inputFile.name), 8)
      : '映射 · ' + truncate(s.outputName || '模板', 8);
    this.setData({
      title,
      inputMeta: s.inputFile
        ? { name: s.inputFile.name, rows: s.inputFile.rows, cols: s.inputFile.cols }
        : null,
      outputMeta: { name: s.outputName || '输出模板', cols: total },
      paired,
      total,
      percent: total ? Math.round((paired / total) * 100) : 0,
      allMatched: total > 0 && paired === total,
      displayed,
      hasMore: all.length > displayed.length
    });
    this.checkAllMatched(paired, total);
  },

  /** 只重绘受影响的卡片与进度，不整体替换数组（SDD 4.9） */
  refreshCard(i) {
    const s = store.snapshot();
    const paired = mapper.pairedCount(s);
    const total = s.outputHeaders.length;
    const patch = {
      paired,
      percent: total ? Math.round((paired / total) * 100) : 0,
      allMatched: total > 0 && paired === total
    };
    if (i < this.data.displayed.length) {
      patch['displayed[' + i + ']'] = this.cardView(i);
    }
    this.setData(patch);
    this.checkAllMatched(paired, total);
  },

  /** 滚动临近底部追加下一页（每页 20 项） */
  onLoadMore() {
    if (this.data.loadingMore || !this.data.hasMore) return;
    const all = this.buildCards();
    const start = this._shownCount;
    const next = Math.min(all.length, start + PAGE_SIZE);
    if (next <= start) {
      this.setData({ hasMore: false });
      return;
    }
    const patch = { loadingMore: false, hasMore: next < all.length };
    for (let j = 0; j < next - start; j++) {
      patch['displayed[' + (start + j) + ']'] = all[start + j];
    }
    this._shownCount = next;
    this.setData(patch);
  },

  /* ================= 草稿与自动套用 ================= */

  tryRestoreDraft() {
    const allNone = store.snapshot().mappings.every((m) => !m || m.kind === 'none');
    if (!allNone) return;
    const draft = store.loadDraft();
    if (store.draftMatches(draft)) {
      store.applyDraft(draft);
      wx.showToast({ title: '已恢复上次草稿', icon: 'none' });
    }
  },

  /** signature 计算输入表头签名并检索模板，命中即整套用（SDD 2.5 第 3 步，IT-06） */
  tryAutoMatch() {
    const s = store.snapshot();
    if (!s.inputFile || !s.outputHeaders.length || s.templateId) return;
    const allNone = s.mappings.every((m) => !m || m.kind === 'none');
    if (!allNone) return;
    const signValue = signature.sign(s.outputHeaders, s.inputFile.headers);
    const { template, skipped } = templateService.match(signValue);
    if (skipped > 0) {
      wx.showToast({ title: '部分模板数据异常，已跳过 ' + skipped + ' 个', icon: 'none' });
    }
    if (!template) return;
    this._preApply = s.mappings.map((m) => store.cloneMapping(m, m.index));
    store.applyTemplate(template);
    templateService.touch(template.id);
    this.setData({ banner: '已自动套用模板「' + template.name + '」' });
  },

  onUndoTemplate() {
    const s = store.snapshot();
    if (this._preApply) {
      this._preApply.forEach((m, i) => {
        s.mappings[i] = m;
      });
      this._preApply = null;
    }
    s.templateId = '';
    s.templateName = '';
    store.persistDraft();
    this.setData({ banner: '' });
    this.refreshView();
  },

  dismissBanner() {
    this.setData({ banner: '' });
  },

  /* ================= 选列抽屉 ================= */

  buildCandidates() {
    const s = store.snapshot();
    if (!s.inputFile) return [];
    const out = [];
    s.inputFile.headers.forEach((h, idx) => {
      if (h !== null && h !== '') out.push({ index: idx, name: h, sample: s.inputFile.samples[idx] || '' });
    });
    return out;
  },

  usedCountMap() {
    const counts = {};
    store.snapshot().mappings.forEach((m) => {
      if (m && m.kind === 'map' && m.source !== null) {
        counts[m.source] = (counts[m.source] || 0) + 1;
      }
    });
    return counts;
  },

  /** 被折算引用的输入列次数：选列抽屉中显示"已折算"标记 */
  convCountMap() {
    const counts = {};
    store.snapshot().mappings.forEach((m) => {
      if (m && m.kind === 'map' && m.conv && m.source !== null) {
        counts[m.source] = (counts[m.source] || 0) + 1;
      }
    });
    return counts;
  },

  openPicker(mode, index) {
    const s = store.snapshot();
    const candidates = this.buildCandidates();
    if (!candidates.length) {
      wx.showToast({ title: '输入文件没有可用表头列', icon: 'none' });
      return;
    }
    const need = s.outputHeaders[index];
    const recommended =
      recommender.suggest(need, candidates, templateService.historyBindings())[0] || null;
    this.setData({
      pickerVisible: true,
      pickerMode: mode,
      pickerTarget: need,
      pickerCandidates: candidates,
      pickerRecommended: recommended,
      pickerUsed: this.usedCountMap(),
      pickerConvCounts: this.convCountMap()
    });
  },

  closePicker() {
    this.setData({ pickerVisible: false });
  },

  /** fixedrequest：选列抽屉选"设置为固定值" → 列属性面板预选固定值；取消时返回抽屉重选 */
  onPickerFixed() {
    this._propFromPicker = true;
    this.openProp(this._editingIndex, 'fixed');
  },

  /** seqrequest：选列抽屉选"设置为序列" → 列属性面板预选序号；取消时返回抽屉重选 */
  onPickerSeq() {
    this._propFromPicker = true;
    this.openProp(this._editingIndex, 'seq');
  },

  /** linkrequest：选列抽屉选"设置为匹配关联" → 列属性面板预选关联；确定后选择声明列 */
  onPickerLink() {
    this._propFromPicker = true;
    this.openProp(this._editingIndex, 'link');
  },

  /** convrequest：抽屉内"设置为折算"不关闭，切换为选择折算输入列 */
  onPickerConv() {
    this.setData({ pickerMode: 'conv' });
  },

  /** 折算选列模式返回普通选列 */
  onPickerConvCancel() {
    this.setData({ pickerMode: 'map' });
  },

  /** convbind：确定折算输入列后打开折算面板（加减乘除 + 数值） */
  onPickerConvBind(e) {
    const source = e.detail.sourceIndex;
    const i = this._editingIndex;
    const s = store.snapshot();
    if (i < 0 || source === null || source === undefined || !s.inputFile) return;
    const old = s.mappings[i] || store.emptyMapping(i);
    this._convSource = source;
    this._convFromPicker = true;
    this.setData({
      pickerVisible: false,
      convVisible: true,
      convName: s.outputHeaders[i] || '',
      convSourceName: s.inputFile.headers[source] || '第 ' + (source + 1) + ' 列',
      convSample: (s.inputFile.samples && s.inputFile.samples[source]) || '',
      convOp: old.conv && old.conv.op ? old.conv.op : '+',
      convValue: old.conv && old.conv.v ? old.conv.v : '',
      convHas: !!(old.conv && old.conv.op)
    });
  },

  /** convchange：应用折算规则（保持列绑定，仅追加折算） */
  onConvChange(e) {
    const i = this._editingIndex;
    const source = this._convSource;
    if (i < 0 || source === null || source === undefined) return;
    this._convFromPicker = false;
    store.patch(i, {
      kind: 'map',
      source,
      value: '',
      declared: null,
      entries: [],
      conv: { op: e.detail.op, v: e.detail.v }
    });
    this.setData({ convVisible: false });
    this.refreshCard(i);
  },

  /** convclear：取消折算，恢复原始数据（保留列绑定） */
  onConvClear() {
    const i = this._editingIndex;
    const old = store.snapshot().mappings[i];
    this._convFromPicker = false;
    if (!old) {
      this.setData({ convVisible: false });
      return;
    }
    store.patch(i, {
      kind: old.kind,
      source: old.source,
      value: old.value,
      declared: old.declared,
      entries: old.entries,
      conv: null
    });
    this.setData({ convVisible: false, propVisible: false });
    this.refreshCard(i);
  },

  /** 折算面板关闭：从选列进入且未确定时返回选列抽屉 */
  onConvClosed() {
    const backToPicker = this._convFromPicker;
    this._convFromPicker = false;
    this.setData({ convVisible: false });
    if (backToPicker && this._editingIndex >= 0) {
      this.openPicker('map', this._editingIndex);
    }
  },

  /** bindchange：绑定变更（kind=map），或为关联选择声明列后进入关联映射表页 */
  onPickerChange(e) {
    const source = e.detail.sourceIndex;
    const i = this._editingIndex;
    if (i < 0) return;
    const s = store.snapshot();
    if (this.data.pickerMode === 'map') {
      store.patch(i, { kind: 'map', source });
      this.closePicker();
      this.refreshCard(i);
      return;
    }
    // 匹配关联：把去重取值逐项翻译（SDD 4.4 kind=link）
    const entries = mapper.dedupColumnValues(s.inputFile.aoa, source).map((en) => {
      const draft = s.relationDraft[source] || {};
      return { k: en.k, v: draft[en.k] || '' };
    });
    const draftMap = {};
    entries.forEach((en) => {
      draftMap[en.k] = en.v;
    });
    s.relationDraft[source] = draftMap;
    store.patch(i, { kind: 'link', declared: source, entries });
    this.closePicker();
    wx.navigateTo({ url: '/pages/relation/relation?declared=' + source });
  },

  /* ================= 列属性抽屉 ================= */

  /** 打开列属性抽屉；presetKind 用于预选属性项（如"设置为固定值/序列"流程） */
  openProp(i, presetKind) {
    const s = store.snapshot();
    const m = s.mappings[i] || store.emptyMapping(i);
    let binding = '';
    if (m.source !== null && s.inputFile && s.inputFile.headers[m.source] !== undefined) {
      binding = s.inputFile.headers[m.source];
    } else if (m.declared !== null && s.inputFile && s.inputFile.headers[m.declared] !== undefined) {
      binding = s.inputFile.headers[m.declared];
    }
    const kind = presetKind || m.kind;
    this.setData({
      propVisible: true,
      propName: s.outputHeaders[i] || '',
      propBinding: binding,
      // 列映射显示绑定输入列；匹配关联显示声明列
      propHasBinding: (m.kind === 'map' && m.source !== null) || (m.kind === 'link' && m.declared !== null),
      propKind: kind,
      propValue: m.value || '',
      propIsFirst: i === 0,
      propHasConv: !!(m.kind === 'map' && m.conv && m.conv.op),
      propConvText: convText(m.conv),
      // 折算选项：已绑定输入列的普通映射且尚未折算时展示
      propShowConv: !!(m.kind === 'map' && m.source !== null && m.source !== undefined && !(m.conv && m.conv.op)),
      propConvSample:
        m.kind === 'map' && m.source !== null && m.source !== undefined && s.inputFile && s.inputFile.samples
          ? s.inputFile.samples[m.source] || ''
          : '',
      // 序号选项：首列恒有；预设序列或该列已是序列时，非首列也要展示
      propShowSeq: i === 0 || kind === 'seq' || m.kind === 'seq'
    });
  },

  onPropClosed() {
    // 从选列抽屉进入的列属性面板：取消后返回抽屉重新选择（固定值 / 序列 / 输入列）
    const backToPicker = this._propFromPicker;
    this._propFromPicker = false;
    this.setData({ propVisible: false });
    if (backToPicker && this._editingIndex >= 0) {
      this.openPicker('map', this._editingIndex);
    }
  },

  /** 重新选列：把当前列改绑为列映射 */
  onPropBindRequest() {
    this.openPicker('map', this._editingIndex);
  },

  /** propchange：属性变更，只重绘对应卡片（确认后不再返回抽屉） */
  onPropChange(e) {
    this._propFromPicker = false;
    const kind = e.detail.kind;
    const value = e.detail.value;
    const i = this._editingIndex;
    if (i < 0) return;
    const s = store.snapshot();
    const old = s.mappings[i] || store.emptyMapping(i);
    // 已匹配列直接折算：保留当前输入列绑定，仅追加加减乘除规则
    if (kind === 'map' && e.detail.conv) {
      if (old.source === null || old.source === undefined) {
        wx.showToast({ title: '请先选择输入列', icon: 'none' });
        return;
      }
      store.patch(i, {
        kind: 'map',
        source: old.source,
        value: '',
        declared: null,
        entries: [],
        conv: e.detail.conv
      });
      this.setData({ propVisible: false });
      this.refreshCard(i);
      return;
    }
    if (kind === 'link' && old.declared === null) {
      // 尚无声明列：先选声明列再进入关联表
      this.openPicker('declared', i);
      return;
    }
    const next = {
      kind,
      source: old.source,
      value: '',
      declared: old.declared,
      entries: old.entries
    };
    if (kind === 'fixed') {
      next.value = value;
      next.source = null;
      next.declared = null;
      next.entries = [];
    } else if (kind === 'seq' || kind === 'none') {
      next.source = null;
      next.declared = null;
      next.entries = [];
    } else if (kind === 'link') {
      next.source = null;
      // 已完成匹配关联：确定后打开关联映射表，查看 / 修改对应数据
      if (old.declared !== null) {
        store.patch(i, next);
        this.refreshCard(i);
        wx.navigateTo({ url: '/pages/relation/relation?declared=' + old.declared });
        return;
      }
    }
    store.patch(i, next);
    this.refreshCard(i);
  },

  /** convrequest（列属性抽屉）：修改折算，沿用当前输入列与已填规则 */
  onPropConvRequest() {
    const i = this._editingIndex;
    const s = store.snapshot();
    const old = s.mappings[i];
    if (!old || old.kind !== 'map' || old.source === null || old.source === undefined) return;
    this._convSource = old.source;
    this._convFromPicker = false;
    this.setData({
      propVisible: false,
      convVisible: true,
      convName: s.outputHeaders[i] || '',
      convSourceName: s.inputFile.headers[old.source] || '第 ' + (old.source + 1) + ' 列',
      convSample: (s.inputFile.samples && s.inputFile.samples[old.source]) || '',
      convOp: old.conv && old.conv.op ? old.conv.op : '+',
      convValue: old.conv && old.conv.v ? old.conv.v : '',
      convHas: !!(old.conv && old.conv.op)
    });
  },

  /** convclear（列属性抽屉）：取消折算，恢复原数据 */
  onPropConvClear() {
    const i = this._editingIndex;
    const old = store.snapshot().mappings[i];
    if (!old) return;
    this._convFromPicker = false;
    store.patch(i, {
      kind: old.kind,
      source: old.source,
      value: old.value,
      declared: old.declared,
      entries: old.entries,
      conv: null
    });
    this.setData({ propVisible: false });
    this.refreshCard(i);
  },

  /* ================= 卡片点击 ================= */

  onCardTap(e) {
    const i = e.detail.index;
    this._editingIndex = i;
    const m = store.snapshot().mappings[i] || store.emptyMapping(i);
    if (m.kind === 'none') {
      this.openPicker('map', i);
    } else {
      this.openProp(i);
    }
  },

  /* ================= 保存模板 ================= */

  onSaveTemplate() {
    const s = store.snapshot();
    if (!s.outputHeaders.length) return;
    wx.showModal({
      title: '保存为模板',
      editable: true,
      placeholderText: '模板名称（1—20 字）',
      confirmText: '保存',
      success: (res) => {
        if (!res.confirm) return;
        try {
          const id = templateService.save({
            name: String(res.content || ''),
            outHeaders: s.outputHeaders,
            inHeaders: s.inputFile ? s.inputFile.headers : [],
            mappings: s.mappings
          });
          s.templateId = id;
          s.templateName = String(res.content || '').trim();
          wx.showToast({ title: '已保存到模板库', icon: 'success' });
        } catch (err) {
          wx.showToast({ title: err.message || '保存失败', icon: 'none' });
        }
      }
    });
  },

  /* ================= 数据预览（前 20 行，SDD 第 6 章） ================= */

  onPreview() {
    try {
      const pv = mapper.buildPreview(store.snapshot(), 20);
      this.setData({
        previewVisible: true,
        previewHeaders: pv.headers,
        previewRows: pv.rows
      });
    } catch (e) {
      wx.showToast({ title: e.message || '预览失败', icon: 'none' });
    }
  },

  closePreview() {
    this.setData({ previewVisible: false });
  },

  /* ================= 导出 ================= */

  onExport() {
    const s = store.snapshot();
    try {
      this.setData({
        confirmVisible: true,
        exporting: false,
        exported: false,
        exportedFilePath: '',
        fileName: this.composeFileName(),
        expRows: s.inputFile ? s.inputFile.rows : 0,
        expCols: s.outputHeaders.length,
        unmatchedNames: mapper.unmatchedNames(s)
      });
    } catch (e) {
      wx.showToast({ title: e.message || '导出失败', icon: 'none' });
    }
  },

  onConfirmCancel() {
    if (!this.data.exporting) {
      this.setData({ confirmVisible: false, exported: false, exportedFilePath: '' });
    }
  },

  /** exportrequest：导出（含"分享说明"页）→ 面板切换为成功态（打开/分享） */
  async onExportRequest() {
    if (this.data.exporting) return;
    this.setData({ exporting: true });
    const t0 = Date.now();
    try {
      const r = await exportService.run(store.snapshot(), { fileName: this.data.fileName });
      this.setData({
        exporting: false,
        exported: true,
        exportedFilePath: r.filePath
      });
      logger.info('export-done', { ms: Date.now() - t0, rows: r.rows, cols: r.cols });
    } catch (e) {
      this.setData({ exporting: false });
      wx.showToast({ title: e.message || '导出失败', icon: 'none' });
      logger.error(e.code || 'export-unknown', null);
    }
  },

  /** 成功态：打开导出的文件 */
  onExportOpen() {
    const p = this.data.exportedFilePath;
    if (!p) return;
    this.setData({ confirmVisible: false, exported: false, exportedFilePath: '' });
    exportService.open(p);
  },

  /** 成功态：分享到微信聊天（好友 / 文件传输助手）；蓝牙交付由接收方系统完成 */
  async onExportShare() {
    const p = this.data.exportedFilePath;
    if (!p) return;
    const ok = await exportService.share(p, this.data.fileName);
    if (ok) {
      this.setData({ confirmVisible: false, exported: false, exportedFilePath: '' });
      wx.showToast({ title: '已发送', icon: 'success' });
    }
  },

  /**
   * 完成映射匹配：一键输出按映射规则生成的文档（自动命名）。
   * 交互优化：导出中在确认面板展示进度，成功后面板切换为"导出成功"，
   * 提供「打开文件」「分享给好友」选择，与"继续导出"流程体验一致。
   */
  async onFinishMatch() {
    if (this.data.exporting) return;
    this.setData({ exporting: true, confirmVisible: true, exported: false });
    const t0 = Date.now();
    try {
      const r = await exportService.run(store.snapshot(), { fileName: this.composeFileName() });
      this.setData({ exporting: false, exported: true, exportedFilePath: r.filePath });
      logger.info('export-done', { ms: Date.now() - t0, rows: r.rows, cols: r.cols, from: 'finish' });
    } catch (e) {
      this.setData({ exporting: false, confirmVisible: false });
      wx.showToast({ title: e.message || '导出失败', icon: 'none' });
      logger.error(e.code || 'export-unknown', null);
    }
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
