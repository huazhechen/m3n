import { useState, type RefObject } from 'react'

function labeledParagraph(label: string, text: string) {
  const paragraph = document.createElement('p')
  const title = document.createElement('strong')
  title.textContent = `【${label}】`
  paragraph.append(title, text)
  return paragraph
}

// Mobile editors can discard entire tables. Each row should also make sense in plain text.
function expandTable(table: HTMLTableElement) {
  const headings = Array.from(table.tHead!.rows[0]!.cells, cell => cell.textContent)
  const paragraphs = Array.from(table.tBodies[0]!.rows, row => {
    const [label, ...values] = Array.from(row.cells, cell => cell.textContent ?? '')
    if (values.length === 1) return labeledParagraph(label!, values[0]!)
    if (headings[1] === '取样规则与示例') {
      return labeledParagraph(label!, `权重 ${values[1]}。${values[0]}。`)
    }
    if (headings[1] === '整句成本') {
      return labeledParagraph(label!, `整句成本 ${values[0]}（${values[1]}）。`)
    }
    const fields = values.map((value, i) => `${headings[i + 1]} ${value}`)
    return labeledParagraph(label!, fields.join('，') + '。')
  })
  table.replaceWith(...paragraphs)
}

function prepareBody(article: HTMLElement, diagrams: Promise<ScoreImage[]>) {
  const body = article.cloneNode(true) as HTMLElement
  body.querySelector('h1')?.remove()
  for (const table of body.querySelectorAll('table')) expandTable(table)
  for (const list of body.querySelectorAll('dl')) {
    list.replaceWith(...Array.from(list.querySelectorAll('dt'), term =>
      labeledParagraph(term.textContent ?? '', term.nextElementSibling?.textContent ?? '')))
  }

  // Use standalone paragraphs instead of relying on the page's grid, colors or line breaks.
  for (const block of body.querySelectorAll('.tuning-formula, figcaption')) {
    const p = document.createElement('p')
    p.append(...block.childNodes)
    block.replaceWith(p)
  }
  for (const el of body.querySelectorAll('header, section, figure')) el.replaceWith(...el.childNodes)
  const pictures = Array.from(body.querySelectorAll('img'))
  for (const img of pictures) {
    img.removeAttribute('loading')
    img.style.cssText = 'max-width:100%;height:auto'
    const paragraph = document.createElement('p')
    img.replaceWith(paragraph)
    paragraph.append(img)
  }

  const blocks = Array.from(body.children, block => {
    block.removeAttribute('id')
    const copy = block.cloneNode(true) as Element
    for (const br of copy.querySelectorAll('br')) br.replaceWith('\n')
    const text = copy.textContent?.trim()
    return block.tagName === 'H2' ? `【${text}】` : text
  })
  return {
    html: diagrams.then(images => {
      pictures.forEach((img, index) => {
        img.src = images[index]?.inline || img.src
      })
      return body.innerHTML
    }),
    text: blocks.filter(Boolean).join('\n\n'),
  }
}

type ScoreImage = { inline: string; download: string }

async function scoreImages(article: HTMLElement) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return []
  const diagrams = Array.from(article.querySelectorAll<HTMLImageElement>('figure img'))
  const images: ScoreImage[] = []
  for (const diagram of diagrams) {
    try {
      const img = new Image()
      img.src = diagram.src
      await img.decode()
      // Keep the clipboard compact on phones, with a separate high-resolution copy for saving.
      const render = (scale: number) => {
        canvas.width = img.naturalWidth * scale
        canvas.height = img.naturalHeight * scale
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        return canvas.toDataURL('image/png')
      }
      images.push({ inline: render(1), download: render(2) })
    } catch {
      // Preserve the original figure number when a single diagram fails.
      images.push({ inline: '', download: '' })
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

async function writeClipboard(html: Promise<string>, text: string) {
  const blob = (markup: string) => new Blob([markup], { type: 'text/html' })
  if (navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
    try {
      await navigator.clipboard.write([new ClipboardItem({
        // Start the write in the original tap handler, before decoding the six images.
        'text/html': html.then(blob),
        'text/plain': new Blob([text], { type: 'text/plain' }),
      })])
      return 'rich'
    } catch {
      // Try the synchronous copy event before falling back to text alone.
    }
  }
  const copied = legacyCopy(await html, text)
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
  const [images, setImages] = useState<ScoreImage[]>([])

  async function copy() {
    if (!article.current || busy) return
    const diagrams = images.length ? Promise.resolve(images) : scoreImages(article.current)
    const { html, text } = prepareBody(article.current, diagrams)
    if (!images.length) void diagrams.then(setImages)
    setBusy(true)
    setManual('')
    setMessage('')
    try {
      const result = await writeClipboard(html, text)
      if (result === 'rich') {
        setMessage('已复制正文和评分图，请粘贴到贴吧发帖框，核对六张图是否齐全。')
      } else if (result === 'plain') {
        setMessage('仅复制了纯文本，请按图注补充评分图。')
      } else {
        setManual(text)
        setMessage('请长按下方文字，全选后复制。')
      }
    } finally {
      setBusy(false)
    }
  }

  return <div className="tuning-copy">
    <button type="button" onClick={copy} disabled={busy}>一键复制为百度贴吧</button>
    <span role="status">{busy ? '正在复制…' : message}</span>
    {manual && <textarea readOnly aria-label="文章正文" value={manual} onFocus={e => e.currentTarget.select()} />}
    {images.length > 0 && <div className="tuning-copy-images">
      <p>若粘贴后缺图，请长按保存下方高清图，再到贴吧按图号添加。</p>
      {images.map(({ download: src }, i) => <div key={i}>
        {src && <img src={src} alt={`评分图 ${i + 1}`} />}
        图 {i + 1}{!src && ' 未生成'}
      </div>)}
    </div>}
  </div>
}
