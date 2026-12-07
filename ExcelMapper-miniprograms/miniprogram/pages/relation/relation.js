/**
 * pages/relation —— 关联映射表页（SDD 2.5 第 4 步、4.4 kind=link，UI-A5）
 * 键为声明列的去重取值（只读），值自定义映射（≤50 字）；
 * 改动实时写入 session.relationDraft 并同步草稿；搜索键值；未填写项提示后提交。
 */
const store = require('../../utils/store');
const logger = require('../../utils/logger');
const { truncate } = require('../../utils/format');
const share = require('../../utils/share');

const PAGE_SIZE = 30;
const VALUE_MAX = 50;

Page({
  data: {
    title: '关联映射',
    colName: '',
    total: 0,
    filled: 0,
    percent: 0,
    keyword: '',
    filtered: [],
    hasMore: false,
    focusKey: '',
    valueMax: VALUE_MAX,
    note: ''
  },

  onLoad(options) {
    const declared = Number(options && options.declared);
    const s = store.snapshot();
    const idx = s.mappings.findIndex(
      (m) => m && m.kind === 'link' && m.declared === declared
    );
    if (!s.inputFile || idx < 0) {
      wx.showToast({ title: '关联数据不存在', icon: 'none' });
      setTimeout(() => wx.navigateBack({ fail: () => wx.reLaunch({ url: '/pages/index/index' }) }), 600);
      return;
    }
    this._declared = declared;
    this._mappingIndex = idx;
    this._shownCount = PAGE_SIZE;
    const colName = s.inputFile.headers[declared] || '第 ' + (declared + 1) + ' 列';
    this.setData({
      title: '匹配关联 · ' + truncate(colName, 8),
      colName,
      note: '将输入列「' + truncate(colName, 10) + '」的取值映射为您习惯的名称'
    });
    this.refresh();
  },

  onShow() {
    this.refresh();
  },

  onUnload() {
    // 退出不丢草稿（IT-05）：改动已实时写入 relationDraft
    store.flushDraft();
  },

  /** 根据映射 entries + 草稿重建视图与进度（草稿缺失时回退到已提交的 entries 值） */
  refresh() {
    const s = store.snapshot();
    const m = s.mappings[this._mappingIndex];
    if (!m || m.kind !== 'link') return;
    const draft = s.relationDraft[this._declared] || {};
    // 显示值：优先取草稿（未提交的实时输入），草稿无记录时回退到已提交的 entries 值
    const all = (m.entries || []).map((en) => ({
      k: en.k,
      v: draft[en.k] !== undefined ? draft[en.k] : en.v || ''
    }));
    const kw = String(this.data.keyword || '').trim().toLowerCase();
    let list = all;
    if (kw) {
      list = all.filter(
        (en) =>
          String(en.k).toLowerCase().indexOf(kw) >= 0 ||
          String(en.v).toLowerCase().indexOf(kw) >= 0
      );
    }
    const filled = all.filter((en) => en.v && en.v !== '').length;
    const shown = list.slice(0, Math.max(this._shownCount, PAGE_SIZE));
    this._allCount = all.length;
    this._filledCount = filled;
    this.setData({
      total: all.length,
      filled,
      percent: all.length ? Math.round((filled / all.length) * 100) : 0,
      filtered: shown,
      hasMore: list.length > shown.length
    });
  },

  onReachBottom() {
    if (!this.data.hasMore) return;
    const list = this.data.filtered;
    const patch = {};
    const all = this.currentList();
    const start = list.length;
    const next = Math.min(all.length, start + PAGE_SIZE);
    for (let j = start; j < next; j++) {
      patch['filtered[' + j + ']'] = all[j];
    }
    this._shownCount = next;
    patch.hasMore = next < all.length;
    this.setData(patch);
  },

  currentList() {
    const s = store.snapshot();
    const m = s.mappings[this._mappingIndex];
    if (!m || m.kind !== 'link') return [];
    const draft = s.relationDraft[this._declared] || {};
    const all = (m.entries || []).map((en) => ({ k: en.k, v: draft[en.k] || en.v || '' }));
    const kw = String(this.data.keyword || '').trim().toLowerCase();
    if (!kw) return all;
    return all.filter(
      (en) =>
        String(en.k).toLowerCase().indexOf(kw) >= 0 ||
        String(en.v).toLowerCase().indexOf(kw) >= 0
    );
  },

  onSearch(e) {
    this._shownCount = PAGE_SIZE;
    this.setData({ keyword: e.detail.value }, () => this.refresh());
  },

  /**
   * 值输入：实时写 relationDraft 并更新进度。
   * 进度按"该键界面上之前的值是否为空"±1（A、B、C 每键最多计 1 项，与字符数无关）；
   * 界面之前的值 = 草稿值（未提交的实时输入），草稿无记录时回退到已提交的 entries 值。
   */
  onValueInput(e) {
    const k = e.currentTarget.dataset.k;
    const v = String(e.detail.value || '').slice(0, VALUE_MAX);
    const s = store.snapshot();
    const prev = s.relationDraft[this._declared] || {};
    const m = s.mappings[this._mappingIndex];
    const entry = m && m.entries ? m.entries.find((en) => en.k === k) : null;
    const prevDisplay = prev[k] !== undefined ? prev[k] : entry && entry.v ? entry.v : '';
    const wasEmpty = !(prevDisplay && prevDisplay !== '');
    const nowEmpty = !(v && v !== '');
    store.setRelationDraft(this._declared, k, v);
    const delta = wasEmpty && !nowEmpty ? 1 : !wasEmpty && nowEmpty ? -1 : 0;
    if (delta !== 0) {
      const filled = Math.max(0, Math.min(this._allCount, this._filledCount + delta));
      this._filledCount = filled;
      this.setData({
        filled,
        percent: this._allCount ? Math.round((filled / this._allCount) * 100) : 0
      });
    }
  },

  /** 铅笔图标：聚焦该键的输入框 */
  onFocus(e) {
    this.setData({ focusKey: String(e.currentTarget.dataset.k) });
  },

  onValueBlur() {
    this.setData({ focusKey: '' });
    store.flushDraft();
  },

  /** 完成填写：提交 entries（未填写项写空串），触发 relationcommit 返回映射页 */
  onFinish() {
    const s = store.snapshot();
    const m = s.mappings[this._mappingIndex];
    if (!m || m.kind !== 'link') return;
    const draft = s.relationDraft[this._declared] || {};
    // 生效值：草稿优先，草稿无记录时保留已提交的 entries 值（重进不丢数据）
    const valueOf = (en) => (draft[en.k] !== undefined ? draft[en.k] : en.v || '');
    const unfilled = (m.entries || []).filter((en) => !(valueOf(en) && valueOf(en) !== '')).length;
    const commit = () => {
      m.entries = (m.entries || []).map((en) => ({ k: en.k, v: valueOf(en) }));
      store.patch(this._mappingIndex, m);
      store.emit('relationcommit', { declared: this._declared });
      store.flushDraft();
      wx.navigateBack({
        fail: () => wx.reLaunch({ url: '/pages/mapping/mapping' })
      });
    };
    if (unfilled > 0) {
      wx.showModal({
        title: '还有 ' + unfilled + ' 项未填写',
        content: '未填写项导出时将写为空，确定完成填写？',
        confirmText: '完成',
        success: (res) => {
          if (res.confirm) {
            logger.info('relation-commit', { unfilled });
            commit();
          }
        }
      });
      return;
    }
    commit();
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
