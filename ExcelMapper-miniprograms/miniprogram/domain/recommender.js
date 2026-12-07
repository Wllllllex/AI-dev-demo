/**
 * domain/recommender.js —— 表头归一化与推荐（SDD 4.3）
 * normalize：去空格、全角转半角、去括号及括号内内容、去常见单位与符号、转小写
 * score：完全相同 100；一方包含另一方 80；二元组 Dice ≥0.6 记 60—80；历史同名字段绑定 +15
 * 只输出一条且分数 ≥60 才给出（"最佳匹配"）。
 */

const BRACKET_RE = /[[\]{}()（）【】〔］｛｝〈〉《》「」『』]/g;
const PAIRED_BRACKET_RE = /([（(【\[〔｛{][^）)】\]〕｝}]*[）)】\]〕｝}])/g;
const SYMBOL_RE = /[·•，。、：；！？～＄￥％＾＆＊－＋＝｜＼／‘’“”…—＿．,.;:!?~$%^&*+\-=|\\/'"`_@#]/g;
const UNIT_RE = /(千克|公斤|千米|公里|厘米|毫米|毫升|毫克|万吨|金额|单价|数量|单位)/g;

/** 归一化 s：用于比较，不改动原表头 */
function normalize(s) {
  let str = s === null || s === undefined ? '' : String(s);
  // 去首尾与中间空格
  str = str.replace(/\s+/g, '');
  // 全角转半角
  str = str.replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
  str = str.replace(/\u3000/g, '');
  // 去掉括号及括号内内容（先成对后单字符，多次执行处理嵌套残片）
  str = str.replace(PAIRED_BRACKET_RE, '');
  str = str.replace(BRACKET_RE, '');
  // 去常见单位
  str = str.replace(UNIT_RE, '');
  // 去常见符号
  str = str.replace(SYMBOL_RE, '');
  return str.toLowerCase();
}

function bigrams(s) {
  if (s.length < 2) return s ? [s] : [];
  const out = [];
  for (let i = 0; i < s.length - 1; i++) out.push(s.slice(i, i + 2));
  return out;
}

/** 字符二元组 Dice 相似度 */
function dice(a, b) {
  const A = bigrams(a);
  const B = bigrams(b);
  if (!A.length || !B.length) return 0;
  const map = {};
  B.forEach((g) => {
    map[g] = (map[g] || 0) + 1;
  });
  let inter = 0;
  A.forEach((g) => {
    if (map[g]) {
      inter++;
      map[g]--;
    }
  });
  return (2 * inter) / (A.length + B.length);
}

/** 评分 a、b 为原始表头文本 */
function score(a, b) {
  const na = normalize(a);
  const nb = normalize(b);
  if (!na || !nb) return 0;
  if (na === nb) return 100;
  if (na.indexOf(nb) >= 0 || nb.indexOf(na) >= 0) return 80;
  const d = dice(na, nb);
  if (d >= 0.6) return Math.round(60 + ((20 * (d - 0.6)) / 0.4));
  return 0;
}

/**
 * 推荐：suggest(need, candidates, history)
 * @param {string} need 输出列名
 * @param {Array<{index:number, name:string}>} candidates 输入列
 * @param {Array<{need:string, source:string}>} [history] 历史模板中的同名字段绑定
 * @returns {Array<{index:number, score:number}>} 最多 1 条
 */
function suggest(need, candidates, history) {
  if (!need || !candidates || !candidates.length) return [];
  const hitHistory = (name) => {
    if (!history || !history.length) return false;
    const n = normalize(name);
    const nn = normalize(need);
    return history.some((h) => normalize(h.need) === nn && normalize(h.source) === n);
  };
  let best = null;
  for (let i = 0; i < candidates.length; i++) {
    const cand = candidates[i];
    if (!cand || !cand.name) continue;
    let s = score(need, cand.name);
    if (hitHistory(cand.name)) s += 15;
    if (!best || s > best.score) best = { index: cand.index, score: s };
  }
  // 只有最高分 ≥60 才输出，且只输出一条
  return best && best.score >= 60 ? [best] : [];
}

module.exports = { normalize, score, dice, suggest };
