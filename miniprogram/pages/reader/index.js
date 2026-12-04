Page({
  data: {
    title: '乐谱', notation: 'staff', loading: true, error: '', fontDiagnostics: '',
    pageIndex: 0, pageCount: 0, canvasHeight: 1, fontsReady: false,
  },
  onLoad({ slug }) {
    this.slug = slug
    this.initializeSettings()
  },
  initializeSettings() {
    try {
      this.settings = require('../../shared/library')
      this.setData({ notation: this.settings.readSetting('m3n:notation-mode', 'staff') === 'movable' ? 'movable' : 'staff' })
      return true
    } catch (error) {
      this.setData({ loading: false, error: '阅读设置加载失败：' + (error.message || '请重试') })
      return false
    }
  },
  onReady() { if (this.settings) this.initializeCanvas() },
  async initializeCanvas() {
    try {
      await require('../../shared/fonts').registerMiniFonts()
      if (this.closed) return
      this.setData({ fontsReady: true }, () => this.createSelectorQuery().select('#score').fields({ node: true, size: true }).exec(([display]) => {
        if (this.closed) return
        if (!display?.node) {
          this.setData({ loading: false, error: '无法初始化谱面画布。' })
          return
        }
        this.canvas = display.node
        this.width = display.width
        this.renderScore()
      }))
    } catch (error) {
      this.showError('画布初始化失败：' + (error.message || '请重试'))
    }
  },
  retry() {
    if (!this.settings && !this.initializeSettings()) return
    this.canvas = undefined
    this.layouts = undefined
    this.setData({ fontsReady: false, loading: true, error: '', fontDiagnostics: '' }, () => this.initializeCanvas())
  },
  onResize() {
    if (!this.canvas) return
    this.createSelectorQuery().select('#score').boundingClientRect(bounds => {
      if (this.closed || !bounds?.width) return
      this.width = bounds.width
      if (!this.data.loading && !this.data.error) this.showPage(this.data.pageIndex)
    }).exec()
  },
  onUnload() { this.closed = true; this.cancelLayout?.() },
  chooseNotation(event) {
    if (this.data.loading) return
    const notation = event.currentTarget.dataset.notation
    if (notation === this.data.notation) return
    this.setData({ notation })
    this.settings?.writeSetting('m3n:notation-mode', notation)
    this.renderScore()
  },
  async renderScore() {
    if (!this.canvas) return
    this.cancelLayout?.()
    let cancelled = false
    this.cancelLayout = () => { cancelled = true }
    this.setData({ loading: true, error: '', fontDiagnostics: '', pageCount: 0 })
    try {
      const { readScore } = require('../../shared/score')
      this.scoreRenderer ??= require('./rendering')
      const { layoutMiniScore } = this.scoreRenderer
      this.document ??= await readScore(this.slug)
      if (cancelled) return
      this.setData({ title: this.document.title || '乐谱' })
      this.layouts ??= {}
      const notation = this.data.notation
      const signal = { throwIfAborted() { if (cancelled) throw new Error('排版已取消') } }
      const layout = this.layouts[notation] ?? await layoutMiniScore(this.document, notation, this.canvas.getContext('2d'), signal)
      if (cancelled) return
      this.layout = layout
      this.layouts = { [notation]: layout }
      this.showPage(0)
    } catch (error) {
      if (!cancelled) this.showError(error.message || '乐谱加载失败，请重试。')
    }
  },
  showError(message) {
    this.setData({ loading: false, error: message, fontDiagnostics: '' }, () => {
      if (message.includes('字体')) this.collectFontDiagnostics()
    })
  },
  collectFontDiagnostics() {
    const error = this.data.error
    const lines = []
    try {
      const build = require('../../shared/build-info')
      const fonts = require('../../shared/fonts').inspectMiniFonts(this.canvas?.getContext('2d'))
      const widths = values => values.map(value => value.toFixed(1)).join('/')
      lines.push('构建：' + build.hash, '微信：' + fonts.wechat + '；基础库：' + fonts.sdk,
        '设备：' + [fonts.platform, fonts.system, fonts.model].filter(Boolean).join(' '),
        '字体回调：' + Object.entries(fonts.registration).map(([family, status]) => family + '=' + status).join('；'))
      for (const probe of fonts.canvas) lines.push('原生 ' + probe.requested + '：' + widths(probe.widths) + '（实际 ' + probe.selected + '）')
      for (const attempt of fonts.offline || []) lines.push(attempt.source + '：' + attempt.status + (attempt.widths ? '；测量 ' + widths(attempt.widths) : ''))
      lines.push('预期字宽：67.1/42.2；所有候选均来自代码包，无联网')
    } catch (failure) { lines.push('诊断读取失败：' + failure.message) }
    const finish = boxes => {
      if (this.closed || this.data.error !== error) return
      const values = boxes?.map(box => box.width).filter(value => typeof value === 'number') || []
      this.setData({ fontDiagnostics: lines.concat('WebView 字宽：' + (values.length ? values.map(value => value.toFixed(1)).join('/') : '不可用')).join('\n') })
    }
    try { this.createSelectorQuery().selectAll('.font-probe').boundingClientRect(finish).exec() }
    catch { finish([]) }
  },
  openFontDiagnostics() { wx.navigateTo({ url: '/pages/reader/font-diagnostic/index' }) },
  copyFontDiagnostics() {
    if (this.data.fontDiagnostics) wx.setClipboardData({ data: this.data.error + '\n' + this.data.fontDiagnostics })
  },
  showPage(pageIndex) {
    const page = this.layout?.pages[pageIndex]
    if (!page) return
    if (!this.width) {
      this.setData({ loading: false, error: '无法获取谱面宽度。' })
      return
    }
    const canvasHeight = Math.ceil(this.width * page.height / page.width)
    let ratio = 1
    try {
      const info = typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo() : wx.getSystemInfoSync()
      ratio = Math.min(3, info.pixelRatio || 1)
    } catch { /* Drawing remains available without device information. */ }
    const { scoreImageSize, drawScorePage } = this.scoreRenderer
    const { width, height } = scoreImageSize(page, this.width * ratio)
    this.setData({ pageIndex, pageCount: this.layout.pages.length, canvasHeight, loading: false }, () => {
      if (this.closed || this.data.pageIndex !== pageIndex || this.data.loading) return
      if (this.layout?.pages[pageIndex] !== page) return
      try {
        this.canvas.width = width
        this.canvas.height = height
        drawScorePage(this.canvas.getContext('2d'), page, width, height)
      } catch (error) {
        this.setData({ error: error.message || '谱面绘制失败，请重试。' })
      }
    })
  },
  previousPage() { if (!this.data.loading && this.data.pageIndex > 0) this.showPage(this.data.pageIndex - 1) },
  nextPage() { if (!this.data.loading && this.data.pageIndex + 1 < this.data.pageCount) this.showPage(this.data.pageIndex + 1) },
})
