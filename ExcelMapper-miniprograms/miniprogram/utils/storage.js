/**
 * utils/storage.js —— 存储封装（SDD 3.4 表 11）
 * 键位：xcx_tpl_index / xcx_tpl_<id> / xcx_config / xcx_draft
 * 写入采用"先写主键、后写索引"，删除采用"先删索引、后删明细"。
 */
const KEYS = {
  TPL_INDEX: 'xcx_tpl_index',
  CONFIG: 'xcx_config',
  DRAFT: 'xcx_draft',
  tpl(id) {
    return 'xcx_tpl_' + id;
  }
};

function get(key, defaultValue) {
  try {
    const v = wx.getStorageSync(key);
    return v === '' || v === undefined || v === null ? defaultValue : v;
  } catch (e) {
    return defaultValue;
  }
}

function set(key, value) {
  try {
    wx.setStorageSync(key, value);
    return true;
  } catch (e) {
    return false;
  }
}

function remove(key) {
  try {
    wx.removeStorageSync(key);
    return true;
  } catch (e) {
    return false;
  }
}

/** 模板明细 + 索引一起落盘（先明细后索引） */
function saveTemplate(detail, indexArray) {
  const okDetail = set(KEYS.tpl(detail.id), detail);
  const okIndex = set(KEYS.TPL_INDEX, indexArray);
  return okDetail && okIndex;
}

/** 删除模板（先索引后明细） */
function removeTemplate(id, indexArray) {
  const okIndex = set(KEYS.TPL_INDEX, indexArray);
  remove(KEYS.tpl(id));
  return okIndex;
}

module.exports = { KEYS, get, set, remove, saveTemplate, removeTemplate };
