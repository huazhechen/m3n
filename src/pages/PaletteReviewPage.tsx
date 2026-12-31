import { useState } from 'react'
import { TopNav } from '../components/TopNav'
import { SCALE_DEGREE_COLORS } from '../lib/scale-degree-colors'
import '../styles/palette-review.css'

const palettes = [
  ['现用配色', Object.values(SCALE_DEGREE_COLORS)],
  ['翠绿正红', ['#111827', '#00875A', '#CE5500', '#2563EB', '#DC2626', '#977300', '#7C3AED']],
  ['蓝橙交错', ['#000000', '#1565C0', '#C65300', '#00816D', '#D31749', '#6741CE', '#907200']],
  ['冷暖交替', ['#000000', '#AF2386', '#007A98', '#977500', '#4438C6', '#C93B21', '#20813F']],
  ['深浅交替', ['#111827', '#008990', '#8F1D42', '#4073DD', '#B94700', '#006240', '#9943C2']],
  ['青色主音', ['#007C91', ...Object.values(SCALE_DEGREE_COLORS).slice(1)]],
  ['红色光谱', ['#D52231', '#C45A00', '#927400', '#238143', '#037E99', '#244ACB', '#9236AD']],
  ['蓝色主音', ['#184EC5', '#C05109', '#00815A', '#8A35B6', '#D31F36', '#007E96', '#957200']],
  ['紫色主音', ['#692AC7', '#028170', '#CC3426', '#2264B9', '#A42273', '#488023', '#AD6100']],
  ['绿色主音', ['#006646', '#E11D48', '#2766CA', '#987100', '#7737AC', '#00828A', '#BC4600']],
] as const

export function PaletteReviewPage() {
  const [mode, setMode] = useState('色块')
  const [expanded, setExpanded] = useState<number>()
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
      {['黑色主音', '彩色主音'].map((title, group) => <section key={title}>
        <div className="palette-heading">
          <h2>{title}</h2>
          {[1, 2, 3, 4, 5, 6, 7].map(n => <span key={n}>{n}</span>)}
        </div>
        {palettes.slice(group * 5, group * 5 + 5).map(([name, colors], index) => {
          const id = group * 5 + index + 1
          return <button key={id} type="button" className="palette-row" aria-expanded={expanded === id}
            onClick={() => setExpanded(expanded === id ? undefined : id)}>
            <span className="palette-label"><b>{String(id).padStart(2, '0')}</b>{name}</span>
            {colors.map((color, i) => <span key={i} className="palette-sample" title={color}
              style={{ color, backgroundColor: mode === '色块' ? color : undefined }}>
              {mode === '符头' ? <i /> : mode === '数字' ? i + 1 : null}
            </span>)}
            {expanded === id && <span className="palette-values">{colors.join('  ')}</span>}
          </button>
        })}
      </section>)}
      <p>点击任一行查看色值。预览不会改变谱面设置。</p>
    </section>
  </main>
}
