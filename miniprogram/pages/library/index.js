const { searchCatalog } = require('../../shared/runtime')

Page({
  data: { query: '', scores: [], loading: true, error: '' },
  onLoad() { this.search() },
  onUnload() { this.pendingSearch = undefined },
  onInput(event) { this.setData({ query: event.detail.value }); this.search() },
  async search() {
    const search = searchCatalog(this.data.query)
    this.pendingSearch = search
    if (!this.data.scores.length) this.setData({ loading: true, error: '' })
    try {
      const scores = await search
      if (this.pendingSearch === search) this.setData({ scores, loading: false })
    } catch (error) {
      if (this.pendingSearch === search) this.setData({ loading: false, error: error.message || '曲库加载失败，请重试。' })
    }
  },
  retry() { this.search() },
  openScore(event) { wx.navigateTo({ url: `/pages/reader/index?slug=${encodeURIComponent(event.currentTarget.dataset.slug)}` }) },
})
