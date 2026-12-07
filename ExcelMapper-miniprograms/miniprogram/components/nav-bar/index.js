/**
 * components/nav-bar —— 自定义导航栏（返回箭头 + 居中标题 + 右侧插槽）
 * 右侧插槽自动避开胶囊按钮区域。
 * V1.6：电脑端保留顶部安全区、导航高度固定 44px（不采信误报的胶囊尺寸）；
 *   支持 compact 收起导航，避免与企微窗口标题栏重复。
 */
function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

Component({
  options: {
    multipleSlots: true
  },
  properties: {
    title: { type: String, value: '' },
    showBack: { type: Boolean, value: true },
    /** 是否在文档流中占位（fixed 导航 + 等高占位块） */
    placeholder: { type: Boolean, value: true },
    /** 覆盖导航背景色（透明头部场景用） */
    bg: { type: String, value: '' },
    /** 收起导航（电脑端窗口标题栏已显示页面名时使用，避免重复标题） */
    compact: { type: Boolean, value: false }
  },
  data: {
    statusBarHeight: 20,
    navHeight: 44,
    rightInset: 96 // 右侧缩进（避开胶囊），px
  },
  lifetimes: {
    attached() {
      let statusBarHeight = 20;
      let navHeight = 44;
      let rightInset = 96;
      let platform = '';
      let win = {};
      try {
        win = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
        const device = wx.getDeviceInfo ? wx.getDeviceInfo() : win;
        platform = String((device && device.platform) || '').toLowerCase();
      } catch (e) {
        /* 保底默认值 */
      }
      const isPC = platform === 'windows' || platform === 'mac' || platform === 'devtools';
      if (isPC) {
        // 电脑端保留框架给出的顶部安全区（拖拽区），导航高度统一 44px。
        // 企微电脑版的胶囊接口返回的是窗口按钮，按原公式会算出过小的高度，导致标题压到分界线。
        statusBarHeight = clamp(Number(win.statusBarHeight) || 0, 0, 160);
        navHeight = 44;
        try {
          const menu = wx.getMenuButtonBoundingClientRect
            ? wx.getMenuButtonBoundingClientRect()
            : null;
          if (menu && menu.width > 0 && menu.left > 0 && win.windowWidth) {
            rightInset = clamp(win.windowWidth - menu.left + 8, 80, 160);
          }
        } catch (e) {
          /* 保底默认值 */
        }
      } else {
        try {
          statusBarHeight = clamp(Number(win.statusBarHeight) || 20, 0, 80);
          const menu = wx.getMenuButtonBoundingClientRect
            ? wx.getMenuButtonBoundingClientRect()
            : null;
          // 只在胶囊矩形可信时采用；否则保持 44px 默认高度
          if (menu && menu.height > 0 && menu.width > 0 && menu.left > 0 && menu.top >= statusBarHeight - 1) {
            const h = (menu.top - statusBarHeight) * 2 + menu.height;
            if (h >= 36 && h <= 72) navHeight = h;
            if (win.windowWidth) {
              rightInset = clamp(win.windowWidth - menu.left + 8, 80, 160);
            }
          }
        } catch (e) {
          /* 保底默认值 */
        }
      }
      this.setData({ statusBarHeight, navHeight, rightInset });
    }
  },
  methods: {
    onBack() {
      wx.navigateBack({
        fail: () => wx.reLaunch({ url: '/pages/index/index' })
      });
    }
  }
});
