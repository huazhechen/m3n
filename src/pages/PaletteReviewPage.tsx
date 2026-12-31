import { useEffect, useRef, useState } from 'react'
import { TopNav } from '../components/TopNav'
import { SCALE_DEGREE_COLORS, whiteContrastRatio } from '../lib/scale-degree-colors'
import '../styles/palette-review.css'

const shared = ['#000000', '#409D24', '#EF7000', '#2055E5', '#E02020', '#009DAD']
const palettes = [
  { id: 'A', colors: [...shared, SCALE_DEGREE_COLORS[7]], seventh: '紫', compare: 4 },
  { id: 'B', colors: [...shared, '#E952A6'], seventh: '粉', compare: 5 },
]
type Palette = typeof palettes[number]

function colorName(palette: Palette, degree: number) {
  return ['黑', '绿', '橙', '蓝', '红', '青', palette.seventh][degree - 1]
}

function Sample({ mode, palette, degree }: { mode: string; palette: Palette; degree: number }) {
  const color = palette.colors[degree - 1]
  return <span className="palette-sample" title={color} style={{ color, backgroundColor: mode === '色块' ? color : undefined }}>
    {mode === '符头' ? <i /> : mode === '数字' ? degree : null}
  </span>
}

function drawDegree(palette: Palette) {
  return Math.random() < .5 ? palette.compare : 7
}

function ColorQuiz({ palette, onClose }: { palette: Palette; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [degree, setDegree] = useState(() => drawDegree(palette))
  const [answer, setAnswer] = useState<number>()
  const [total, setTotal] = useState(0)
  const [correct, setCorrect] = useState(0)
  useEffect(() => {
    const node = dialog.current!
    if (typeof node.showModal === 'function') node.showModal()
    else node.setAttribute('open', '')
  }, [])
  const color = palette.colors[degree - 1]
  return <dialog ref={dialog} className="palette-quiz" aria-label="单色抽认" onCancel={onClose}>
    <header><strong>方案 {palette.id} · 单色抽认</strong><button type="button" onClick={onClose}>退出</button></header>
    <div className="palette-target" style={{ backgroundColor: color }} />
    <div role="status">{answer === undefined ? '这是哪个音级？'
      : `${answer === degree ? '答对了' : '再记一下'} · ${colorName(palette, degree)}色是 ${degree}`}</div>
    <div className="palette-answers">
      {answer === undefined ? [palette.compare, 7].map(value => <button key={value} type="button" onClick={() => {
        setAnswer(value)
        setTotal(total + 1)
        if (value === degree) setCorrect(correct + 1)
      }}>{value}</button>) : <button type="button" onClick={() => {
        setDegree(drawDegree(palette))
        setAnswer(undefined)
      }}>下一题</button>}
    </div>
    <small>答对 {correct} / {total}</small>
  </dialog>
}

export function PaletteReviewPage() {
  const [mode, setMode] = useState('色块')
  const [expanded, setExpanded] = useState<string>()
  const [quiz, setQuiz] = useState<Palette>()
  return <main>
    <TopNav />
    <section className="palette-review">
      <header>
        <h1>音级配色对比</h1>
        <div role="group" aria-label="预览方式">
          {['色块', '符头', '数字'].map(value => <button key={value} type="button"
            aria-pressed={mode === value} onClick={() => setMode(value)}>{value}</button>)}
        </div>
      </header>
      <p>两套方案只有 7 不同。点击方案查看全部色值。</p>
      <div className="palette-heading">
        <h2>方案</h2>
        {[1, 2, 3, 4, 5, 6, 7].map(n => <span key={n}>{n}</span>)}
      </div>
      {palettes.map(palette => {
        const { id, seventh, colors } = palette
        return <div key={id}>
          <button type="button" className="palette-row" aria-expanded={expanded === id}
            onClick={() => setExpanded(expanded === id ? undefined : id)}>
            <span className="palette-label"><b>{id}</b>7 {seventh}色</span>
            {colors.map((_, i) => <Sample key={i} mode={mode} palette={palette} degree={i + 1} />)}
          </button>
          {expanded === id && <div className="palette-values">{colors.join('  ')}</div>}
        </div>
      })}
      <div className="palette-pairs">
        {palettes.map(palette => {
          const { id, compare, colors } = palette
          const degrees = [7, compare]
          return <section key={id} className="palette-pair">
            <h2>{degrees.map(d => <span key={d}>{d} · {colorName(palette, d)}色</span>)}</h2>
            <div className="palette-strip">
              {degrees.map(d => <Sample key={d} palette={palette} degree={d} mode="色块" />)}
            </div>
            <div className="palette-caption">
              {degrees.map(d => <span key={d}>{colors[d - 1]}<br />白底 {whiteContrastRatio(colors[d - 1]!).toFixed(1)}∶1</span>)}
            </div>
            <div className="palette-alternating">
              {[7, compare, 7, compare, compare, 7, compare, 7].map((degree, i) =>
                <Sample key={i} mode={mode === '数字' ? mode : '符头'} palette={palette} degree={degree} />)}
            </div>
            <button type="button" onClick={() => setQuiz(palette)}>{palette.seventh}{colorName(palette, compare)}单色抽认</button>
          </section>
        })}
      </div>
      <p>抽认时只显示一种颜色，试试能否直接认出音级。预览不会改变谱面设置。</p>
      {quiz && <ColorQuiz palette={quiz} onClose={() => setQuiz(undefined)} />}
    </section>
  </main>
}
