import { useEffect, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import '../styles/icons.css'

// Each mark uses one ink. The openings in the shapes are transparent.
const concepts = [
  { id: '01', name: '一排孔', idea: '用四个留白交代口琴。', path: 'M32 28h32a20 20 0 0 1 0 40H32a20 20 0 0 1 0-40Zm-4 14a6 6 0 1 0 0 12 6 6 0 1 0 0-12Zm14 0a6 6 0 1 0 0 12 6 6 0 1 0 0-12Zm14 0a6 6 0 1 0 0 12 6 6 0 1 0 0-12Zm14 0a6 6 0 1 0 0 12 6 6 0 1 0 0-12Z' },
  { id: '02', name: '错拍', idea: '四片簧片排成轻微的节奏。', path: 'M15 46a6 6 0 0 1 12 0v14a6 6 0 0 1-12 0Zm18-9a6 6 0 0 1 12 0v23a6 6 0 0 1-12 0Zm18 0a6 6 0 0 1 12 0v23a6 6 0 0 1-12 0Zm18-9a6 6 0 0 1 12 0v32a6 6 0 0 1-12 0Z' },
  { id: '03', name: '半音键', idea: '把半音阶口琴的滑键留在右侧。', path: 'M27 28h37l9 10v7h8a5 5 0 0 1 0 10h-8v3l-9 10H27a14 14 0 0 1-14-14V42a14 14 0 0 1 14-14Zm1 14a4 4 0 0 0 0 8h5a4 4 0 0 0 0-8Zm16 0a4 4 0 0 0 0 8h5a4 4 0 0 0 0-8Zm16 0a4 4 0 0 0 0 8h5a4 4 0 0 0 0-8Z' },
  { id: '04', name: '上下盖', idea: '只留下两块盖板和中间一道缝。', path: 'M13 42c2-8 9-14 20-14h30c11 0 18 6 20 14a2 2 0 0 1-2 2H15a2 2 0 0 1-2-2Zm0 12a2 2 0 0 1 2-2h66a2 2 0 0 1 2 2c-2 8-9 14-20 14H33c-11 0-18-6-20-14Z' },
  { id: '05', name: '三孔并列', idea: '放大吹孔间隔，去掉外壳。', path: 'M20 32h10a6 6 0 0 1 6 6v20a6 6 0 0 1-6 6H20a6 6 0 0 1-6-6V38a6 6 0 0 1 6-6Zm5 9a4 4 0 0 0-4 4v6a4 4 0 0 0 8 0v-6a4 4 0 0 0-4-4Zm18-9h10a6 6 0 0 1 6 6v20a6 6 0 0 1-6 6H43a6 6 0 0 1-6-6V38a6 6 0 0 1 6-6Zm5 9a4 4 0 0 0-4 4v6a4 4 0 0 0 8 0v-6a4 4 0 0 0-4-4Zm18-9h10a6 6 0 0 1 6 6v20a6 6 0 0 1-6 6H66a6 6 0 0 1-6-6V38a6 6 0 0 1 6-6Zm5 9a4 4 0 0 0-4 4v6a4 4 0 0 0 8 0v-6a4 4 0 0 0-4-4Z' },
  { id: '06', name: '吹与吸', idea: '两道反向气流，围出琴身。', path: 'M17 29h45v-5a2 2 0 0 1 3-1.7L82 33a2 2 0 0 1 0 3.4L65 47a2 2 0 0 1-3-1.7V40H17a5.5 5.5 0 0 1 0-11Zm62 38H34v5a2 2 0 0 1-3 1.7L14 63a2 2 0 0 1 0-3.4L31 49a2 2 0 0 1 3 1.7V56h45a5.5 5.5 0 0 1 0 11Z' },
  { id: '07', name: '敞口', idea: '两孔接一个播放三角，顺着琴身开口向右。', path: 'M76 27a5 5 0 0 1 0 10H34a11 11 0 0 0 0 22h42a5 5 0 0 1 0 10H34a21 21 0 0 1 0-42Zm-39 15a6 6 0 1 0 0 12 6 6 0 1 0 0-12Zm17 0a6 6 0 1 0 0 12 6 6 0 1 0 0-12ZM66 42.5a1.5 1.5 0 0 1 2.3-1.3l10 5.5a1.5 1.5 0 0 1 0 2.6l-10 5.5a1.5 1.5 0 0 1-2.3-1.3Z' },
  { id: '08', name: '一口气', idea: '一根连音弧掠过三个音点。', path: 'M17 45a5 5 0 0 1-.3-7c15.7-17 42.8-18.1 61.5-4.5a5 5 0 1 1-5.8 8.1c-14.7-10.8-35.9-10-48.3 3.2a5 5 0 0 1-7.1.2Zm11 9a7 7 0 1 0 0 14 7 7 0 1 0 0-14Zm20-4a7 7 0 1 0 0 14 7 7 0 1 0 0-14Zm20 4a7 7 0 1 0 0 14 7 7 0 1 0 0-14Z' },
  { id: '09', name: 'M 字簧', idea: 'Max 的 M 借来一排吹孔。', path: 'M15 63V30a5 5 0 0 1 8.2-3.8L48 46.9l24.8-20.7A5 5 0 0 1 81 30v33a5 5 0 0 1-10 0V40.7L51.2 57.2a5 5 0 0 1-6.4 0L25 40.7V63a5 5 0 0 1-10 0Zm20 1h2a4 4 0 0 1 0 8h-2a4 4 0 0 1 0-8Zm12 0h2a4 4 0 0 1 0 8h-2a4 4 0 0 1 0-8Zm12 0h2a4 4 0 0 1 0 8h-2a4 4 0 0 1 0-8Z' },
  { id: '10', name: '点播键', idea: '让播放箭头占据一格吹孔。', path: 'M27 29h42a19 19 0 0 1 0 38H27a19 19 0 0 1 0-38Zm-1 14a5 5 0 1 0 0 10 5 5 0 1 0 0-10Zm16 0a5 5 0 1 0 0 10 5 5 0 1 0 0-10Zm16-3v16a2 2 0 0 0 3 1.7l13-8a2 2 0 0 0 0-3.4l-13-8a2 2 0 0 0-3 1.7Z' },
  { id: '11', name: '两行谱', idea: '把吹孔节奏拆成高低两行。', path: 'M16 33h17a6 6 0 0 1 0 12H16a6 6 0 0 1 0-12Zm32 0h4a6 6 0 0 1 0 12h-4a6 6 0 0 1 0-12Zm19 0h13a6 6 0 0 1 0 12H67a6 6 0 0 1 0-12ZM16 51h4a6 6 0 0 1 0 12h-4a6 6 0 0 1 0-12Zm19 0h22a6 6 0 0 1 0 12H35a6 6 0 0 1 0-12Zm37 0h8a6 6 0 0 1 0 12h-8a6 6 0 0 1 0-12Z' },
  { id: '12', name: '口字印', idea: '把「口」字和琴身叠在一起。', path: 'M28 23h40a8 8 0 0 1 8 8v34a8 8 0 0 1-8 8H28a8 8 0 0 1-8-8V31a8 8 0 0 1 8-8Zm3 11v11h34V34Zm0 20v8h6v-8Zm14 0v8h6v-8Zm14 0v8h6v-8Z' },
]

const palettes = [
  { name: '墨青', surface: '#174f54', ink: '#fbf7e9' },
  { name: '钴蓝', surface: '#243ea6', ink: '#fffdf7' },
  { name: '砖红', surface: '#944332', ink: '#fff4e7' },
  { name: '黑白', surface: '#212121', ink: '#fff' },
]

function Mark({ path, size, shape }: { path: string; size: number; shape: 'square' | 'circle' }) {
  return <svg className="icon-mark" viewBox="0 0 96 96" width={size} height={size} aria-hidden="true" focusable="false">
    {shape === 'circle' ? <circle cx="48" cy="48" r="48" /> : <rect width="96" height="96" rx="22" />}
    <path className="icon-mark-ink" d={path} fillRule="evenodd" />
  </svg>
}

export function IconsPage() {
  const [palette, setPalette] = useState(palettes[0]!)
  const theme = { '--mark-surface': palette.surface, '--mark-ink': palette.ink } as CSSProperties

  useEffect(() => {
    const previousTitle = document.title
    document.title = 'Max口琴谱 · 图标选稿'
    return () => { document.title = previousTitle }
  }, [])

  return <main className="icons-page" style={theme}>
    <header className="icons-header">
      <span className="icons-wordmark">Max<span>口琴谱</span></span>
      <Link to="/">← 返回乐谱网站</Link>
    </header>

    <section className="icons-intro" aria-labelledby="icons-title">
      <div className="icons-intro-copy">
        <p className="icons-eyebrow"><span aria-hidden="true" /> 品牌图标选稿</p>
        <h1 id="icons-title">几笔画<span>口琴</span></h1>
        <p className="icons-lede">从琴身、吹孔和簧片出发，做成 {concepts.length} 款单色图标。每款都可以对照看方标、微信圆形头像和 16px 浏览器标签。</p>
      </div>
      <div className="icons-palette" role="group" aria-label="预览配色">
        <p>预览配色</p>
        <div className="icons-swatches">
          {palettes.map(option => <button type="button" key={option.name} aria-pressed={option === palette} onClick={() => setPalette(option)}>
            <span style={{ backgroundColor: option.surface }} aria-hidden="true" />{option.name}
          </button>)}
        </div>
      </div>
    </section>

    <section className="icons-gallery" aria-label="图标方案">
      {concepts.map(concept => <article className="icon-card" key={concept.id} id={`icon-${concept.id}`}>
        <div className="icon-card-label">
          <span className="icon-number">{concept.id}</span>
          <h2>{concept.name}</h2>
        </div>
        <div className="icon-previews">
          <div className="icon-preview icon-preview-square"><Mark path={concept.path} size={96} shape="square" /><span>方标</span></div>
          <div className="icon-preview icon-preview-circle"><Mark path={concept.path} size={48} shape="circle" /><span>微信圆形</span></div>
          <div className="icon-preview icon-preview-tab"><Mark path={concept.path} size={16} shape="square" /><span>16px</span></div>
        </div>
        <p className="icon-card-caption">{concept.idea}</p>
      </article>)}
    </section>
  </main>
}
