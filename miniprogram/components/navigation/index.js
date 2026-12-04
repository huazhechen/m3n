const build = require('../../shared/build-info')

Component({
  options: { multipleSlots: true },
  properties: { menu: { type: String, value: '' } },
  data: { open: false, top: 0, height: 44, right: 100, buildHash: build.hash },
  lifetimes: {
    attached() { this.measure() },
  },
  pageLifetimes: {
    hide() { this.setData({ open: false }) },
    resize() { this.measure() },
  },
  methods: {
    toggle() { this.setData({ open: !this.data.open }) },
    openTool(event) {
      this.setData({ open: false })
      wx.navigateTo({ url: '/pages/' + event.currentTarget.dataset.tool + '/index' })
    },
    async checkNetwork() {
      this.setData({ open: false })
      const result = await require('../../network-check').checkConnection()
      wx.showModal({ title: result.ok ? 'request 连接成功' : 'request 连接失败', content: JSON.stringify(result), showCancel: false })
    },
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
