import { useId } from 'react'
import { actionLabel, continuityColor, degreeLabel, HARMONICA_KEYS, HARMONICA_TUNING_NAMES, harmonicaLayout, isScaleTone, movableDegree, pitchLabel, scalePitchLabel, type HarmonicaAction, type HarmonicaTuning } from '../lib/harmonica-scales.ts'
import { harmonicaDiagram, harmonicaPosition as position, harmonicaActionId as actionId, difficultyColor } from '../lib/harmonica-diagram.ts'

const TILE = 44
const ABSOLUTE_HEIGHT = 24
const LEFT = 26
const STEP = 48

type DiagramProps = { tuning: HarmonicaTuning } & (
  { musicalKey: number; positions?: never } |
  { musicalKey?: never; positions: readonly { action: HarmonicaAction; cost: number; contexts: number }[] }
)

export function HarmonicaFingeringBoard({ musicalKey, tuning, positions }: DiagramProps) {
  const layout = positions ? [] : harmonicaLayout(tuning)
  const edges = musicalKey === undefined ? [] : harmonicaDiagram(musicalKey, tuning).edges
  // Static diagrams need no space for connection curves between rows.
  const rows = positions ? [91, 119, 199, 227] as const : [38, 96, 222, 280] as const
  const absoluteTiles = positions?.map(({ action, cost, contexts }) => {
    const { x } = position(action)
    const center = action.breath === 'blow' ? rows[action.pressed ? 0 : 1] : rows[action.pressed ? 3 : 2]
    const label = pitchLabel(action.midi)
    return <g key={actionId(action)} className="harmonica-absolute-tile" data-continuity={cost}>
      <title>{`${label}，${actionLabel(action)}，每步 ${cost.toFixed(2)} 分，${contexts} 组衔接`}</title>
      <rect x={x} y={center - ABSOLUTE_HEIGHT / 2} width={TILE} height={ABSOLUTE_HEIGHT} rx="4" fill={difficultyColor(cost, 1.5, 9)} stroke="#354942" strokeOpacity=".24" />
      <text x={x + TILE / 2} y={center} fill="#202e29" textAnchor="middle" dominantBaseline="central" fontWeight="500" fontSize="14">{HARMONICA_KEYS[action.midi % 12]}</text>
    </g>
  })
  const tile = (action: HarmonicaAction, musicalKey: number) => {
    const { x, y } = position(action)
    const inScale = isScaleTone(action.midi, musicalKey)
    const { degree, octave } = movableDegree(action.midi, musicalKey)
    const label = inScale ? scalePitchLabel(action.midi, musicalKey) : pitchLabel(action.midi)
    return <g key={actionId(action)} data-in-scale={inScale} className={`harmonica-tile${inScale ? ' in-scale' : ''}`}>
      <title>{degreeLabel(action.midi, musicalKey)}，{label}，{actionLabel(action)}，{inScale ? '调内音' : '非调内音'}</title>
      <rect x={x} y={y} width={TILE} height={TILE} rx="4" />
      {degree.length > 1 && <text className="degree-accidental" x={x + TILE / 2 - 13} y={y + TILE / 2 + 5}>{degree.slice(0, -1)}</text>}
      <text className="degree-number" x={x + TILE / 2} y={y + TILE / 2 + 8}>{degree.at(-1)}</text>
      {Array.from({ length: Math.abs(octave) }, (_, index) => <circle className="degree-octave-dot" key={index} cx={x + TILE / 2} cy={y + TILE / 2 + (octave > 0 ? -14 - index * 3 : 14 + index * 3)} r="1.25" />)}
    </g>
  }
  return <g>
    {musicalKey !== undefined && <g className="harmonica-muted-tiles">{layout.filter(action => !isScaleTone(action.midi, musicalKey)).map(action => tile(action, musicalKey))}</g>}
    <g className="harmonica-body" aria-hidden="true" fill="#f7f8f5" stroke="#7c8d87" strokeWidth="1.5">
      <rect x="20" y="136" width="584" height="46" rx="13" />
      <path fill="none" d="M30 144h564M30 174h564M604 153h10v12h-10M614 149v20" />
      <circle cx="25" cy="159" r="2" /><circle cx="599" cy="159" r="2" />
      {Array.from({ length: 12 }, (_, index) => <g key={index}><rect x={LEFT + index * STEP + 4} y="150" width="36" height="18" rx="3" fill="#e4eae5" /><text fill="#4c6258" stroke="none" fontSize="10" textAnchor="middle" x={LEFT + index * STEP + 22} y="163">{index + 1}</text></g>)}
    </g>
    <g className="harmonica-row-labels" aria-hidden="true" fill="#5b6d63" fontSize="12" textAnchor="end" dominantBaseline="central">{['按', '吹', '吸', '按'].map((label, index) =>
      <text key={index} x="18" y={rows[index]}>{label}</text>)}</g>
    {absoluteTiles}
    {musicalKey !== undefined && <>
      <g className="harmonica-scale-tiles">{layout.filter(action => isScaleTone(action.midi, musicalKey)).map(action => tile(action, musicalKey))}</g>
      <g className="scale-connections">{edges.map((edge, index) => <path key={index} data-score={edge.score} data-direction={edge.direction} d={edge.path} stroke={continuityColor(edge.score)}>
        <title>{edge.direction === 'both' ? '双向' : edge.direction === 'up' ? '上行' : '下行'} {degreeLabel(edge.from.midi, musicalKey)} → {degreeLabel(edge.to.midi, musicalKey)}；{actionLabel(edge.from)} → {actionLabel(edge.to)}</title>
      </path>)}</g>
    </>}
  </g>
}

export function HarmonicaFingeringDiagram({ musicalKey, tuning }: { musicalKey: number; tuning: HarmonicaTuning }) {
  const id = useId()
  return <div className="harmonica-diagram-frame">
    <svg className="harmonica-diagram" viewBox="0 4 618 312" role="img" aria-labelledby={`${id}-title ${id}-description`}>
      <title id={`${id}-title`}>{HARMONICA_KEYS[musicalKey]} 大调，12 孔半音阶口琴{HARMONICA_TUNING_NAMES[tuning]}调音首调简谱图</title>
      <desc id={`${id}-description`}>上方内行吹，外行按键吹。下方内行吸，外行按键吸。</desc>
      <HarmonicaFingeringBoard musicalKey={musicalKey} tuning={tuning} />
    </svg>
  </div>
}
