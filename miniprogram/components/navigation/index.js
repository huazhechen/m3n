Component({
  properties: {
    title: { type: String, value: '乐谱库' },
    home: { type: Boolean, value: false },
    tools: { type: Boolean, value: false },
  },
  data: { top: 0, height: 44, right: 100, open: false },
  lifetimes: {
    attached() { this.measure() },
  },
  pageLifetimes: {
    resize() { this.measure() },
    hide() { this.setData({ open: false }) },
  },
  methods: {
    measure() {
      const windowInfo = wx.getWindowInfo()
      const capsule = wx.getMenuButtonBoundingClientRect()
      const top = windowInfo.statusBarHeight || 0
      this.setData({
        top,
        height: Math.max(44, capsule.bottom + capsule.top - 2 * top),
        right: windowInfo.windowWidth - capsule.left + 8,
      })
    },
    toggle() { this.setData({ open: !this.data.open }) },
    close() { this.setData({ open: false }) },
    goHome() {
      const pages = getCurrentPages()
      const previous = pages[pages.length - 2]
      if (previous && previous.route === 'pages/library/index') wx.navigateBack()
      else wx.reLaunch({ url: '/pages/library/index' })
    },
    openTool(event) {
      this.close()
      wx.navigateTo({ url: `/pages/${event.currentTarget.dataset.tool}/index` })
    },
  },
})
