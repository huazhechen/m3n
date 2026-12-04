Page({
  data: { query: '', scores: [], loading: true, error: '', showGuide: false, groups: [], alphabetical: false, showIndex: false, indexEntries: [], indexCapacity: 24, indexAvailableHeight: 444, indexViewportHeight: 480, indexItemHeight: 18, indexFontSize: 13, indexDragging: false, indexPreview: '', indexActiveTarget: '', favoriteError: '', headerHeight: 160 },
  onLoad() {
    try {
      const app = getApp()
      if (app.globalData.fontDiagnosticPending) {
        app.globalData.fontDiagnosticPending = false
        wx.redirectTo({ url: '/pages/reader/font-diagnostic/index' })
        return
      }
    } catch { /* Ordinary startup also works without the optional diagnostic flag. */ }
    let dismissed = false
    try { dismissed = wx.getStorageSync('m3n:library-guide-dismissed') === true } catch { /* Keep the guide available when storage is unavailable. */ }
    this.setData({ showGuide: !dismissed })
    this.initializeLibrary()
  },
  initializeLibrary() {
    try {
      this.library = require('../../shared/library')
      this.favorites = this.library.readScoreFavorites()
      this.setData({ alphabetical: this.library.readSetting('m3n:library-view', 'category') === 'alphabetical' })
      this.search()
    } catch (error) {
      this.setData({ loading: false, error: '曲库启动失败：' + (error.message || String(error)) })
    }
  },
  onReady() { this.measureHeader() },
  onResize() { this.measureHeader() },
  measureHeader() {
    this.createSelectorQuery().select('.library-header').boundingClientRect(bounds => {
      if (!bounds) return
      const headerHeight = Math.ceil(bounds.height)
      let height = 640
      let bottomInset = 0
      try {
        const info = typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo() : wx.getSystemInfoSync()
        height = info.windowHeight || height
        if (info.safeArea) bottomInset = Math.max(0, (info.screenHeight || height) - info.safeArea.bottom)
      } catch { /* Keep a bounded index when device information is unavailable. */ }
      const indexAvailableHeight = Math.max(1, height - headerHeight - 36 - bottomInset)
      this.setData({ headerHeight, indexAvailableHeight, indexViewportHeight: Math.max(1, height - headerHeight) })
      if (this.library) this.regroup()
    }).exec()
  },
  dismissGuide() {
    this.setData({ showGuide: false })
    try { wx.setStorageSync('m3n:library-guide-dismissed', true) } catch { /* Dismissal still applies to this visit. */ }
  },
  onUnload() { this.pendingSearch = undefined },
  onInput(event) { this.setData({ query: event.detail.value }); this.search() },
  async search() {
    if (!this.library) return this.initializeLibrary()
    const search = this.library.searchCatalog(this.data.query)
    this.pendingSearch = search
    if (!this.data.scores.length) this.setData({ loading: true, error: '' })
    try {
      const scores = await search
      if (this.pendingSearch === search) { this.setData({ scores, loading: false, error: '' }); this.regroup() }
    } catch (error) {
      if (this.pendingSearch === search) this.setData({ loading: false, error: error.message || '曲库加载失败，请重试。' })
    }
  },
  regroup() {
    const groups = this.library.catalogGroups(this.data.scores, this.favorites, !this.data.alphabetical)
    const { entries: indexEntries, capacity: indexCapacity, itemHeight: indexItemHeight, fontSize: indexFontSize } = this.library.libraryIndexLayout(groups, this.data.indexAvailableHeight, this.data.alphabetical)
    this.setData({ groups, showIndex: this.data.scores.length >= 12, indexEntries, indexCapacity, indexItemHeight, indexFontSize, indexDragging: false, indexActiveTarget: '' })
  },
  toggleView() {
    if (!this.library) return
    const alphabetical = !this.data.alphabetical
    this.setData({ alphabetical })
    this.library.writeSetting('m3n:library-view', alphabetical ? 'alphabetical' : 'category')
    this.regroup()
  },
  toggleFavorite(event) {
    const key = `preset:${event.currentTarget.dataset.slug}`
    if (this.favorites.has(key)) this.favorites.delete(key)
    else this.favorites.add(key)
    this.setData({ favoriteError: this.library.writeScoreFavorites(this.favorites) ? '' : '收藏暂存于本次页面，设备未能保存。' })
    this.regroup()
  },
  jumpToScore(event) {
    wx.pageScrollTo({ selector: '#' + event.currentTarget.dataset.target, offsetTop: -this.data.headerHeight, duration: 0 })
  },
  indexTouchStart(event) {
    this.setData({ indexDragging: true, indexActiveTarget: '' })
    this.indexTouchMove(event)
  },
  indexTouchMove(event) {
    if (!this.data.indexDragging) return
    const touch = event.touches?.[0]
    if (!touch || !this.data.indexEntries.length) return
    const index = this.library.libraryIndexPosition(touch.clientY, this.data.headerHeight + 12, this.data.indexItemHeight, this.data.indexEntries.length)
    const entry = this.data.indexEntries[index]
    if (entry.target === this.data.indexActiveTarget) return
    this.setData({ indexActiveTarget: entry.target, indexPreview: entry.label })
    wx.pageScrollTo({ selector: '#' + entry.target, offsetTop: -this.data.headerHeight, duration: 0 })
  },
  indexTouchEnd() { this.setData({ indexDragging: false, indexPreview: '' }) },
  retry() { this.initializeLibrary() },
  openFontDiagnostics() { wx.navigateTo({ url: '/pages/reader/font-diagnostic/index' }) },
  openScore(event) { wx.navigateTo({ url: `/pages/reader/index?slug=${encodeURIComponent(event.currentTarget.dataset.slug)}` }) },
})
