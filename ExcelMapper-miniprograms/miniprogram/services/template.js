/**
 * services/template.js —— 模板服务（SDD 4.7）
 * 接口：list() / get(id) / save(tpl) / remove(id) / match(sign)
 * save 前校验名称长度与重名、模板数量（≤50，超出 E07）；成功后写明细再更新索引。
 * match 先比对 sign，命中后校验 outHeaders 与 mappings 长度一致，不一致视为损坏跳过（E08 累计）。
 */
const storage = require('../utils/storage');
const { AppError } = require('../utils/error');
const logger = require('../utils/logger');
const signature = require('../domain/signature');
const store = require('../utils/store');

const LIMIT = 50; // 模板数量上限
const NAME_MAX = 20; // 名称 1—20 字符

function readIndex() {
  const index = storage.get(storage.KEYS.TPL_INDEX, []);
  return Array.isArray(index) ? index : [];
}

/** 索引条目结构校验 */
function validIndexEntry(e) {
  return !!(e && typeof e.id === 'string' && typeof e.name === 'string' && typeof e.columnCount === 'number');
}

/**
 * 模板列表（默认按 usedAt 降序，"最近使用"）
 * @returns {{templates:Array, skipped:number}}
 */
function list() {
  let skipped = 0;
  const templates = readIndex().filter((e) => {
    if (validIndexEntry(e)) return true;
    skipped++;
    return false;
  });
  templates.sort((a, b) => (b.usedAt || 0) - (a.usedAt || 0));
  return { templates, skipped };
}

/** 单模板明细读取与结构校验（损坏返回 null 并计入 skipped） */
function getSafe(id) {
  const d = storage.get(storage.KEYS.tpl(id), null);
  if (!d || !Array.isArray(d.outHeaders) || !Array.isArray(d.mappings)) return null;
  if (d.outHeaders.length !== d.mappings.length) return null;
  if (!d.outHeaders.length || typeof d.name !== 'string') return null;
  // 补齐可能缺失的字段
  return {
    id: d.id || id,
    name: d.name,
    outHeaders: d.outHeaders,
    inHeaders: Array.isArray(d.inHeaders) ? d.inHeaders : [],
    mappings: d.mappings.map((m, i) => store.cloneMapping(m, i)),
    sign: typeof d.sign === 'string' ? d.sign : '',
    createdAt: d.createdAt || 0,
    usedAt: d.usedAt || 0,
    columnCount: d.outHeaders.length
  };
}

function get(id) {
  const d = getSafe(id);
  if (!d) throw new AppError('E08', 1);
  return d;
}

function genId() {
  let rand = '';
  for (let i = 0; i < 4; i++) rand += Math.floor(Math.random() * 36).toString(36);
  return Date.now() + rand;
}

/**
 * 保存模板
 * @param {{name:string, outHeaders:string[], inHeaders:string[], mappings:Array}} tpl
 * @returns {string} id
 * @throws Error 名称校验文案 / E07 数量上限
 */
function save(tpl) {
  const name = String(tpl.name || '').trim();
  if (!name) throw new Error('请输入模板名称');
  if (Array.from(name).length > NAME_MAX) throw new Error('模板名称不超过 20 字');
  if (!Array.isArray(tpl.outHeaders) || !tpl.outHeaders.length) throw new Error('输出表头为空，无法保存');

  const index = readIndex();
  if (index.length >= LIMIT) {
    logger.warn('E07', { count: index.length });
    throw new AppError('E07');
  }
  if (index.some((e) => e.name === name)) throw new Error('模板名称已存在，请换一个名字');

  const now = Date.now();
  const id = genId();
  const detail = {
    id,
    name,
    outHeaders: tpl.outHeaders.slice(),
    inHeaders: (tpl.inHeaders || []).slice(),
    mappings: tpl.outHeaders.map((h, i) => store.cloneMapping(tpl.mappings[i] || {}, i)),
    sign: signature.sign(tpl.outHeaders, tpl.inHeaders || []),
    createdAt: now,
    usedAt: now,
    columnCount: tpl.outHeaders.length
  };
  index.push({
    id,
    name,
    columnCount: detail.columnCount,
    usedAt: now,
    createdAt: now,
    sign: detail.sign
  });
  // 先写明细，后写索引（SDD 3.4）
  if (!storage.saveTemplate(detail, index)) throw new AppError('E09');
  logger.info('tpl-saved', { id, columns: detail.columnCount });
  return id;
}

/** 删除模板：先删索引、后删明细（SDD 3.4） */
function remove(id) {
  const index = readIndex().filter((e) => e.id !== id);
  storage.removeTemplate(id, index);
  if (store.snapshot().templateId === id) {
    store.snapshot().templateId = '';
    store.snapshot().templateName = '';
  }
  logger.info('tpl-removed', { id });
}

/** 更新"最近使用"时间戳 */
function touch(id) {
  const index = readIndex();
  const entry = index.find((e) => e.id === id);
  if (!entry) return;
  entry.usedAt = Date.now();
  storage.set(storage.KEYS.TPL_INDEX, index);
}

/**
 * 按签名检索模板（自动套用）
 * @param {string} signValue 签名
 * @returns {{template:Object|null, skipped:number}}
 */
function match(signValue) {
  if (!signValue) return { template: null, skipped: 0 };
  let skipped = 0;
  const index = readIndex();
  for (let i = 0; i < index.length; i++) {
    const entry = index[i];
    if (!validIndexEntry(entry) || entry.sign !== signValue) continue;
    const detail = getSafe(entry.id);
    if (!detail || detail.sign !== signValue) {
      skipped++; // 模板结构损坏，跳过该条并累计（E08）
      logger.warn('E08', { id: entry.id });
      continue;
    }
    return { template: detail, skipped };
  }
  return { template: null, skipped };
}

/** 重命名 */
function rename(id, nextName) {
  const name = String(nextName || '').trim();
  if (!name) throw new Error('请输入模板名称');
  if (Array.from(name).length > NAME_MAX) throw new Error('模板名称不超过 20 字');
  const detail = getSafe(id);
  if (!detail) throw new AppError('E08', 1);
  const index = readIndex();
  if (index.some((e) => e.id !== id && e.name === name)) throw new Error('模板名称已存在，请换一个名字');
  detail.name = name;
  const entry = index.find((e) => e.id === id);
  if (entry) entry.name = name;
  if (!storage.saveTemplate(detail, index)) throw new AppError('E09');
  return name;
}

/**
 * 历史绑定（推荐加分用）：取最近 5 个模板中的同名字段绑定
 * @returns {Array<{need:string, source:string}>}
 */
function historyBindings(limit) {
  const max = limit || 5;
  const { templates } = list();
  const out = [];
  for (let i = 0; i < templates.length && out.length < 200; i++) {
    if (i >= max) break;
    const d = getSafe(templates[i].id);
    if (!d) continue;
    d.outHeaders.forEach((h, j) => {
      const m = d.mappings[j];
      if (m && m.kind === 'map' && m.source !== null && d.inHeaders[m.source] !== undefined) {
        out.push({ need: h, source: String(d.inHeaders[m.source]) });
      }
    });
  }
  return out;
}

/* ---------------- 分享模板导入（V1.5） ---------------- */

function sharedIndex(v, inLen) {
  if (typeof v !== 'number' || Math.floor(v) !== v || v < 0) return null;
  return v < inLen ? v : null;
}

/** 内容指纹：表头 + 全部映射规则；用于避免重复导入同一分享模板 */
function contentKey(tpl) {
  return JSON.stringify({
    o: tpl.outHeaders,
    i: tpl.inHeaders,
    m: (tpl.mappings || []).map((m) => [
      m.kind,
      m.source,
      m.value,
      m.declared,
      // 空对应值与"未命中"等价，分享编解码会省略，这里一并归一化
      (m.entries || []).filter((e) => e && e.v !== '' && e.v !== null && e.v !== undefined),
      m.conv ? m.conv.op : null,
      m.conv ? m.conv.v : null
    ])
  });
}

/** 分享来源属于外部输入，先做字段与下标范围校验再入库 */
function sanitizeShared(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.outHeaders)) return null;
  if (!raw.outHeaders.length || raw.outHeaders.length > 60) return null;

  const outHeaders = raw.outHeaders.map((h) => String(h === null || h === undefined ? '' : h).slice(0, 100));
  const inHeaders = (Array.isArray(raw.inHeaders) ? raw.inHeaders : [])
    .slice(0, 60)
    .map((h) => String(h === null || h === undefined ? '' : h).slice(0, 100));
  const sourceMaps = Array.isArray(raw.mappings) ? raw.mappings : [];

  const mappings = outHeaders.map((h, i) => {
    const m = store.cloneMapping(sourceMaps[i] || {}, i);
    if (m.kind === 'map') {
      m.source = sharedIndex(m.source, inHeaders.length);
      if (m.source === null) m.kind = 'none';
      if (!m.conv || !m.conv.op || !m.conv.v) m.conv = null;
    } else if (m.kind === 'fixed') {
      m.source = null;
      m.declared = null;
      m.entries = [];
      m.conv = null;
      m.value = String(m.value || '').slice(0, 100);
    } else if (m.kind === 'seq') {
      m.source = null;
      m.declared = null;
      m.entries = [];
      m.conv = null;
    } else if (m.kind === 'link') {
      m.declared = sharedIndex(m.declared, inHeaders.length);
      m.source = null;
      m.conv = null;
      if (m.declared === null) {
        m.kind = 'none';
        m.entries = [];
      } else {
        m.entries = (m.entries || []).slice(0, 500).map((e) => ({ k: String(e.k), v: String(e.v) }));
      }
    } else {
      m.kind = 'none';
      m.source = null;
      m.declared = null;
      m.entries = [];
      m.conv = null;
    }
    return m;
  });

  const rawName = Array.from(String(raw.name || '').trim() || '分享的模板').slice(0, NAME_MAX).join('');
  return { name: rawName, outHeaders, inHeaders, mappings };
}

/** 同名时自动加「（分享）」后缀，保证名称唯一且不超过 20 字 */
function uniqueName(base, index) {
  if (!index.some((e) => e.name === base)) return base;
  for (let n = 1; n < 100; n++) {
    const suffix = n === 1 ? '（分享）' : '（分享' + n + '）';
    const head = Array.from(base).slice(0, NAME_MAX - Array.from(suffix).length).join('');
    const name = head + suffix;
    if (!index.some((e) => e.name === name)) return name;
  }
  return base;
}

/**
 * 导入分享模板：自动录入模板库后返回可套用的模板
 * - 已有相同签名（同一套匹配规则）的模板：直接复用并更新最近使用时间；
 * - 模板库已满或写入失败：返回临时模板（id 为空），仍可当场套用。
 * @param {{name:string, outHeaders:string[], inHeaders:string[], mappings:Array}} raw
 * @returns {{template:Object, created:boolean, full:boolean}}
 */
function importShared(raw) {
  const tpl = sanitizeShared(raw);
  if (!tpl) throw new Error('分享的模板数据不完整');

  const signValue = signature.sign(tpl.outHeaders, tpl.inHeaders);
  const key = contentKey(tpl);
  const index = readIndex();
  for (let i = 0; i < index.length; i++) {
    if (index[i].sign !== signValue) continue;
    const existing = getSafe(index[i].id);
    if (!existing || contentKey(existing) !== key) continue;
    index[i].usedAt = Date.now();
    storage.set(storage.KEYS.TPL_INDEX, index);
    return { template: existing, created: false, full: false };
  }

  const now = Date.now();
  const detail = {
    id: genId(),
    name: uniqueName(tpl.name, index),
    outHeaders: tpl.outHeaders,
    inHeaders: tpl.inHeaders,
    mappings: tpl.mappings,
    sign: signValue,
    createdAt: now,
    usedAt: now,
    columnCount: tpl.outHeaders.length
  };

  if (index.length >= LIMIT) {
    detail.id = '';
    return { template: detail, created: false, full: true };
  }

  index.push({
    id: detail.id,
    name: detail.name,
    columnCount: detail.columnCount,
    usedAt: now,
    createdAt: now,
    sign: detail.sign
  });
  if (!storage.saveTemplate(detail, index)) {
    detail.id = '';
    return { template: detail, created: false, full: true };
  }
  logger.info('tpl-shared-imported', { columns: detail.columnCount });
  return { template: detail, created: true, full: false };
}

module.exports = {
  LIMIT,
  list,
  get,
  getSafe,
  save,
  remove,
  touch,
  match,
  rename,
  historyBindings,
  importShared
};
