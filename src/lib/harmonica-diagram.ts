import { HARMONICA_KEYS, harmonicaLayout, harmonicaScale, isScaleTone, movableDegree, type HarmonicaAction, type HarmonicaTuning } from './harmonica-scales'
import { CIRCLE_OF_FIFTHS, keyPitchClass } from './transpose-key'

export const HARMONICA_TUNINGS = ['standard', 'c6', 'diminished', 'full-blow-draw'] as const
export const HARMONICA_FIFTHS = [...CIRCLE_OF_FIFTHS.slice(6), ...CIRCLE_OF_FIFTHS.slice(0, 6)].map(([key]) => keyPitchClass(key))
export const HARMONICA_TILE = 44
export const HARMONICA_VIEWBOX = { x: 0, y: 4, width: 618, height: 312 }
export function harmonicaPosition(action: HarmonicaAction) {
  return { x: 26 + (action.hole - 1) * 48, y: action.breath === 'blow' ? (action.pressed ? 16 : 74) : (action.pressed ? 258 : 200) }
}
export function harmonicaActionId(action: HarmonicaAction) { return `${action.hole}-${action.breath}-${action.pressed}` }
export function difficultyColor(score: number) {
  const progress = (Math.max(20, Math.min(150, score)) - 20) / 130
  return `oklch(82% 0.18 ${145 - 120 * progress})`
}

/** Both platforms use identical tile positions, connection lanes and curves. */
export function harmonicaDiagram(key: number, tuning: HarmonicaTuning) {
  const scale = harmonicaScale(key, tuning)
  const edges = [
    ...scale.diagramTransitions.map(edge => ({ ...edge, direction: scale.diagramDescending.some(back => harmonicaActionId(back.from) === harmonicaActionId(edge.to) && harmonicaActionId(back.to) === harmonicaActionId(edge.from)) ? 'both' : 'up' })),
    ...scale.diagramDescending.filter(edge => !scale.diagramTransitions.some(up => harmonicaActionId(up.from) === harmonicaActionId(edge.to) && harmonicaActionId(up.to) === harmonicaActionId(edge.from))).map(edge => ({ ...edge, direction: 'down' })),
  ]
  const spans = edges.map((edge, index) => {
    const from = harmonicaPosition(edge.from), to = harmonicaPosition(edge.to)
    return { index, x: from.x, low: Math.min(from.y, to.y) + HARMONICA_TILE + 2, high: Math.max(from.y, to.y) - 2, vertical: from.x === to.x, pitch: Math.min(edge.from.midi, edge.to.midi) }
  })
  return {
    title: `${HARMONICA_KEYS[key]} 大调`,
    tiles: harmonicaLayout(tuning).map(action => ({ ...action, ...harmonicaPosition(action), ...movableDegree(action.midi, key), inScale: isScaleTone(action.midi, key) })),
    edges: edges.map((edge, index) => {
      const span = spans[index]!
      const peers = span.vertical ? spans.filter(other => other.vertical && other.x === span.x && (other.index === span.index || Math.min(span.high, other.high) > Math.max(span.low, other.low))).sort((a, b) => a.pitch - b.pitch || a.index - b.index) : []
      const lane = peers.length < 2 ? 0 : (peers.findIndex(other => other.index === index) / (peers.length - 1) - .5) * 28
      const from = harmonicaPosition(edge.from), to = harmonicaPosition(edge.to)
      const x1 = from.x + HARMONICA_TILE / 2, y1 = from.y + HARMONICA_TILE / 2
      const x2 = to.x + HARMONICA_TILE / 2, y2 = to.y + HARMONICA_TILE / 2
      const cx = (x1 + x2) / 2, cy = y1 === y2 ? y1 + (y1 < 136 ? -40 : 40) : (y1 + y2) / 2
      const trim = (x: number, y: number) => {
        const ratio = (HARMONICA_TILE / 2 + 2) / Math.max(Math.abs(cx - x), Math.abs(cy - y))
        return { x: x + (cx - x) * ratio + lane, y: y + (cy - y) * ratio }
      }
      const start = trim(x1, y1), end = trim(x2, y2), control = { x: cx + lane, y: cy }
      return { ...edge, start, end, control, path: `M${start.x} ${start.y} Q${control.x} ${control.y} ${end.x} ${end.y}` }
    }),
  }
}
