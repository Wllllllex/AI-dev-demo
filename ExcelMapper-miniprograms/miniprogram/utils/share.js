/**
 * utils/share.js —— 小程序转发 / 朋友圈分享统一配置（V1.2）
 * 依据 UI 示意图标红的两个入口：右上角菜单「转发给朋友」「分享到朋友圈」。
 * 全部页面共用同一落地页（文件页）与封面图，普通分享不携带文件名、表头等用户数据。
 *
 * V1.5 模板分享：模板库卡片可把单个模板的匹配规则编码进分享路径，
 * 接收方点击卡片后由首页解码并自动录入模板库、直接套用。
 */
const lz = require('./lz');
const { truncate } = require('./format');

const SHARE_TITLE = 'Excel 表头映射：选文件、配对、一键导出';
const TIMELINE_TITLE = 'Excel 表头映射 · 三步整理 Excel 表格';
const SHARE_IMAGE = '/assets/share-cover.png'; // 5:4，小于 128KB（V1.2 新增）
const HOME_PATH = '/pages/index/index';

/** 模板分享路径 query 的字符上限（微信分享 path 一般不超过 2048 字符） */
const MAX_TEMPLATE_CODE = 1900;
const TEMPLATE_QUERY = 'from=tpl&tpl=';

/** 当前是否运行在企业微信（环境标识 wxwork） */
function isWxWork() {
  try {
    const app = getApp();
    if (app && app.globalData && app.globalData.isWxWork) return true;
  } catch (e) {
    /* getApp 未就绪时回退到系统信息判断 */
  }
  try {
    const info = wx.getSystemInfoSync ? wx.getSystemInfoSync() : {};
    return !!info && info.environment === 'wxwork';
  } catch (e) {
    return false;
  }
}

/** 转发给朋友：统一落到文件页，避免接收方进入缺少会话数据的页面 */
function appMessage() {
  return {
    title: SHARE_TITLE,
    path: HOME_PATH,
    imageUrl: SHARE_IMAGE
  };
}

/**
 * 分享到朋友圈：微信要求基础库 ≥ 2.11.3；
 * 企业微信无朋友圈入口，返回的配置不会生效，仅用于保持各页面菜单能力一致。
 */
function timeline() {
  return {
    title: TIMELINE_TITLE,
    query: '',
    imageUrl: SHARE_IMAGE
  };
}

/* ---------------- 模板分享编解码 ---------------- */

/** 把单个映射压缩成短字段对象（key 越短，压缩后越小） */
function compactMapping(m) {
  const kind = m && m.kind;
  if (kind === 'map' && m.source !== null && m.source !== undefined) {
    const out = { k: 'm', s: m.source };
    if (m.conv && m.conv.op) out.c = m.conv.op + '|' + m.conv.v;
    return out;
  }
  if (kind === 'fixed') return { k: 'f', v: String(m.value || '') };
  if (kind === 'seq') return { k: 's' };
  if (kind === 'link' && m.declared !== null && m.declared !== undefined) {
    // 空对应值（v 为空）与"未命中"输出一致，分享时省略以缩小分享路径
    const entries = (m.entries || [])
      .filter((e) => e && e.v !== '' && e.v !== null && e.v !== undefined)
      .map((e) => [String(e.k), String(e.v)]);
    return { k: 'l', d: m.declared, e: entries };
  }
  return { k: 'x' };
}

function toIndex(v) {
  return typeof v === 'number' && v >= 0 && v < 60 && Math.floor(v) === v ? v : null;
}

/** 分享用模板对象（服务层 getSafe 的返回结构或导入结果） */
function encodeTemplate(tpl) {
  if (!tpl || !Array.isArray(tpl.outHeaders) || !tpl.outHeaders.length) return '';
  const payload = {
    v: 1,
    n: String(tpl.name || '分享的模板'),
    o: tpl.outHeaders.map((h) => String(h === null || h === undefined ? '' : h)),
    i: (tpl.inHeaders || []).map((h) => String(h === null || h === undefined ? '' : h)),
    m: (tpl.mappings || []).map(compactMapping)
  };
  try {
    return lz.compress(JSON.stringify(payload));
  } catch (e) {
    return '';
  }
}

function canShareTemplate(tpl) {
  const code = encodeTemplate(tpl);
  return !!code && code.length <= MAX_TEMPLATE_CODE;
}

/** 生成「单个模板」的转发配置；模板过大时返回 null，由页面给出提示 */
function templateMessage(tpl) {
  const code = encodeTemplate(tpl);
  if (!code || code.length > MAX_TEMPLATE_CODE) return null;
  return {
    title: '模板「' + truncate(tpl.name || '分享的模板', 12) + '」· Excel 表头映射',
    path: HOME_PATH + '?' + TEMPLATE_QUERY + code,
    imageUrl: SHARE_IMAGE
  };
}

function expandMapping(c, index) {
  const m = {
    index,
    kind: 'none',
    source: null,
    value: '',
    declared: null,
    entries: [],
    conv: null
  };
  if (!c || typeof c !== 'object') return m;
  if (c.k === 'm') {
    const source = toIndex(c.s);
    if (source !== null) {
      m.kind = 'map';
      m.source = source;
      if (typeof c.c === 'string') {
        const sep = c.c.indexOf('|');
        const op = sep >= 0 ? c.c.slice(0, sep) : '';
        const v = sep >= 0 ? c.c.slice(sep + 1) : '';
        if ((op === '+' || op === '-' || op === '*' || op === '/') && v) {
          m.conv = { op, v: v.slice(0, 20) };
        }
      }
    }
  } else if (c.k === 'f') {
    m.kind = 'fixed';
    m.value = String(c.v === null || c.v === undefined ? '' : c.v).slice(0, 100);
  } else if (c.k === 's') {
    m.kind = 'seq';
  } else if (c.k === 'l') {
    const declared = toIndex(c.d);
    if (declared !== null) {
      m.kind = 'link';
      m.declared = declared;
      m.entries = (Array.isArray(c.e) ? c.e : []).slice(0, 1000).map((e) => ({
        k: String(e && e[0] !== undefined ? e[0] : ''),
        v: String(e && e[1] !== undefined ? e[1] : '')
      }));
    }
  }
  return m;
}

/**
 * 解码分享路径中的模板
 * @param {string} code compress 后的模板字符串
 * @returns {{name:string, outHeaders:string[], inHeaders:string[], mappings:Array}|null}
 */
function decodeTemplate(code) {
  if (!code || typeof code !== 'string') return null;
  let json = '';
  try {
    json = lz.decompress(code);
  } catch (e) {
    return null;
  }
  if (!json) return null;
  let payload;
  try {
    payload = JSON.parse(json);
  } catch (e) {
    return null;
  }
  if (!payload || payload.v !== 1 || !Array.isArray(payload.o)) return null;
  if (!payload.o.length || payload.o.length > 60) return null;

  const outHeaders = payload.o.map((h) => String(h === null || h === undefined ? '' : h));
  const inHeaders = (Array.isArray(payload.i) ? payload.i : [])
    .slice(0, 60)
    .map((h) => String(h === null || h === undefined ? '' : h));
  const sourceMaps = Array.isArray(payload.m) ? payload.m : [];
  const mappings = outHeaders.map((h, i) => expandMapping(sourceMaps[i], i));
  const rawName = typeof payload.n === 'string' ? payload.n.trim() : '';
  const name = Array.from(rawName || '分享的模板').slice(0, 20).join('');

  return { name, outHeaders, inHeaders, mappings };
}

module.exports = {
  SHARE_TITLE,
  TIMELINE_TITLE,
  SHARE_IMAGE,
  HOME_PATH,
  MAX_TEMPLATE_CODE,
  isWxWork,
  appMessage,
  timeline,
  encodeTemplate,
  canShareTemplate,
  templateMessage,
  decodeTemplate
};
