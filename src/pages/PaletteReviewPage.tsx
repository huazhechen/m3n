import { useEffect, useRef, useState } from 'react'
import { parseM3NDocument } from '@m3n/notation'
import { TopNav } from '../components/TopNav'
import { SCALE_DEGREE_COLORS, whiteContrastRatio } from '../lib/scale-degree-colors'
import { prepareStaffView } from '../lib/staff-view'
import '../styles/palette-review.css'

type Degree = keyof typeof SCALE_DEGREE_COLORS
const groups = [[2, 4, 6], [3, 5, 7]] as const
const variants = [
  { label: 'A 当前', colors: SCALE_DEGREE_COLORS },
  { label: 'B 微调', colors: { ...SCALE_DEGREE_COLORS, 3: '#DE6800', 6: '#00A4B5' } },
]

function shuffleRows() {
  return groups.map(group => {
    const row: Degree[] = [...group, ...group, ...group, ...group]
    for (let i = row.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      const previous = row[i]!
      row[i] = row[j]!
      row[j] = previous
    }
    return row
  })
}

function StaffRow({ template, degrees, reveal, colors }: {
  template: SVGSVGElement
  degrees: Degree[]
  reveal: boolean
  colors: Record<Degree, string>
}) {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const svg = template.cloneNode(true) as SVGSVGElement
    const paper = host.current!
    paper.replaceChildren(svg)
    const bounds = svg.getBoundingClientRect()
    svg.querySelectorAll<SVGGElement>('.notehead').forEach((head, index) => {
      const degree = degrees[index]!
      head.style.fill = colors[degree]
      const rect = head.getBoundingClientRect()
      const label = document.createElement('span')
      label.style.left = (rect.left + rect.width / 2 - bounds.left) / bounds.width * 100 + '%'
      label.textContent = String(degree)
      paper.append(label)
    })
  }, [template, degrees, colors])
  return <div ref={host} className="palette-staff" data-reveal={reveal} />
}

export function PaletteReviewPage() {
  const [rows, setRows] = useState(shuffleRows)
  const [reveal, setReveal] = useState(false)
  const [staff, setStaff] = useState<SVGSVGElement>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    // The pitch stays G4. Only the displayed notehead colors change.
    const score = parseM3NDocument('{key=C}{4/4}\nN: 5 5 5 5 | 5 5 5 5 | 5 5 5 5 |||')
    void prepareStaffView(score, { width: 460, pageMargin: 8, paged: false, fixedLineEnds: [3] },
      { signal: controller.signal }).then(draw => {
      if (controller.signal.aborted) return
      const [svg] = draw(false)
      if (!svg || svg.querySelectorAll('.notehead').length !== 12) throw new Error('谱面生成失败')
      svg.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'))
      setStaff(svg)
    }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [])

  return <main>
    <TopNav />
    <section className="palette-review">
      <h1>音级辨色 · 明暗对比</h1>
      <p>B 只加深橙色 3、提亮青色 6。每组两行都是 G4，颜色顺序相同。</p>
      <div className="palette-swatches">
        {([3, 6] as const).map(degree => <section key={degree}>
          <h2>{degree === 3 ? '3 · 橙色' : '6 · 青色'}</h2>
          <div className="palette-strip">
            {variants.map(({ label, colors }) => <div key={label}>
              <i style={{ backgroundColor: colors[degree] }} />
              <b>{label}</b> <code>{colors[degree]}</code>
              <small>白底 {whiteContrastRatio(colors[degree]).toFixed(2)}∶1</small>
            </div>)}
          </div>
        </section>)}
      </div>
      {failed ? <p role="alert">谱面加载失败，请刷新重试。</p> : !staff ? <p role="status">正在绘制谱面…</p> :
        rows.map((degrees, i) => <section key={i} className="palette-exercise">
          <h2>{groups[i]!.join(' · ')} <span>{i === 0 ? '对比青色 6' : '对比橙色 3'}</span></h2>
          {variants.map(({ label, colors }) => <div key={label} className="palette-line">
            <b>{label}</b>
            <StaffRow template={staff} degrees={degrees} colors={colors} reveal={reveal} />
          </div>)}
        </section>)}
      <div className="palette-actions">
        <button type="button" disabled={!staff} aria-pressed={reveal} onClick={() => setReveal(!reveal)}>{reveal ? '隐藏答案' : '显示答案'}</button>
        <button type="button" disabled={!staff} onClick={() => { setReveal(false); setRows(shuffleRows()) }}>重新打乱</button>
      </div>
    </section>
  </main>
}
