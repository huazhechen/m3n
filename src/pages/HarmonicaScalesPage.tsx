import { useState } from 'react'
import { Link } from 'react-router-dom'
import { HarmonicaFingeringDiagram } from '../components/HarmonicaFingeringDiagram'
import { TopNav } from '../components/TopNav'
import { HARMONICA_KEYS, HARMONICA_TUNING_NAMES } from '../lib/harmonica-scales'
import { HARMONICA_TUNINGS as TUNINGS, HARMONICA_FIFTHS as FIFTHS_KEYS, HARMONICA_DIFFICULTY, harmonicaDifficultyBand } from '../lib/harmonica-diagram'
import { evaluateHarmonicaTuning } from '../lib/harmonica-tuning-evaluation'
import '../styles/tools.css'

const TUNING_SCORES = TUNINGS.map(evaluateHarmonicaTuning)

export function HarmonicaScalesPage() {
  const [key, setKey] = useState(0)
  const [tuning, setTuning] = useState<typeof TUNINGS[number]>('standard')
  const assessment = TUNING_SCORES[TUNINGS.indexOf(tuning)]!
  return <main className="tools-page scales-page">
    <TopNav />
    <section id="scales" className="scale-tool" aria-labelledby="scale-tool-title">
      <header className="scale-tool-heading"><h2 id="scale-tool-title">半音阶口琴·音阶</h2>
      <div className="scale-tuning-picker" role="group" aria-label="选择调音方式">{TUNINGS.map(value => <button key={value} type="button" aria-pressed={tuning === value} onClick={() => setTuning(value)}>{HARMONICA_TUNING_NAMES[value]}</button>)}</div></header>
      <div className="scale-key-picker" role="group" aria-label="选择大调">{FIFTHS_KEYS.map(index => {
        const score = assessment.keys[index]!.score
        return <button key={index} type="button" style={{ backgroundColor: HARMONICA_DIFFICULTY[harmonicaDifficultyBand(score)].color }} aria-label={`${HARMONICA_KEYS[index]}大调，综合难度${score.toFixed(1)}分`} aria-pressed={key === index} onClick={() => setKey(index)}>{HARMONICA_KEYS[index]}<span>{score.toFixed(1)} 分</span></button>
      })}</div>
      <div className="scale-diagram-intro"><h3>1 = {HARMONICA_KEYS[key]}</h3></div>
      <HarmonicaFingeringDiagram musicalKey={key} tuning={tuning} />
      <Link className="scale-method-link" to="/tunes">查看调音比较与评分方法</Link>
    </section>
  </main>
}
