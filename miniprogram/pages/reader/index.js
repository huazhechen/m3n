const clockLabel = seconds => {
  const whole = Math.max(0, Math.floor(seconds))
  return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0')
}

Page({
  data: {
    title: '乐谱', notation: 'staff', paged: true, keepAwake: true, wakeSupported: false, dynamicsEnabled: true, measureNumbers: false, showLyrics: true, hasLyrics: false, loading: true, error: '', pageIndex: 0, pageCount: 0,
    tones: [], toneIndex: 1, toneLabel: '钢琴', audioError: '',
    canvasHeight: 1, playing: false, starting: false, exporting: false, position: '', duration: '',
  },
  onLoad({ slug }) {
    this.slug = slug
    this.initializeSettings()
  },
  initializeSettings() {
    try {
      this.settings = require('../../shared/reader-settings')
      const { readSetting, isPlaybackTone, PLAYBACK_TONES } = this.settings
      const savedTone = readSetting('m3n:playback-tone', 'piano')
      const tone = isPlaybackTone(savedTone) ? savedTone : 'piano'
      const toneIndex = PLAYBACK_TONES.findIndex(option => option.value === tone)
      this.setData({
        toneIndex, toneLabel: PLAYBACK_TONES[toneIndex].label,
        notation: readSetting('m3n:notation-mode', 'staff') === 'movable' ? 'movable' : 'staff',
        paged: readSetting('m3n:render-mode', 'paged') !== 'continuous',
        keepAwake: readSetting('m3n:keep-awake', '1') === '1',
        wakeSupported: typeof wx.setKeepScreenOn === 'function',
        dynamicsEnabled: readSetting('m3n:dynamics-enabled', '1') === '1',
        measureNumbers: readSetting('m3n:measure-numbers', '0') === '1',
        tones: PLAYBACK_TONES,
      })
      return true
    } catch (error) {
      this.setData({ loading: false, error: '阅读设置加载失败：' + (error.message || '请重试') })
      return false
    }
  },
  writeSetting(key, value) {
    this.settings?.writeSetting(key, value)
  },
  onShow() { this.visible = true; if (!this.data.loading) this.syncKeepAwake() },
  onReady() { if (this.settings) this.initializeCanvases() },
  initializeCanvases() {
    try {
      this.createSelectorQuery().select('#score').fields({ node: true, size: true })
        .select('#export').fields({ node: true }).exec(([display, image]) => {
          if (this.closed) return
          if (!display?.node || !image?.node) {
            this.setData({ loading: false, error: '无法初始化谱面画布。' })
            return
          }
          this.canvas = display.node
          this.imageCanvas = image.node
          this.width = display.width
          this.renderScore()
        })
    } catch (error) {
      this.setData({ loading: false, error: '画布初始化失败：' + (error.message || '请重试') })
    }
  },
  retry() {
    if (!this.settings && !this.initializeSettings()) return
    if (this.canvas) this.renderScore()
    else this.initializeCanvases()
  },
  onResize() {
    if (!this.canvas) return
    this.createSelectorQuery().select('#score').boundingClientRect(bounds => {
      if (this.closed || !bounds?.width) return
      this.width = bounds.width
      if (!this.data.loading && !this.data.error) this.showPage(this.data.pageIndex)
    }).exec()
  },
  onHide() { this.visible = false; this.pause(); this.releaseKeepAwake() },
  onUnload() {
    this.closed = true
    this.playRequest = undefined
    this.releaseKeepAwake()
    this.cancelLayout?.()
    this.player?.destroy()
  },
  chooseNotation(event) {
    const notation = event.currentTarget.dataset.notation
    if (notation === this.data.notation) return
    this.setData({ notation, exportPath: '' })
    this.writeSetting('m3n:notation-mode', notation)
    this.renderScore()
  },
  async renderScore() {
    if (!this.canvas) return
    this.cancelLayout?.()
    let cancelled = false
    this.cancelLayout = () => { cancelled = true }
    this.setData({ loading: true, error: '', pageCount: 0 })
    try {
      const { readScore, scoreDisplayDocument } = require('../../shared/score')
      this.renderer ??= require('./rendering')
      const { layoutMiniScore } = this.renderer
      this.document ??= await readScore(this.slug)
      if (cancelled) return
      this.setData({ title: this.document.title || '乐谱', hasLyrics: this.document.lyrics.length > 0 })
      this.layouts ??= {}
      const { notation, paged, measureNumbers, showLyrics } = this.data
      const key = [notation, paged, measureNumbers, showLyrics].join(':')
      const signal = { throwIfAborted() { if (cancelled) throw new Error('排版已取消') } }
      const layout = this.layouts[key] ?? await layoutMiniScore(scoreDisplayDocument(this.document, showLyrics), notation, this.canvas.getContext('2d'), signal, { paged, measureNumbers })
      if (cancelled) return
      this.layout = layout
      this.layouts = { [key]: layout }
      this.showPage(0)
      this.syncKeepAwake()
    } catch (error) {
      if (!cancelled) this.setData({ loading: false, error: error.message || '乐谱加载失败，请重试。' })
    }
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
    const { scoreImageSize, drawScorePage } = this.renderer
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
  toggleReadingSetting(event) {
    const name = event.currentTarget.dataset.setting
    const keys = { paged: 'm3n:render-mode', keepAwake: 'm3n:keep-awake', dynamicsEnabled: 'm3n:dynamics-enabled', measureNumbers: 'm3n:measure-numbers', showLyrics: null }
    if (!Object.prototype.hasOwnProperty.call(keys, name)) return
    const enabled = !this.data[name]
    this.setData({ [name]: enabled })
    if (keys[name]) this.writeSetting(keys[name], name === 'paged' ? (enabled ? 'paged' : 'continuous') : (enabled ? '1' : '0'))
    if (name === 'keepAwake') this.syncKeepAwake()
    if (['paged', 'measureNumbers', 'showLyrics'].includes(name)) {
      this.setData({ exportPath: '' })
      this.renderScore()
    }
  },
  syncKeepAwake() {
    if (!this.data.wakeSupported || this.closed || this.visible === false) return
    const enabled = this.data.keepAwake && !this.data.loading && !this.data.error
    wx.setKeepScreenOn({ keepScreenOn: enabled, fail: () => {
      if (!this.closed && enabled) {
        this.setData({ keepAwake: false })
        wx.showToast({ title: '屏幕常亮设置失败', icon: 'none' })
      }
    } })
  },
  releaseKeepAwake() {
    if (this.data.wakeSupported) wx.setKeepScreenOn({ keepScreenOn: false })
  },
  goHome() { wx.reLaunch({ url: '/pages/library/index' }) },
  previousPage() { this.showPage(this.data.pageIndex - 1) },
  nextPage() { this.showPage(this.data.pageIndex + 1) },
  pause() {
    this.playRequest = undefined
    this.player?.pause()
    if (this.data.playing || this.data.starting) this.setData({ playing: false, starting: false })
  },
  chooseTone(event) {
    const index = Number(event.detail.value)
    const tone = this.data.tones[index]
    if (!tone || index === this.data.toneIndex) return
    const restart = this.data.playing || this.data.starting
    this.pause()
    this.setData({ toneIndex: index, toneLabel: tone.label, audioError: '' })
    this.writeSetting('m3n:playback-tone', tone.value)
    if (restart) this.togglePlay()
  },
  async togglePlay() {
    if (this.data.playing || this.data.starting) { this.pause(); return }
    const request = {}
    this.playRequest = request
    this.setData({ starting: true, audioError: '' })
    try {
      if (typeof wx.createWebAudioContext !== 'function') throw new Error('当前微信版本不支持音频播放。')
      const { compilePlayback, createAudioContext, createRealtimePlayer } = require('../../shared/runtime')
      this.performance ??= compilePlayback(this.document)
      this.player ??= createRealtimePlayer(this.performance, createAudioContext(), {
        onTime: (seconds, duration) => {
          if (this.closed || !this.visible) return
          const position = clockLabel(seconds), end = clockLabel(duration)
          if (this.data.position !== position || this.data.duration !== end) this.setData({ position, duration: end })
        },
        dynamicsEnabled: () => this.data.dynamicsEnabled,
        onEnded: () => { if (!this.closed) this.setData({ playing: false, starting: false }) },
      })
      const playing = await this.player.play(this.data.tones[this.data.toneIndex].value)
      if (!this.closed && this.playRequest === request) this.setData({ playing, starting: false })
    } catch (error) {
      if (this.closed || this.playRequest !== request) return
      this.player?.destroy()
      this.player = undefined
      this.setData({ playing: false, starting: false, audioError: error.message || '音频启动失败，请重试。' })
    }
  },
  async exportPng() {
    if (this.data.exporting || this.data.loading || this.data.error || !this.layout) return
    this.setData({ exporting: true })
    try {
      const { scoreImageSize, drawScorePage } = this.renderer
      const page = this.layout.continuous()
      const { width, height } = scoreImageSize(page, 1800)
      const canvas = this.imageCanvas
      canvas.width = width
      canvas.height = height
      drawScorePage(canvas.getContext('2d'), page, width, height)
      const path = await new Promise((resolve, reject) => wx.canvasToTempFilePath({
        canvas, width, height, destWidth: width, destHeight: height, fileType: 'png',
        success: ({ tempFilePath }) => resolve(tempFilePath), fail: reject,
      }))
      if (this.closed) return
      wx.previewImage({ urls: [path], showmenu: false,
        fail: () => wx.showToast({ title: '无法预览 PNG', icon: 'none' }),
      })
      // Keep the local file available after closing the preview.
      this.setData({ exportPath: path })
    } catch {
      if (!this.closed) wx.showToast({ title: 'PNG 导出失败，请重试', icon: 'none' })
    } finally {
      this.imageCanvas.width = 1
      this.imageCanvas.height = 1
      if (!this.closed) this.setData({ exporting: false })
    }
  },
  savePng() {
    if (!this.data.exportPath) return
    wx.saveImageToPhotosAlbum({
      filePath: this.data.exportPath,
      success: () => wx.showToast({ title: '已保存到相册' }),
      fail: ({ errMsg }) => {
        if (!errMsg?.includes('auth deny') && !errMsg?.includes('authorize no response')) {
          wx.showToast({ title: '保存失败，请重试', icon: 'none' })
          return
        }
        wx.showModal({
          content: '请在设置中允许保存到相册。',
          confirmText: '去设置',
          success: ({ confirm }) => { if (confirm) wx.openSetting() },
        })
      },
    })
  },
})
