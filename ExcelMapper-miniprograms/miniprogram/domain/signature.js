/**
 * domain/signature.js —— 模板签名（SDD 4.7）
 * sign = hash32(outHeaders.join("\u0001") + "#" + sorted(unique(inHeaders.map(trim))).join("\u0001"))
 * 单向计算，32 位十六进制字符，只用于本地比对，不用于安全场景。
 */

const SEEDS = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b];

/** FNV-1a 变体：不同种子得到 4 组独立的 32 位滚动哈希 */
function fnv1a(str, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function hash32hex(str) {
  let out = '';
  for (let i = 0; i < SEEDS.length; i++) {
    const h = fnv1a(str, SEEDS[i]);
    out += ('00000000' + h.toString(16)).slice(-8);
  }
  return out; // 32 位十六进制
}

function trimHeader(h) {
  return h === null || h === undefined ? '' : String(h).trim();
}

function sign(outHeaders, inHeaders) {
  const o = (outHeaders || []).map(trimHeader).join('\u0001');
  const ins = Array.from(new Set((inHeaders || []).map(trimHeader))).sort();
  return hash32hex(o + '#' + ins.join('\u0001'));
}

module.exports = { sign, hash32hex };
