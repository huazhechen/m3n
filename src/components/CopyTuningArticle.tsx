import { useState, type RefObject } from 'react'

// Use a minimal spreadsheet-style fragment, including when copying one
// standalone table into the editor. Never flatten a table into prose.
function prepareTable(source: HTMLTableElement) {
  const table = document.createElement('table')
  const tbody = table.createTBody()
  const text = Array.from(source.rows, (row, index) => {
    const tr = tbody.insertRow()
    return Array.from(row.cells, cell => {
      const next = document.createElement(index === 0 ? 'th' : 'td')
      next.textContent = cell.textContent
      tr.append(next)
      return cell.textContent
    }).join('\t')
  }).join('\n')
  return { html: table.outerHTML, text }
}

function prepareBody(article: HTMLElement) {
  const body = article.cloneNode(true) as HTMLElement
  body.querySelector('h1')?.remove()
  // Embedded images may display in the editor but disappear from its preview.
  for (const img of body.querySelectorAll('img')) img.remove()
  for (const list of body.querySelectorAll('dl')) {
    const paragraphs = Array.from(list.querySelectorAll('dt'), term => {
      const paragraph = document.createElement('p')
      const label = document.createElement('strong')
      label.textContent = `【${term.textContent}】`
      paragraph.append(label, term.nextElementSibling!.textContent ?? '')
      return paragraph
    })
    list.replaceWith(...paragraphs)
  }

  // Use standalone paragraphs instead of relying on the page's grid, colors or line breaks.
  for (const block of body.querySelectorAll('.tuning-formula, figcaption')) {
    const p = document.createElement('p')
    p.append(...block.childNodes)
    block.replaceWith(p)
  }
  for (const el of body.querySelectorAll('header, section, figure')) el.replaceWith(...el.childNodes)
  const blocks = Array.from(body.children, block => {
    if (block instanceof HTMLTableElement) return prepareTable(block)
    block.removeAttribute('id')
    const html = block.outerHTML
    for (const br of block.querySelectorAll('br')) br.replaceWith('\n')
    return { html, text: block.textContent?.trim() }
  })
  return {
    html: blocks.map(block => block.html).join(''),
    text: blocks.map(block => block.text).filter(Boolean).join('\n\n'),
  }
}

async function scoreImages(article: HTMLElement) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return []
  const diagrams = Array.from(article.querySelectorAll<HTMLImageElement>('figure img'))
  const images: string[] = []
  for (const diagram of diagrams) {
    try {
      const img = new Image()
      img.src = diagram.src
      await img.decode()
      canvas.width = img.naturalWidth * 2
      canvas.height = img.naturalHeight * 2
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      images.push(canvas.toDataURL('image/png'))
    } catch {
      // Preserve the original figure number when a single diagram fails.
      images.push('')
    }
  }
  return images
}

// Older mobile browsers can still supply rich HTML via the synchronous copy event.
function legacyCopy(html: string, text: string) {
  let rich = false
  function onCopy(event: ClipboardEvent) {
    if (!event.clipboardData) return
    event.clipboardData.setData('text/plain', text)
    event.clipboardData.setData('text/html', html)
    event.preventDefault()
    rich = true
  }
  const field = document.createElement('textarea')
  field.value = text
  field.readOnly = true
  field.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px'
  document.body.append(field)
  document.addEventListener('copy', onCopy)
  try {
    field.focus()
    field.select()
    field.setSelectionRange(0, text.length)
    if (document.execCommand('copy')) return rich ? 'rich' : 'plain'
  } catch {
    return undefined
  } finally {
    document.removeEventListener('copy', onCopy)
    field.remove()
  }
}

async function writeClipboard(html: string, text: string) {
  if (navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
    try {
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([text], { type: 'text/plain' }),
      })])
      return 'rich'
    } catch {
      // Try the synchronous copy event before falling back to text alone.
    }
  }
  const copied = legacyCopy(html, text)
  if (copied) return copied
  try {
    await navigator.clipboard.writeText(text)
    return 'plain'
  } catch {
    return undefined
  }
}

export function CopyTuningArticle({ article }: { article: RefObject<HTMLElement | null> }) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [manual, setManual] = useState('')
  const [images, setImages] = useState<string[]>([])
  const [tables, setTables] = useState<string[]>([])
  const [target, setTarget] = useState(0)

  async function copy() {
    if (!article.current || busy) return
    const sources = article.current.querySelectorAll('table')
    const table = sources[target - 1]
    const { html, text } = table ? prepareTable(table) : prepareBody(article.current)
    if (!tables.length) setTables(Array.from(sources, t => t.getAttribute('aria-label') ?? ''))
    if (!images.length) void scoreImages(article.current).then(setImages)
    setBusy(true)
    setManual('')
    setMessage('')
    try {
      const result = await writeClipboard(html, text)
      if (result === 'rich') {
        setMessage(table ? '已单独复制表格，请在知乎对应位置粘贴。' : '已复制正文和五张表。如有缺表，请在下方选择该表，再点一次复制。')
      } else if (result === 'plain') {
        setMessage('仅复制了纯文本，表格以制表符分列。')
      } else {
        setManual(text)
        setMessage('请长按下方文字，全选后复制。')
      }
    } finally {
      setBusy(false)
    }
  }

  return <div className="tuning-copy">
    <button type="button" onClick={copy} disabled={busy}>一键复制为知乎内容</button>
    <span role="status">{busy ? '正在复制…' : message}</span>
    {tables.length > 0 && <label>复制范围
      <select disabled={busy} value={target} onChange={event => {
        setTarget(Number(event.target.value))
        setManual('')
        setMessage('')
      }}>
        <option value={0}>整篇正文（含五张表）</option>
        {tables.map((label, i) => <option key={label} value={i + 1}>表 {i + 1}　{label}</option>)}
      </select>
    </label>}
    {manual && <textarea readOnly aria-label="文章正文" value={manual} onFocus={e => e.currentTarget.select()} />}
    {images.length > 0 && <div className="tuning-copy-images">
      <p>长按保存评分图，再用知乎的图片功能插入对应图注上方。</p>
      {images.map((src, i) => <div key={i}>
        {src && <img src={src} alt={`评分图 ${i + 1}`} />}
        图 {i + 1}{!src && ' 未生成'}
      </div>)}
    </div>}
  </div>
}
