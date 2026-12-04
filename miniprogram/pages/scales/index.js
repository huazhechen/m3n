const { harmonicaScale, harmonicaLayout, HARMONICA_KEYS, degreeLabel, actionLabel, drawHarmonicaDiagram, HARMONICA_FIFTHS, difficultyColor } = require('../../shared/scales')
const tunings = [
  { key: 'standard', label: '标准' }, { key: 'c6', label: 'C6' },
  { key: 'diminished', label: '减音阶' }, { key: 'full-blow-draw', label: '全吹吸' },
]

Page({
  data: { keys: HARMONICA_KEYS, keyIndex: 0, tunings, tuningIndex: 0, notes: [], layout: [], transitions: [], descending: [], keyScores: [], diagramHeight: 180, error: '' },
  onLoad() { this.updateScale() },
  onReady() { this.measureDiagram() },
  onResize() { this.measureDiagram() },
  onUnload() { this.closed = true },
  measureDiagram() {
    this.createSelectorQuery().select('#harmonica').fields({ node: true, size: true }).exec(([result]) => {
      if (this.closed || !result?.node || !result.width) return
      this.diagramCanvas = result.node
      this.diagramWidth = result.width
      this.drawDiagram()
    })
  },
  drawDiagram() {
    if (!this.diagramCanvas) return
    let dpr = 1
    try { dpr = (typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo() : wx.getSystemInfoSync()).pixelRatio || 1 } catch {}
    const width = this.diagramWidth, height = width * 312 / 618
    this.setData({ diagramHeight: height }, () => {
      if (this.closed) return
      this.diagramCanvas.width = Math.ceil(width * dpr)
      this.diagramCanvas.height = Math.ceil(height * dpr)
      const context = this.diagramCanvas.getContext('2d')
      context.scale(dpr, dpr)
      drawHarmonicaDiagram(context, this.data.keyIndex, this.data.tunings[this.data.tuningIndex].key, width)
    })
  },
  changeKey(event) { this.setData({ keyIndex: Number(event.currentTarget?.dataset?.index ?? event.detail.value) }); this.updateScale() },
  changeTuning(event) { this.setData({ tuningIndex: Number(event.currentTarget?.dataset?.index ?? event.detail.value) }); this.updateScale() },
  updateScale() {
    const key = this.data.keyIndex
    const tuning = this.data.tunings[this.data.tuningIndex].key
    const scale = harmonicaScale(key, tuning)
    const layout = harmonicaLayout(tuning).map(action => ({
      ...action, breathLabel: action.breath === 'blow' ? '吹' : '吸', keyLabel: action.pressed ? '按键' : '',
      degree: degreeLabel(action.midi, key),
    }))
    const edgeLabels = edge => ({ from: actionLabel(edge.from), to: actionLabel(edge.to), score: Math.round(edge.score) })
    const transitions = scale.diagramTransitions.map(edgeLabels)
    const descending = scale.diagramDescending.map(edgeLabels)
    const keyScores = HARMONICA_FIFTHS.map(index => { const score = harmonicaScale(index, tuning).total; return { index, label: HARMONICA_KEYS[index], score, color: difficultyColor(score) } })
    this.setData({ notes: scale.notes.map(note => ({ ...note, degree: degreeLabel(note.midi, key), actionLabels: note.actions.map(actionLabel).join(' / ') })), layout, transitions, descending, keyScores })
    this.drawDiagram()
  },
})
