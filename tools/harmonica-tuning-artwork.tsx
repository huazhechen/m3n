import { renderToStaticMarkup } from 'react-dom/server'
import { HarmonicaFingeringBoard } from '../src/components/HarmonicaFingeringDiagram.tsx'
import { point, sector } from '../src/lib/circle-of-fifths-geometry.ts'
import { CIRCLE_OF_FIFTHS, keyPitchClass } from '../src/lib/transpose-key.ts'
import { HARMONICA_TUNINGS, difficultyColor, HARMONICA_DIFFICULTY, harmonicaSectorColor, SECTOR_SCALE } from '../src/lib/harmonica-diagram.ts'
import { HARMONICA_KEYS, HARMONICA_TUNING_NAMES, harmonicaLayout, pitchLabel, type HarmonicaTuning } from '../src/lib/harmonica-scales.ts'
import { evaluateHarmonicaTuning, harmonicaPositionContinuity } from '../src/lib/harmonica-tuning-evaluation.ts'

export function renderHarmonicaTuningSvg(tuning: HarmonicaTuning) {
  const result = evaluateHarmonicaTuning(tuning)
  const scaleEnd = SECTOR_SCALE[SECTOR_SCALE.length - 1]![0]
  const positions = harmonicaPositionContinuity(harmonicaLayout(tuning))
  const name = `${HARMONICA_TUNING_NAMES[tuning]}调音`
  return renderToStaticMarkup(<svg xmlns="http://www.w3.org/2000/svg" width="618" height="588" viewBox="0 0 618 588"
    role="img" aria-labelledby="title description" fontFamily="Arial, 'Noto Sans CJK SC', sans-serif" fill="#173d36">
    <title id="title">{`${name} · 十二大调评分与全音位衔接难度`}</title>
    <desc id="description">单向二度、折返二度、二度混合三度均用五音短句，各分项平方后除以 90，再按 4∶2∶1 加权，五度圈由深绿经黄色过渡到深红，绿色越深越容易，红色越深越难。全音位图只标音名和升降号，颜色表示相邻半音及全音的平均衔接代价。</desc>
    <rect x="0" y="0" width="618" height="588" rx="12" fill="#f7f9f5" />
    <defs><linearGradient id="key-colors" x1="0" y1="0" x2="0" y2="1">
      {SECTOR_SCALE.map(([value, color]) => <stop key={value} offset={value / scaleEnd} stopColor={color} />)}
    </linearGradient></defs>
    <g transform="translate(16 104)">
      <rect width="12" height="160" rx="6" fill="url(#key-colors)" />
      {HARMONICA_DIFFICULTY.map(({ label, start }, i) => {
        const next = HARMONICA_DIFFICULTY[i + 1]
        const y = 160 * start / scaleEnd
        const center = (y + 160 * (next?.start ?? scaleEnd) / scaleEnd) / 2
        return <g key={label}>
          {i > 0 && <path d={`M0 ${y}h16`} stroke="#173d36" strokeWidth="1" />}
          <text x="21" y={center + 5} fontSize="14" fontWeight="600">{label}</text>
          <text x="55" y={center + 5} fontSize="13">{next ? (i === 0 ? `< ${next.start}` : `${start}–<${next.start}`) : `≥ ${start}`}</text>
        </g>
      })}
    </g>
    <TuningCircle result={result} transform="translate(129 4)" />
    <g transform="translate(0 305)"><HarmonicaFingeringBoard tuning={tuning} positions={positions} /></g>
    <text x="26" y="570" fontSize="13">音位衔接代价（分／步）</text>
    <defs><linearGradient id="continuity-colors">
      <stop offset="0" stopColor={difficultyColor(1.5, 1.5, 9)} />
      <stop offset=".5" stopColor={difficultyColor(5.25, 1.5, 9)} />
      <stop offset="1" stopColor={difficultyColor(9, 1.5, 9)} />
    </linearGradient></defs>
    <rect x="215" y="561" width="162" height="8" rx="4" fill="url(#continuity-colors)" />
    <text x="176" y="570" fontSize="12">1.5 易</text>
    <text x="385" y="570" fontSize="12">9 难</text>
    <text x="598" y="570" textAnchor="end" fontSize="12">谱间 · 12 孔半音阶口琴</text>
  </svg>)
}

function TuningCircle({ result, transform, compact = false }: {
  result: ReturnType<typeof evaluateHarmonicaTuning>
  transform: string
  compact?: boolean
}) {
  const name = `${HARMONICA_TUNING_NAMES[result.tuning]}调音`
  return (
    <g transform={transform} data-tuning={result.tuning} textAnchor="middle">
      {CIRCLE_OF_FIFTHS.map(([tonic], index) => {
        const key = keyPitchClass(tonic)
        const score = result.keys[key]!.score
        const fill = harmonicaSectorColor(score)
        // Choose black or white for maximum contrast using relative luminance.
        const [r, g, b] = [1, 3, 5].map(i => {
          const v = parseInt(fill.slice(i, i + 2), 16) / 255
          return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4
        })
        const luminance = .2126 * r! + .7152 * g! + .0722 * b!
        const angle = index * 30
        const [x, y] = point(135, angle)
        return <g key={key} data-key={key} fill={luminance < .179 ? "#fff" : "#000"}>
          <path d={sector(98, 172, angle)} fill={fill} stroke="#f7f9f5" strokeWidth="3" />
          <g transform={`translate(${x} ${y})`}>
            <text y="-3" fontSize={compact ? 23 : 20} fontWeight="700">{HARMONICA_KEYS[key]}</text>
            <text y={compact ? 20 : 17} fontSize={compact ? 20 : 16}>{score.toFixed(1)}</text>
          </g>
        </g>
      })}
      <text x="180" y="157" fontSize={compact ? 27 : 23} fontWeight="700">{name}</text>
      <text x="180" y="198" fontSize={compact ? 40 : 35} fontWeight="700">{result.score.toFixed(1)}</text>
      <text x="180" y="222" fontSize={compact ? 17 : 14}>十二大调平均难度</text>
      <text x="180" y="244" fontSize={compact ? 17 : 13}>{pitchLabel(result.range.low)}–{pitchLabel(result.range.high)}</text>
    </g>
  )
}

export function renderTuningSummarySvg() {
  return renderToStaticMarkup(<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="720" viewBox="0 0 1080 720"
    role="img" aria-labelledby="title" fontFamily="Arial, 'Noto Sans CJK SC', sans-serif" fill="#173d36">
    <title id="title">六种调音的十二大调旋律难度对比</title>
    <rect width="1080" height="720" rx="12" fill="#f7f9f5" />
    {HARMONICA_TUNINGS.map((tuning, i) => <TuningCircle key={tuning} compact result={evaluateHarmonicaTuning(tuning)}
      transform={`translate(${i % 3 * 360} ${Math.floor(i / 3) * 360})`} />)}
  </svg>)
}
