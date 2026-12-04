const clockLabel = seconds => {
  const whole = Math.max(0, Math.floor(seconds))
  return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0')
}

Page({
  data: {
    toneOptions: false, transposeOptions: false, transposeLabel: 'C', fifthsHeight: 260, safeTop: 24, readingSettings: false, fontsReady: false, playbackSettings: false, immersive: false, follow: true, followDetached: false, progress: 0, bpm: 120, transpose: 0, metronome: false,
    title: '乐谱', notation: 'staff', paged: true, keepAwake: true, wakeSupported: false, dynamicsEnabled: true, measureNumbers: false, showLyrics: true, hasLyrics: false, loading: true, error: '', pageIndex: 0, pageCount: 0,
    tones: [], toneIndex: 1, toneLabel: '钢琴', audioError: '',
    canvasHeight: 1, playing: false, starting: false, exporting: false, position: '', duration: '',
  },
  onLoad({ slug }) {
    this.slug = slug
    this.visible = true
    try {
      const info = typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo() : wx.getSystemInfoSync()
      this.setData({ safeTop: Math.max(24, info.statusBarHeight || 0) })
    } catch { /* Retain a safe top inset on older clients. */ }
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
        metronome: readSetting('m3n:metronome-enabled', '0') === '1',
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
    this.setData({ fontsReady: false, loading: true, error: '' }, () => this.initializeCanvas())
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
    clearTimeout(this.scrollTimer)
    this.cancelLayout?.()
    this.player?.destroy()
    this.playbackScore?.destroy()
  },
  chooseNotation(event) {
    const notation = event.currentTarget.dataset.notation
    if (this.data.loading || notation === this.data.notation) return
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
      this.scoreRenderer ??= require('./rendering')
      const { layoutMiniScore } = this.scoreRenderer
      this.document ??= await readScore(this.slug)
      if (cancelled) return
      this.setData({ title: this.document.title || '乐谱', hasLyrics: this.document.lyrics.length > 0, transposeLabel: this.settings.transposeLabel(this.document.key, this.data.transpose) })
      if (!this.initialBpm) {
        const performance = require('../../shared/score').compilePlayback(this.document)
        this.initialBpm = (performance.tempos[0]?.qpm || 120) * (performance.meters[0]?.unit || 4) / 4
        const bpm = Number(this.settings.readSetting('m3n:playback-bpm', String(this.initialBpm)))
        this.setData({ bpm: Number.isFinite(bpm) ? Math.max(10, Math.min(360, bpm)) : this.initialBpm })
      }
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
  showError(message) { this.setData({ loading: false, error: message }) },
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
        drawScorePage(this.canvas.getContext('2d'), page, width, height, this.activeIds)
      } catch (error) {
        this.setData({ error: error.message || '谱面绘制失败，请重试。' })
      }
    })
  },
  toggleReadingSetting(event) {
    if (this.data.loading || this.data.exporting) return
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
  previousPage() { if (!this.data.loading) { this.setData({ followDetached: true }); this.showPage(this.data.pageIndex - 1) } },
  nextPage() { if (!this.data.loading) { this.setData({ followDetached: true }); this.showPage(this.data.pageIndex + 1) } },
  pause() {
    this.playRequest = undefined
    this.player?.pause()
    if (this.data.playing || this.data.starting) this.setData({ playing: false, starting: false })
  },
  chooseTone(event) {
    const index = Number(event.currentTarget?.dataset?.index ?? event.detail.value)
    const tone = this.data.tones[index]
    if (!tone || index === this.data.toneIndex) return
    const restart = this.data.playing || this.data.starting
    this.pause()
    this.setData({ toneIndex: index, toneLabel: tone.label, audioError: '', toneOptions: false })
    this.writeSetting('m3n:playback-tone', tone.value)
    if (restart) this.togglePlay()
  },
  preparePlayer() {
    if (this.player) return this.player
    if (typeof wx.createWebAudioContext !== 'function') throw new Error('当前微信版本不支持音频播放。')
    const runtime = require('../../shared/runtime')
    this.performance ??= runtime.compilePlayback(this.document)
    // Create and resume in the user gesture; assign ownership before any await.
    const context = runtime.createAudioContext()
    void Promise.resolve(context.resume()).catch(() => {})
    this.player = runtime.createRealtimePlayer(this.performance, context, {
      onTime: (seconds, duration) => {
        if (this.closed || !this.visible) return
        if (!this.seeking) this.setData({ position: clockLabel(seconds), duration: clockLabel(duration), progress: duration > 0 ? Math.round(seconds / duration * 1000) : 0 })
        this.updatePlaybackPosition(seconds)
      },
      dynamicsEnabled: () => this.data.dynamicsEnabled,
      onEnded: () => { if (!this.closed) this.setData({ playing: false, starting: false }) },
    })
    this.playbackScoreReady ??= runtime.NativePlaybackScore.create(this.document).then(score => {
      if (this.closed) score.destroy()
      else this.playbackScore = score
    })
    this.player.setTempo(this.data.bpm)
    this.player.setTranspose(this.data.transpose)
    this.player.setMetronomeEnabled(this.data.metronome)
    this.setData({ duration: clockLabel(this.player.duration) })
    return this.player
  },
  playbackFailed(error, request, player) {
    if (this.closed || this.playRequest !== request) return
    if (player === this.player) { player?.destroy(); this.player = undefined }
    this.setData({ playing: false, starting: false, audioError: error.message || '音频启动失败，请重试。' })
  },
  async togglePlay() {
    if (this.data.playing || this.data.starting) { this.pause(); return }
    if (this.data.loading || this.data.error || !this.document) return
    const request = {}
    this.playRequest = request
    this.setData({ starting: true, audioError: '' })
    let player
    try {
      player = this.preparePlayer()
      const playing = await player.play(this.data.tones[this.data.toneIndex].value)
      if (!this.closed && this.playRequest === request) this.setData({ playing, starting: false })
    } catch (error) { this.playbackFailed(error, request, player) }
  },
  toggleReadingSettings() { this.setData({ readingSettings: !this.data.readingSettings, playbackSettings: false }) },
  closeReadingSettings() { this.setData({ readingSettings: false }) },
  chooseReadingMode(event) {
    const paged = String(event.currentTarget.dataset.paged) === 'true'
    if (paged !== this.data.paged) this.toggleReadingSetting({ currentTarget: { dataset: { setting: 'paged' } } })
  },
  toggleToneOptions() { this.setData({ toneOptions: !this.data.toneOptions, transposeOptions: false }) },
  toggleTransposeOptions() {
    this.setData({ transposeOptions: !this.data.transposeOptions, toneOptions: false }, () => { if (this.data.transposeOptions) this.drawFifths() })
  },
  drawFifths() {
    this.createSelectorQuery().select('#fifths').fields({ node: true, size: true }).exec(([result]) => {
      if (this.closed || !this.data.transposeOptions || !result?.node || !result.width) return
      const canvas = result.node, width = result.width
      this.setData({ fifthsHeight: width }, () => {
        let ratio = 1
        try { ratio = (typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo() : wx.getSystemInfoSync()).pixelRatio || 1 } catch {}
        canvas.width = Math.ceil(width * ratio); canvas.height = Math.ceil(width * ratio)
        const context = canvas.getContext('2d'); context.scale(ratio, ratio)
        this.settings.drawFifths(context, this.document.key, this.data.transpose, width)
      })
    })
  },
  chooseFifths(event) {
    const touch = event.changedTouches?.[0] || event.detail
    if (!touch) return
    this.createSelectorQuery().select('#fifths').boundingClientRect(rect => {
      if (!rect || this.closed) return
      const x = (touch.clientX - rect.left) * 360 / rect.width - 180, y = (touch.clientY - rect.top) * 360 / rect.width - 180
      if (Math.hypot(x, y) < 74 || Math.hypot(x, y) > 172) return
      const index = (Math.round(Math.atan2(x, -y) * 6 / Math.PI) + 12) % 12
      const target = this.settings.circleKeyTarget(this.settings.CIRCLE_OF_FIFTHS[index][0], this.document.key)
      this.changeTranspose({ detail: { value: this.settings.nearestKeyTranspose(this.document.key, target) } })
    }).exec()
  },
  resetTranspose() { this.changeTranspose({ detail: { value: 0 } }) },
  togglePlaybackSettings() { this.setData({ playbackSettings: !this.data.playbackSettings, readingSettings: false }) },
  toggleImmersive() { this.setData({ immersive: !this.data.immersive, readingSettings: false, playbackSettings: false }) },
  changeTempo(event) {
    const value = Number(event.detail.value)
    if (!Number.isFinite(value)) return
    const bpm = Math.max(10, Math.min(360, Math.round(value)))
    this.setData({ bpm }); this.player?.setTempo(bpm)
    this.writeSetting('m3n:playback-bpm', String(bpm))
  },
  resetTempo() { this.changeTempo({ detail: { value: this.initialBpm || 120 } }) },
  changeTranspose(event) {
    const value = Number(event.detail.value)
    if (!Number.isFinite(value)) return
    const transpose = Math.max(-12, Math.min(12, Math.round(value)))
    this.setData({ transpose, transposeLabel: this.settings.transposeLabel(this.document.key, transpose) }); this.player?.setTranspose(transpose)
    if (this.data.transposeOptions) this.drawFifths()
  },
  toggleMetronome() {
    const metronome = !this.data.metronome
    this.setData({ metronome }); this.player?.setMetronomeEnabled(metronome)
    this.writeSetting('m3n:metronome-enabled', metronome ? '1' : '0')
  },
  async seekStart() {
    this.seeking = true
    this.resumeAfterSeek = this.data.playing
    this.pause()
  },
  seekPreview(event) { this.setData({ progress: Number(event.detail.value) }) },
  async seekEnd(event) {
    if (!this.seeking) this.seekStart()
    const progress = Math.max(0, Math.min(1000, Number(event.detail.value)))
    if (!Number.isFinite(progress) || this.data.loading || this.data.error) { this.seeking = false; return }
    const request = {}
    this.playRequest = request
    this.setData({ progress, starting: true, audioError: '' })
    let player
    try {
      player = this.preparePlayer()
      await player.setTone(this.data.tones[this.data.toneIndex].value)
      if (this.closed || this.playRequest !== request) return
      this.seeking = false
      player.seek(progress / 1000)
      this.setData({ starting: false })
      if (this.resumeAfterSeek) await this.togglePlay()
    } catch (error) { this.seeking = false; this.playbackFailed(error, request, player) }
  },
  updatePlaybackPosition(seconds) {
    if (!this.playbackScore || this.data.loading) return
    const elements = this.playbackScore.elementsAtTime(seconds * 1000)
    const key = JSON.stringify(elements)
    if (key === this.activeKey) return
    this.activeKey = key
    this.activeIds = elements
    const index = this.layout.pages.findIndex(page => require('./rendering').scorePageHasElements(page, elements))
    if (this.data.follow && !this.data.followDetached && index >= 0 && index !== this.data.pageIndex) this.showPage(index)
    else this.redrawPlayback()
    if (this.data.follow && !this.data.followDetached) this.scrollToActive()
  },
  redrawPlayback() {
    const page = this.layout?.pages[this.data.pageIndex]
    if (!page || !this.canvas) return
    this.scoreRenderer.drawScorePage(this.canvas.getContext('2d'), page, this.canvas.width, this.canvas.height, this.activeIds)
  },
  scrollToActive() {
    const page = this.layout?.pages[this.data.pageIndex]
    if (!page || !this.activeIds?.length) return
    const anchor = this.scoreRenderer.scoreElementAnchors(page, this.activeIds)[0]
    if (!anchor || this.scrollAnchor === anchor.y) return
    this.scrollAnchor = anchor.y
    this.createSelectorQuery().select('#score').boundingClientRect(bounds => {
      if (!bounds || this.closed || this.data.followDetached || !this.data.playing) return
      const info = typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo() : wx.getSystemInfoSync()
      const y = bounds.top + (anchor.y - page.y) * this.width / page.width
      const height = info.windowHeight || 700
      if (y > height * .25 && y < height * .7) return
      this.autoScrolling = true
      wx.pageScrollTo({ scrollTop: Math.max(0, (this.scrollTop || 0) + y - height * .35), duration: 0,
        complete: () => { clearTimeout(this.scrollTimer); this.scrollTimer = setTimeout(() => { this.autoScrolling = false }, 80) } })
    }).exec()
  },
  async seekScore(event) {
    if (this.data.loading || this.data.error || this.data.starting) return
    const touch = event.changedTouches?.[0] || event.detail
    const page = this.layout?.pages[this.data.pageIndex]
    if (!touch || !page) return
    this.createSelectorQuery().select('#score').boundingClientRect(async bounds => {
      if (!bounds || this.closed) return
      const x = (touch.clientX - bounds.left) * page.width / bounds.width + page.x
      const y = (touch.clientY - bounds.top) * page.width / bounds.width + page.y
      if (!Number.isFinite(x) || !Number.isFinite(y)) return
      const anchors = this.scoreRenderer.scoreElementAnchors(page)
      const point = anchors.reduce((best, item) => !best || Math.hypot(item.x - x, 2 * (item.y - y)) < Math.hypot(best.x - x, 2 * (best.y - y)) ? item : best, null)
      if (!point || Math.abs(point.y - y) > 50) return
      this.seekStart()
      try {
        this.preparePlayer()
        await this.playbackScoreReady
        if (this.closed) return
        const time = this.playbackScore.timeForElement(point.id)
        if (time >= 0) await this.seekEnd({ detail: { value: time / (this.player.duration * 1000) * 1000 } })
        else this.seeking = false
      } catch (error) { this.seeking = false; this.setData({ audioError: error.message || '无法定位播放位置' }) }
    }).exec()
  },
  onPageScroll(event) { this.scrollTop = event?.scrollTop || 0; if (this.data.playing && !this.autoScrolling) this.setData({ followDetached: true }) },
  resumeFollow() { this.setData({ followDetached: false }); this.activeKey = ''; this.updatePlaybackPosition(this.player?.currentTime || 0) },
  async exportPng() {
    if (this.data.exporting || this.data.loading || this.data.error || !this.layout) return
    this.setData({ exporting: true })
    try {
      const { scoreImageSize, drawScorePage } = this.scoreRenderer
      const page = this.layout.continuous()
      const { width, height } = scoreImageSize(page, 1800)
      const canvas = this.imageCanvas ??= await new Promise((resolve, reject) => {
        this.createSelectorQuery().select('#export').fields({ node: true }).exec(([result]) => {
          if (result?.node) resolve(result.node); else reject(new Error('无法创建导出画布'))
        })
      })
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
      if (this.imageCanvas) { this.imageCanvas.width = 1; this.imageCanvas.height = 1 }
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
