const { createAudioContext, createPracticeMetronome } = require('../../shared/runtime')
const beatOptions = [2, 3, 4, 5, 6, 7, 8, 9, 12]
const dots = beats => Array.from({ length: beats }, (_, index) => index)

Page({
  data: { bpm: 80, beats: 4, beatIndex: 2, beatOptions, dots: dots(4), currentBeat: -1, running: false, starting: false },
  onHide() { this.stop() },
  onUnload() { this.closed = true; this.player?.destroy() },
  changeTempo(event) {
    this.stop()
    this.setData({ bpm: Number(event.detail.value) })
  },
  changeBeats(event) {
    this.stop()
    const beatIndex = Number(event.detail.value)
    const beats = beatOptions[beatIndex]
    this.setData({ beats, beatIndex, dots: dots(beats) })
  },
  stop() {
    this.startRequest = undefined
    this.player?.stop()
    this.setData({ running: false, starting: false, currentBeat: -1 })
  },
  async toggle() {
    if (this.data.running || this.data.starting) { this.stop(); return }
    const request = {}
    this.startRequest = request
    try {
      this.setData({ starting: true })
      this.player ??= createPracticeMetronome(createAudioContext(), currentBeat => this.setData({ currentBeat }))
      const running = await this.player.start(this.data.bpm, this.data.beats)
      if (!this.closed && this.startRequest === request) this.setData({ running, starting: false })
    } catch (error) {
      if (this.closed || this.startRequest !== request) return
      this.player?.destroy()
      this.player = undefined
      this.stop()
      wx.showToast({ title: error.message || '音频启动失败', icon: 'none' })
    }
  },
})
