import { harmonicaScale, type HarmonicaAction, type HarmonicaTuning } from './harmonica-scales.ts'
import { CIRCLE_OF_FIFTHS, keyPitchClass } from './transpose-key.ts'

export const HARMONICA_TUNINGS = ['standard', 'c6', 'diminished', 'full-blow-draw', 's2-solo', 's2-bebop', 'periodic'] as const
export const HARMONICA_FIFTHS = [...CIRCLE_OF_FIFTHS.slice(6), ...CIRCLE_OF_FIFTHS.slice(0, 6)].map(([key]) => keyPitchClass(key))
const HARMONICA_TILE = 44
export function harmonicaPosition(action: HarmonicaAction) {
  return { x: 26 + (action.hole - 1) * 48, y: action.breath === 'blow' ? (action.pressed ? 16 : 74) : (action.pressed ? 258 : 200) }
}
export function harmonicaActionId(action: HarmonicaAction) { return `${action.hole}-${action.breath}-${action.pressed}` }
export const HARMONICA_DIFFICULTY = [
  { label: '好吹', color: '#89d79e', start: 0 },
  { label: '能吹', color: '#f9de80', start: 48 },
  { label: '难吹', color: '#f18e84', start: 72 },
] as const

export function harmonicaDifficultyBand(score: number) {
  return score < HARMONICA_DIFFICULTY[1].start ? 0 : score < HARMONICA_DIFFICULTY[2].start ? 1 : 2
}

// Shared score anchors for all charts and their continuous SVG legends.
export const SECTOR_SCALE = [
  [0, '#139951'], [36, '#8ade96'], [44, '#b2e888'],
  [HARMONICA_DIFFICULTY[1].start, '#eee776'], [60, '#ffd34e'], [68, '#ffbc58'],
  [HARMONICA_DIFFICULTY[2].start, '#ffa07c'], [80, '#fc846e'], [96, '#ef594f'], [128, '#ad1c38'],
] as const

export function harmonicaSectorColor(score: number) {
  const upper = SECTOR_SCALE.findIndex(([value]) => value >= score)
  if (upper < 0) return SECTOR_SCALE[SECTOR_SCALE.length - 1]![1]
  if (upper === 0) return SECTOR_SCALE[0][1]
  const [start, a] = SECTOR_SCALE[upper - 1]!
  const [end, b] = SECTOR_SCALE[upper]!
  const ratio = (score - start) / (end - start)
  return '#' + [1, 3, 5].map(i => {
    const from = parseInt(a.slice(i, i + 2), 16)
    const to = parseInt(b.slice(i, i + 2), 16)
    return Math.round(from + (to - from) * ratio).toString(16).padStart(2, '0')
  }).join('')
}

export function difficultyColor(score: number, greenScore: number, redScore: number) {
  const progress = Math.min(1, Math.max(0, (score - greenScore) / (redScore - greenScore)))
  const palette = [[137, 215, 158], [249, 222, 128], [241, 142, 132]] as const
  const segment = progress < .5 ? 0 : 1
  const ratio = 2 * progress - segment
  const channels = palette[segment].map((start, channel) => Math.round(start + (palette[segment + 1]![channel]! - start) * ratio))
  return `#${channels.map(channel => channel.toString(16).padStart(2, '0')).join('')}`
}

/** Compute tile positions, connection lanes and curves. */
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
