import { renderToStaticMarkup } from 'react-dom/server'
import { HarmonicaFingeringBoard } from '../src/components/HarmonicaFingeringDiagram.tsx'
import { point, sector } from '../src/lib/circle-of-fifths-geometry.ts'
import { CIRCLE_OF_FIFTHS, keyPitchClass } from '../src/lib/transpose-key.ts'
import { difficultyColor } from '../src/lib/harmonica-diagram.ts'
import { HARMONICA_KEYS, HARMONICA_TUNING_NAMES, harmonicaLayout, type HarmonicaTuning } from '../src/lib/harmonica-scales.ts'
import { evaluateHarmonicaTuning, harmonicaPositionContinuity } from '../src/lib/harmonica-tuning-evaluation.ts'

export function renderHarmonicaTuningSvg(tuning: HarmonicaTuning) {
  const result = evaluateHarmonicaTuning(tuning)
  const positions = harmonicaPositionContinuity(harmonicaLayout(tuning))
  const name = `${HARMONICA_TUNING_NAMES[tuning]}调音`
  return renderToStaticMarkup(<svg xmlns="http://www.w3.org/2000/svg" width="618" height="720" viewBox="0 0 618 720"
    role="img" aria-labelledby="title description" fontFamily="Arial, 'Noto Sans CJK SC', sans-serif" fill="#173d36">
    <title id="title">{name} · 十二大调评分与全音位衔接难度</title>
    <desc id="description">连续半音、连续三度、折返二度、单向二度按 1∶5∶10∶16 加权，同一调音的十二调共用半音阶分数，十二大调综合分越低越省力。全音位图按绝对音名标注，颜色表示相邻半音及全音的平均衔接代价。</desc>
    <rect x="0" y="0" width="618" height="720" rx="12" fill="#f7f9f5" />
    <g transform="translate(129 4)" textAnchor="middle">
      {CIRCLE_OF_FIFTHS.map(([tonic], index) => {
        const key = keyPitchClass(tonic)
        const score = result.keys[key]!.score
        const angle = index * 30
        const [x, y] = point(135, angle)
        return <g key={key} data-key={key}>
          <path d={sector(98, 172, angle)} fill={difficultyColor(score)} stroke="#f7f9f5" strokeWidth="3" />
          <g transform={`translate(${x} ${y})`}>
            <text y="-3" fontSize="20" fontWeight="700">{HARMONICA_KEYS[key]}</text>
            <text y="17" fontSize="16">{score.toFixed(1)}</text>
          </g>
        </g>
      })}
      <text x="180" y="157" fontSize="23" fontWeight="700">{name}</text>
      <text x="180" y="198" fontSize="35" fontWeight="700">{result.score.toFixed(1)}</text>
      <text x="180" y="222" fontSize="14">十二大调平均难度</text>
    </g>
    <g transform="translate(0 356)"><HarmonicaFingeringBoard tuning={tuning} positions={positions} /></g>
    <text x="26" y="695" fontSize="13">音位衔接代价（分／步）</text>
    <defs><linearGradient id="continuity-colors">
      <stop offset="0" stopColor={difficultyColor(1.5, 1.5, 9)} />
      <stop offset=".5" stopColor={difficultyColor(5.25, 1.5, 9)} />
      <stop offset="1" stopColor={difficultyColor(9, 1.5, 9)} />
    </linearGradient></defs>
    <rect x="215" y="686" width="162" height="8" rx="4" fill="url(#continuity-colors)" />
    <text x="176" y="695" fontSize="12">1.5 易</text>
    <text x="385" y="695" fontSize="12">9 难</text>
    <text x="598" y="695" textAnchor="end" fontSize="12">谱间 · 12 孔半音阶口琴</text>
  </svg>)
}
