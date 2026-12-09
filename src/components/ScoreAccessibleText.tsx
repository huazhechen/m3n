import { useId, useState } from 'react'
import type { AccessibleScore } from '../lib/score-accessibility'

const overviewSize = 8
const measureName = (label: string) => label.split('，')[0]!

export function ScoreAccessibleText({ text }: { text: AccessibleScore }) {
  const [panel, setPanel] = useState<'unopened' | 'expanded' | 'collapsed'>('unopened')
  const expanded = panel === 'expanded'
  const contentId = useId()
  const groups = panel !== 'unopened' ? Array.from({ length: Math.ceil(text.measures.length / overviewSize) }, (_, index) => {
    const measures = text.measures.slice(index * overviewSize, (index + 1) * overviewSize)
    return { measures, range: `${measureName(measures[0]!.label)}至${measureName(measures.at(-1)!.label)}` }
  }) : []
  return <section className={`score-accessible-text${expanded ? ' is-open' : ''}`} aria-label={text.title}>
    <button type="button" className="score-accessible-toggle" aria-expanded={expanded} aria-controls={contentId} onClick={() => setPanel(expanded ? 'collapsed' : 'expanded')}>无障碍读谱</button>
    <div id={contentId} hidden={!expanded}>
      <p>{text.summary}</p>
      {panel !== 'unopened' && <>
        <details className="score-accessible-overview">
          <summary>简略全谱</summary>
          <p>数字表示音级，0表示休止，竖线分隔小节，括号表示同时演奏；省略八度、节奏、歌词和表情。{text.fixedDo ? '使用固定调数字，1=C，变音统一用升号。' : '使用首调数字。'}</p>
          {groups.map(({ measures, range }, index) => <section key={index}>
            <h3>{range}</h3>
            {[...new Set(measures.flatMap(measure => measure.voices.map(voice => voice.name)))].map(name => <p key={name}>
              {measures.some(measure => measure.voices.length > 1) && `${name}：`}
              {measures.map(measure => measure.voices.find(voice => voice.name === name)?.compact || '0').join(' | ')} |
            </p>)}
          </section>)}
        </details>
        {text.measures.map(measure => <details key={measure.id} className="score-accessible-measure">
          <summary>{measure.label}</summary>
          {measure.voices.map(voice => <div key={voice.name}>
            {measure.voices.length > 1 && <p>{voice.name}</p>}
            {voice.events.map((event, index) => <p key={voice.eventIds[index] ?? index}>{event}</p>)}
          </div>)}
        </details>)}
      </>}
    </div>
  </section>
}
