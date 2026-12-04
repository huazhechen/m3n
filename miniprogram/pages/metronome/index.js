const {
  createAudioContext, createPracticeMetronome, readSetting, writeSetting, METRONOME_BEATS, defaultAccents,
  PRACTICE_TIME_KEY, readPracticeDays, addPracticeTime, formatPracticeTime, localDay,
} = require('../../shared/runtime')
const labels = { strong: '重', weak: '轻', silent: '无' }
const nextSound = { strong: 'weak', weak: 'silent', silent: 'strong' }

Page({
  data: { bpm: 60, beats: 4, beatOptions: METRONOME_BEATS, accents: [], currentBeat: -1, running: false, starting: false, today: '00:00:00', total: '00:00:00', error: '' },
  onLoad() {
    const bpm = Number(readSetting('m3n:metronome-bpm', '60'))
    this.days = readPracticeDays({ getItem: key => readSetting(key, '{}') })
    this.setData({ bpm: Number.isInteger(bpm) && bpm >= 10 && bpm <= 360 ? bpm : 60 })
    this.setAccents(defaultAccents(4))
    this.updateTotals()
  },
  onHide() { this.stop() },
  onUnload() { this.stop(); this.closed = true; this.player?.destroy() },
  changeTempo(event) { this.setTempo(Number(event.detail.value)) },
  stepTempo(event) { this.setTempo(this.data.bpm + Number(event.currentTarget.dataset.step)) },
  setTempo(value) {
    const bpm = Math.max(10, Math.min(360, Math.round(value)))
    this.setData({ bpm })
    writeSetting('m3n:metronome-bpm', String(bpm))
    this.player?.update({ bpm, accents: this.data.accents.map(item => item.sound) })
  },
  changeBeats(event) { this.setAccents(defaultAccents(Number(event.currentTarget.dataset.beats))) },
  changeAccent(event) {
    const index = Number(event.currentTarget.dataset.index)
    this.setAccents(this.data.accents.map((item, beat) => beat === index ? nextSound[item.sound] : item.sound))
  },
  setAccents(accents) {
    this.setData({ beats: accents.length, accents: accents.map(sound => ({ sound, label: labels[sound] })), currentBeat: -1 })
    this.player?.update({ bpm: this.data.bpm, accents })
  },
  updateTotals() {
    this.setData({ today: formatPracticeTime(this.days[localDay(new Date())] || 0), total: formatPracticeTime(Object.values(this.days).reduce((sum, value) => sum + value, 0)) })
  },
  saveTime() {
    if (this.recordedAt === undefined) return
    const now = Date.now()
    const audio = this.player.elapsedSeconds
    const duration = Math.max(0, Math.min(now - this.recordedAt, (audio - this.recordedAudio) * 1000))
    this.days = addPracticeTime(this.days, now - duration, now)
    this.recordedAt = now
    this.recordedAudio = audio
    if (!writeSetting(PRACTICE_TIME_KEY, JSON.stringify(this.days))) this.setData({ error: '练习时间暂存于本次页面，设备未能保存。' })
    this.updateTotals()
  },
  stop() {
    this.startRequest = undefined
    this.saveTime()
    this.recordedAt = undefined
    clearInterval(this.practiceTimer)
    this.player?.stop()
    this.setData({ running: false, starting: false, currentBeat: -1 })
  },
  async toggle() {
    if (this.data.running || this.data.starting) { this.stop(); return }
    const request = {}
    this.startRequest = request
    try {
      this.setData({ starting: true, error: '' })
      this.player ??= createPracticeMetronome(createAudioContext(), currentBeat => { if (!this.closed) this.setData({ currentBeat }) })
      const running = await this.player.start(this.data.bpm, this.data.beats, this.data.accents.map(item => item.sound))
      if (!this.closed && this.startRequest === request) {
        this.setData({ running, starting: false })
        if (running) {
          this.player.update({ bpm: this.data.bpm, accents: this.data.accents.map(item => item.sound) })
          this.recordedAt = Date.now()
          this.recordedAudio = this.player.elapsedSeconds
          this.practiceTimer = setInterval(() => this.saveTime(), 1000)
        }
      }
    } catch (error) {
      if (this.closed || this.startRequest !== request) return
      this.stop()
      this.player?.destroy()
      this.player = undefined
      this.setData({ error: error.message || '音频启动失败，请重试。' })
    }
  },
})
