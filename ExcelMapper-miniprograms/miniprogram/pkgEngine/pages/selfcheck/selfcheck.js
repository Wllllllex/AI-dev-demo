/**
 * pkgEngine/pages/selfcheck —— 引擎自检页（pkgEngine 分包诊断页）
 * 校验：SheetJS 分包异步加载、写→读回环、推荐评分、签名确定性。
 * 也用于验证 require.async 主包→分包加载是否就绪（E90 排查入口）。
 */
const parser = require('../../../domain/parser');
const writer = require('../../../domain/writer');
const recommender = require('../../../domain/recommender');
const signature = require('../../../domain/signature');
const share = require('../../../utils/share');

Page({
  data: {
    running: false,
    items: [] // { name, ok, detail }
  },

  async onRun() {
    if (this.data.running) return;
    this.setData({ running: true, items: [] });
    const items = [];
    const push = (name, ok, detail) => items.push({ name, ok, detail });

    // 1. 分包异步加载表格引擎
    let XLSX = null;
    let t0 = Date.now();
    try {
      XLSX = await parser.loadEngine();
      push('解析引擎加载', true, 'SheetJS ' + (XLSX.version || 'mini') + ' · ' + (Date.now() - t0) + 'ms');
    } catch (e) {
      push('解析引擎加载', false, e.message || '加载失败（E90）');
      this.setData({ items, running: false });
      return;
    }

    // 2. 写 → 读回环
    t0 = Date.now();
    try {
      const aoa = [
        ['列A', '列B', '列C'],
        ['1', '文本x', '2026-01-01'],
        ['2', '文本y', '2026-01-02']
      ];
      const buffer = await writer.toBuffer(aoa);
      const back = await parser.parse(buffer, {});
      const ok =
        back.headers.join('|') === aoa[0].join('|') && back.rows === aoa.length - 1;
      push(
        'xlsx 写入与解析回环',
        ok,
        (ok ? '通过' : '内容不一致') + ' · ' + buffer.byteLength + 'B · ' + (Date.now() - t0) + 'ms'
      );
    } catch (e) {
      push('xlsx 写入与解析回环', false, e.message || '失败');
    }

    // 3. 归一化与推荐评分
    t0 = Date.now();
    const s1 = recommender.score('客户名称', '客户　名称（全称）');
    const s2 = recommender.score('客户名称', '订单日期');
    const hit = recommender.suggest('客户名称', [{ index: 0, name: '客户全称' }, { index: 1, name: '订单日期' }], []);
    push(
      '推荐引擎',
      s1 === 100 && s2 === 0 && hit.length === 1 && hit[0].index === 0,
      '同义 ' + s1 + ' 分 · 无关 ' + s2 + ' 分 · 推荐命中第 1 列 · ' + (Date.now() - t0) + 'ms'
    );

    // 4. 签名确定性
    t0 = Date.now();
    const g1 = signature.sign(['客户', '订单'], ['A', 'B']);
    const g2 = signature.sign(['客户', '订单'], ['B', 'A']);
    push(
      '模板签名',
      g1 === g2 && g1.length === 32,
      '乱序一致 ' + (g1 === g2 ? '是' : '否') + ' · ' + g1.slice(0, 8) + '… · ' + (Date.now() - t0) + 'ms'
    );

    this.setData({ items, running: false });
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
