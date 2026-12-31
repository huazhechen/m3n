import { useEffect, useRef, useState } from 'react'
import { TopNav } from '../components/TopNav'
import { SCALE_DEGREE_COLORS, whiteContrastRatio } from '../lib/scale-degree-colors'
import '../styles/palette-review.css'

const inks = {
  橙: '#EF7000', 青: '#009DAD', 灰: '#737373',
  棕: '#854522', 粉: '#E952A6', 黄: '#EAB900',
}
const pairs = [
  ['橙', '青'], ['橙', '灰'], ['橙', '粉'], ['橙', '黄'],
  ['棕', '青'], ['棕', '灰'], ['棕', '粉'],
  ['粉', '青'], ['青', '灰'], ['黄', '青'],
] as const
const palettes = pairs.map(([three, six], index) => ({
  id: String(index + 1).padStart(2, '0'),
  names: ['黑', '绿', three, '蓝', '红', six, '紫'],
  colors: ['#000000', SCALE_DEGREE_COLORS[2], inks[three], SCALE_DEGREE_COLORS[4],
    SCALE_DEGREE_COLORS[5], inks[six], SCALE_DEGREE_COLORS[7]],
}))

function drawDegree() {
  return Math.random() < .5 ? 3 : 6
}

function ColorQuiz({ palette, onClose }: { palette: typeof palettes[number]; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [degree, setDegree] = useState(drawDegree)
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
      : `${answer === degree ? '答对了' : '再记一下'} · ${palette.names[degree - 1]}色是 ${degree}`}</div>
    <div className="palette-answers">
      {answer === undefined ? [3, 6].map(value => <button key={value} type="button" onClick={() => {
        setAnswer(value)
        setTotal(total + 1)
        if (value === degree) setCorrect(correct + 1)
      }}>{value}</button>) : <button type="button" onClick={() => {
        setDegree(drawDegree())
        setAnswer(undefined)
      }}>下一题</button>}
    </div>
    <small>答对 {correct} / {total}</small>
  </dialog>
}

export function PaletteReviewPage() {
  const [mode, setMode] = useState('色块')
  const [expanded, setExpanded] = useState<string>()
  const [quiz, setQuiz] = useState<typeof palettes[number]>()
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
      <p>1 固定纯黑，只有 3 和 6 换色。点一行查看色值或单独认色。</p>
      <div className="palette-heading">
        <h2>方案</h2>
        {[1, 2, 3, 4, 5, 6, 7].map(n => <span key={n}>{n}</span>)}
      </div>
      {palettes.map(palette => {
        const { id, names, colors } = palette
        return <div key={id}>
          <button type="button" className="palette-row" aria-expanded={expanded === id}
            onClick={() => setExpanded(expanded === id ? undefined : id)}>
            <span className="palette-label"><b>{id}</b>3{names[2]}　6{names[5]}</span>
            {colors.map((color, i) => <span key={i} className="palette-sample" title={color}
              style={{ color, backgroundColor: mode === '色块' ? color : undefined }}>
              {mode === '符头' ? <i /> : mode === '数字' ? i + 1 : null}
            </span>)}
          </button>
          {expanded === id && <div className="palette-details">
            <div className="palette-values">{colors.join('  ')}</div>
            <div>白底对比度　{[2, 5].map(i => <span key={i}>{names[i]}色 {whiteContrastRatio(colors[i]!).toFixed(1)}∶1 </span>)}</div>
            <button type="button" onClick={() => setQuiz(palette)}>单色抽认</button>
          </div>}
        </div>
      })}
      <p>亮色在白纸上可能偏淡，建议切到「符头」再看一遍。预览不会改变谱面设置。</p>
      {quiz && <ColorQuiz palette={quiz} onClose={() => setQuiz(undefined)} />}
    </section>
  </main>
}
