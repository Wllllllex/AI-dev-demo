/**
 * utils/version.js —— 版本号单一来源
 * 每批改动发布时（建立 mini-programs Version\V<版本号>_<日期> 快照的同时）
 * 更新 VERSION 与 BUILD_DATE，页面显示随之自动同步，无需改动 WXML。
 */
const VERSION = 'V1.6'; // 与 mini-programs Version\V1.6_2026-12-06 对应
const BUILD_DATE = '2026-12-06';

module.exports = { VERSION, BUILD_DATE };
