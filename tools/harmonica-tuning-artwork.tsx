import { renderToStaticMarkup } from 'react-dom/server'
import { HarmonicaFingeringBoard } from '../src/components/HarmonicaFingeringDiagram.tsx'
import { point, sector } from '../src/lib/circle-of-fifths-geometry.ts'
import { CIRCLE_OF_FIFTHS, keyPitchClass } from '../src/lib/transpose-key.ts'
import { difficultyColor, HARMONICA_DIFFICULTY, harmonicaDifficultyBand } from '../src/lib/harmonica-diagram.ts'
import { HARMONICA_KEYS, HARMONICA_TUNING_NAMES, harmonicaLayout, pitchLabel, type HarmonicaTuning } from '../src/lib/harmonica-scales.ts'
import { evaluateHarmonicaTuning, harmonicaPositionContinuity } from '../src/lib/harmonica-tuning-evaluation.ts'

export function renderHarmonicaTuningSvg(tuning: HarmonicaTuning) {
  const result = evaluateHarmonicaTuning(tuning)
  const positions = harmonicaPositionContinuity(harmonicaLayout(tuning))
  const name = `${HARMONICA_TUNING_NAMES[tuning]}调音`
  return renderToStaticMarkup(<svg xmlns="http://www.w3.org/2000/svg" width="618" height="588" viewBox="0 0 618 588"
    role="img" aria-labelledby="title description" fontFamily="Arial, 'Noto Sans CJK SC', sans-serif" fill="#173d36">
    <title id="title">{`${name} · 十二大调评分与全音位衔接难度`}</title>
    <desc id="description">单向二度、折返二度、二度混合三度均用五音短句，各分项平方后除以 90，再按 4∶2∶1 加权，十二大调按好吹、能吹、难吹三档着色。全音位图只标音名和升降号，颜色表示相邻半音及全音的平均衔接代价。</desc>
    <rect x="0" y="0" width="618" height="588" rx="12" fill="#f7f9f5" />
    {HARMONICA_DIFFICULTY.map(({ label, color, start }, i) => {
      const next = HARMONICA_DIFFICULTY[i + 1]
      return <g key={label} transform={`translate(18 ${142 + 36 * i})`}>
        <circle cx="6" cy="-5" r="6" fill={color} />
        <text x="20" fontSize="14" fontWeight="600">{label}</text>
        <text x="54" fontSize="13">{next ? (i === 0 ? `< ${next.start}` : `${start}–<${next.start}`) : `≥ ${start}`}</text>
      </g>
    })}
    <g transform="translate(129 4)" textAnchor="middle">
      {CIRCLE_OF_FIFTHS.map(([tonic], index) => {
        const key = keyPitchClass(tonic)
        const score = result.keys[key]!.score
        const angle = index * 30
        const [x, y] = point(135, angle)
        return <g key={key} data-key={key}>
          <path d={sector(98, 172, angle)} fill={HARMONICA_DIFFICULTY[harmonicaDifficultyBand(score)].color} stroke="#f7f9f5" strokeWidth="3" />
          <g transform={`translate(${x} ${y})`}>
            <text y="-3" fontSize="20" fontWeight="700">{HARMONICA_KEYS[key]}</text>
            <text y="17" fontSize="16">{score.toFixed(1)}</text>
          </g>
        </g>
      })}
      <text x="180" y="157" fontSize="23" fontWeight="700">{name}</text>
      <text x="180" y="198" fontSize="35" fontWeight="700">{result.score.toFixed(1)}</text>
      <text x="180" y="222" fontSize="14">十二大调平均难度</text>
      <text x="180" y="244" fontSize="13">{pitchLabel(result.range.low)}–{pitchLabel(result.range.high)}</text>
    </g>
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
