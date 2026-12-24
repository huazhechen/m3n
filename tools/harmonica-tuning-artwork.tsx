import { renderToStaticMarkup } from 'react-dom/server'
import { HarmonicaFingeringBoard } from '../src/components/HarmonicaFingeringDiagram.tsx'
import { difficultyColor, HARMONICA_FIFTHS } from '../src/lib/harmonica-diagram.ts'
import { HARMONICA_KEYS, HARMONICA_TUNING_NAMES, harmonicaLayout, type HarmonicaTuning } from '../src/lib/harmonica-scales.ts'
import { evaluateHarmonicaTuning, harmonicaPositionContinuity } from '../src/lib/harmonica-tuning-evaluation.ts'

export function renderHarmonicaTuningSvg(tuning: HarmonicaTuning) {
  const result = evaluateHarmonicaTuning(tuning)
  const positions = harmonicaPositionContinuity(harmonicaLayout(tuning))
  const name = `${HARMONICA_TUNING_NAMES[tuning]}调音`
  return renderToStaticMarkup(<svg xmlns="http://www.w3.org/2000/svg" width="618" height="479" viewBox="0 0 618 479"
    role="img" aria-labelledby="title description" fontFamily="Arial, 'Noto Sans CJK SC', sans-serif" fill="#173d36">
    <title id="title">{name} · 十二大调评分与全音位衔接难度</title>
    <desc id="description">十二大调综合分越低越省力。全音位图按绝对音名标注，颜色表示相邻半音及全音的平均衔接代价。</desc>
    <rect x="0" y="0" width="618" height="479" rx="12" fill="#f7f9f5" />
    <text x="26" y="35" fontSize="23" fontWeight="700">{name}</text>
    <text x="598" y="34" textAnchor="end" fontSize="13">十二大调综合分 · 越低越省力</text>
    {HARMONICA_FIFTHS.map((key, index) => {
      const score = result.keys[key]!.score
      return <g key={key} data-key={key} transform={`translate(${26 + index * 48} 49)`} textAnchor="middle">
        <rect width="44" height="43" rx="4" fill={difficultyColor(score)} />
        <text x="22" y="17" fontSize="14" fontWeight="700">{HARMONICA_KEYS[key]}</text>
        <text x="22" y="34" fontSize="12">{score.toFixed(1)}</text>
      </g>
    })}
    <g transform="translate(0 96)"><HarmonicaFingeringBoard tuning={tuning} positions={positions} /></g>
    <text x="26" y="428" fontSize="13">音位衔接代价（分／步）</text>
    <defs><linearGradient id="continuity-colors">
      <stop offset="0" stopColor={difficultyColor(1.5, 1.5, 4.5)} />
      <stop offset=".5" stopColor={difficultyColor(3, 1.5, 4.5)} />
      <stop offset="1" stopColor={difficultyColor(4.5, 1.5, 4.5)} />
    </linearGradient></defs>
    <rect x="26" y="439" width="162" height="8" rx="4" fill="url(#continuity-colors)" />
    <text x="26" y="463" fontSize="12">1.5 易</text>
    <text x="188" y="463" textAnchor="end" fontSize="12">4.5 难</text>
    <text x="598" y="463" textAnchor="end" fontSize="12">谱间 · 12 孔半音阶口琴</text>
  </svg>)
}
