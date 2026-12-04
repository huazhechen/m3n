const build = require('../../shared/build-info')

Component({
  data: { top: 0, height: 44, right: 100, buildHash: build.hash },
  lifetimes: {
    attached() { this.measure() },
  },
  pageLifetimes: {
    resize() { this.measure() },
  },
  methods: {
    measure() {
      try {
        const windowInfo = typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo() : wx.getSystemInfoSync()
        const capsule = wx.getMenuButtonBoundingClientRect()
        const top = windowInfo.statusBarHeight || 0
        this.setData({
          top,
          height: Math.max(44, capsule.bottom + capsule.top - 2 * top),
          right: windowInfo.windowWidth - capsule.left + 8,
        })
      } catch { /* Keep the default header usable if device geometry is unavailable. */ }
    },
    goHome() {
      const pages = getCurrentPages()
      for (let index = pages.length - 1; index >= 0; index--) {
        if (pages[index].route !== 'pages/library/index') continue
        const delta = pages.length - 1 - index
        if (delta > 0) wx.navigateBack({ delta })
        return
      }
      wx.reLaunch({ url: '/pages/library/index' })
    },
  },
})
