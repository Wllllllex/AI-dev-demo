/**
 * utils/store.js —— 轻量 store：会话状态（仅内存）+ 事件总线（SDD 2.1 状态管理、3.3 会话状态、4.9 事件与状态同步）
 *
 * 事件名固定：bindchange / propchange / relationcommit / templateapply / exportrequest
 * 每次变更后由页面调用 patch(index, mapping)，页面只更新受影响卡片的数据路径。
 * 映射改动实时同步草稿到 xcx_draft（防抖 500ms）。
 */
const storage = require('./storage');
const logger = require('./logger');

const DRAFT_DELAY = 500;

function emptyMapping(index) {
  return {
    index,
    kind: 'none',
    source: null, // kind=map 时的输入列下标
    value: '', // kind=fixed 时的固定值
    declared: null, // kind=link 时的声明列下标
    entries: [], // kind=link 时的关联映射 [{k, v}]
    conv: null // kind=map 时的折算规则 { op: +|-|*|/, v: 折算数值 }；null 表示不折算
  };
}

function cloneMapping(m, index) {
  return {
    index: typeof index === 'number' ? index : m.index,
    kind: m.kind || 'none',
    source: m.source === undefined ? null : m.source,
    value: m.value === undefined ? '' : m.value,
    declared: m.declared === undefined ? null : m.declared,
    entries: (m.entries || []).map((e) => ({ k: e.k, v: e.v })),
    conv: m.conv && m.conv.op ? { op: m.conv.op, v: String(m.conv.v) } : null
  };
}

function emptySession() {
  return {
    inputFile: null, // { name, size, rows, cols, headers[], samples[], aoa }
    outputName: '',
    outputHeaders: [],
    mappings: [],
    relationDraft: {}, // { [declared]: Record<string, string> }
    templateId: '',
    templateName: '',
    dirty: false
  };
}

let session = emptySession();
const listeners = {};
let draftTimer = null;

/* ---------------- 事件总线 ---------------- */

function on(event, fn) {
  if (!listeners[event]) listeners[event] = [];
  listeners[event].push(fn);
}

function off(event, fn) {
  const arr = listeners[event];
  if (!arr) return;
  const i = arr.indexOf(fn);
  if (i >= 0) arr.splice(i, 1);
}

function emit(event, payload) {
  const arr = listeners[event] || [];
  arr.forEach((fn) => {
    try {
      fn(payload);
    } catch (e) {
      logger.error('event-error', { event, msg: String(e && e.message) });
    }
  });
}

/* ---------------- 会话状态 ---------------- */

function snapshot() {
  return session;
}

function hasInput() {
  return !!(session.inputFile && session.inputFile.aoa);
}

function hasOutput() {
  return session.outputHeaders.length > 0;
}

/** 绑定输入文件（解析结果），并修正越界的列绑定 */
function applyInput(file) {
  const cols = file.cols;
  if (session.mappings.length) {
    session.mappings = session.mappings.map((m, i) =>
      m.kind === 'map' && m.source !== null && m.source >= cols ? emptyMapping(i) : m
    );
  }
  session.inputFile = {
    name: file.name,
    size: file.size,
    rows: file.rows,
    cols: file.cols,
    headers: file.headers,
    samples: file.samples,
    aoa: file.aoa
  };
  session.dirty = true;
  persistDraft();
}

/**
 * 绑定输出表头（来自文件解析或模板套用）
 * 已有的同位置绑定尽量保留，避免用户重复劳动。
 */
function applyOutput(headers, name, keepTemplate) {
  const olds = session.mappings;
  const inputCols = session.inputFile ? session.inputFile.cols : 0;
  session.outputHeaders = headers.slice();
  session.mappings = headers.map((h, i) => {
    const old = olds[i];
    if (old && old.kind === 'map' && old.source !== null && old.source < inputCols) {
      return cloneMapping(old, i);
    }
    return emptyMapping(i);
  });
  session.outputName = name || '';
  if (!keepTemplate) {
    session.templateId = '';
    session.templateName = '';
  }
  session.dirty = true;
  persistDraft();
}

/** 套用模板：整套 mappings + 输出表头一并替换（templateapply 事件） */
function applyTemplate(tpl) {
  session.outputHeaders = tpl.outHeaders.slice();
  session.mappings = tpl.outHeaders.map((h, i) => cloneMapping(tpl.mappings[i] || {}, i));
  session.templateId = tpl.id;
  session.templateName = tpl.name;
  session.outputName = tpl.name;
  session.dirty = true;
  persistDraft();
  emit('templateapply', { id: tpl.id, name: tpl.name });
}

/** 更新单个映射项（页面唯一入口），并同步草稿 */
function patch(index, mapping) {
  const m = cloneMapping(mapping, index);
  m.index = index;
  session.mappings[index] = m;
  session.dirty = true;
  persistDraft();
  return m;
}

/** 更新关联草稿分组 */
function setRelationDraft(declared, k, v) {
  const group = session.relationDraft[declared] || {};
  group[k] = v;
  session.relationDraft[declared] = group;
  session.dirty = true;
  persistDraft();
}

function getRelationDraft(declared) {
  return session.relationDraft[declared] || {};
}

/* ---------------- 草稿（xcx_draft）---------------- */

function draftPayload() {
  return {
    inputName: session.inputFile ? session.inputFile.name : '',
    outputName: session.outputName,
    outputHeaders: session.outputHeaders.slice(),
    mappings: session.mappings.map((m) => cloneMapping(m, m.index)),
    relationDraft: session.relationDraft,
    ts: Date.now()
  };
}

function persistDraft() {
  if (draftTimer) clearTimeout(draftTimer);
  draftTimer = setTimeout(flushDraft, DRAFT_DELAY);
}

function flushDraft() {
  if (draftTimer) {
    clearTimeout(draftTimer);
    draftTimer = null;
  }
  if (!session.mappings.length || !session.dirty) return;
  storage.set(storage.KEYS.DRAFT, draftPayload());
}

function loadDraft() {
  return storage.get(storage.KEYS.DRAFT, null);
}

/** 清空草稿标记（导出成功后调用，避免误恢复旧草稿，SDD 4.6） */
function clearDraft() {
  if (draftTimer) {
    clearTimeout(draftTimer);
    draftTimer = null;
  }
  storage.remove(storage.KEYS.DRAFT);
  session.dirty = false;
}

/** 判断草稿能否套到当前会话（同名输入文件 + 同输出表头） */
function draftMatches(draft) {
  return !!(
    draft &&
    session.inputFile &&
    draft.inputName === session.inputFile.name &&
    Array.isArray(draft.outputHeaders) &&
    draft.outputHeaders.join('\u0001') === session.outputHeaders.join('\u0001') &&
    Array.isArray(draft.mappings)
  );
}

/** 应用草稿的 mappings / relationDraft（跨冷启动恢复） */
function applyDraft(draft) {
  session.mappings = draft.mappings.map((m, i) => cloneMapping(m, i));
  const rd = {};
  Object.keys(draft.relationDraft || {}).forEach((k) => {
    rd[Number(k)] = draft.relationDraft[k];
  });
  session.relationDraft = rd;
  session.dirty = true;
}

function reset() {
  session = emptySession();
  clearDraft();
}

module.exports = {
  emptyMapping,
  cloneMapping,
  on,
  off,
  emit,
  snapshot,
  hasInput,
  hasOutput,
  applyInput,
  applyOutput,
  applyTemplate,
  patch,
  setRelationDraft,
  getRelationDraft,
  persistDraft,
  flushDraft,
  loadDraft,
  clearDraft,
  draftMatches,
  applyDraft,
  reset
};
