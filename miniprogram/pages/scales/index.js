const { harmonicaScale, harmonicaLayout, HARMONICA_KEYS, degreeLabel, actionLabel } = require('../../shared/runtime')
const tunings = [
  { key: 'standard', label: '标准' }, { key: 'c6', label: 'C6' },
  { key: 'diminished', label: '减音阶' }, { key: 'full-blow-draw', label: '全吹吸' },
]

Page({
  data: { keys: HARMONICA_KEYS, keyIndex: 0, tunings, tuningIndex: 0, notes: [], layout: [], transitions: [], descending: [], keyScores: [] },
  onLoad() { this.updateScale() },
  changeKey(event) { this.setData({ keyIndex: Number(event.detail.value) }); this.updateScale() },
  changeTuning(event) { this.setData({ tuningIndex: Number(event.detail.value) }); this.updateScale() },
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
    const keyScores = HARMONICA_KEYS.map((label, index) => ({ label, score: harmonicaScale(index, tuning).total }))
    this.setData({ notes: scale.notes.map(note => ({ ...note, degree: degreeLabel(note.midi, key), actionLabels: note.actions.map(actionLabel).join(' / ') })), layout, transitions, descending, keyScores })
  },
})
