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

function prepareBody(article: HTMLElement, diagrams: Promise<string[]>) {
  const body = article.cloneNode(true) as HTMLElement
  for (const control of body.querySelectorAll('h1, .tuning-download')) control.remove()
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
    return copy.textContent?.trim()
  })
  return {
    html: diagrams.then(images => {
      pictures.forEach((img, index) => {
        img.src = images[index] || img.src
      })
      return body.innerHTML
    }),
    text: blocks.filter(Boolean).join('\n\n'),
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
      // Keep clipboard images at article size even after a high-resolution download.
      canvas.width = Number(diagram.getAttribute('width')) || img.naturalWidth
      canvas.height = Number(diagram.getAttribute('height')) || img.naturalHeight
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

  async function copy() {
    if (!article.current || busy) return
    const { html, text } = prepareBody(article.current, scoreImages(article.current))
    setBusy(true)
    setManual('')
    setMessage('')
    try {
      const result = await writeClipboard(html, text)
      if (result === 'rich') {
        setMessage('已复制正文和评分图，请在知乎预览中核对图片。')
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
    <button type="button" onClick={copy} disabled={busy}>一键复制为知乎内容</button>
    <span role="status">{busy ? '正在复制…' : message}</span>
    {manual && <textarea readOnly aria-label="文章正文" value={manual} onFocus={e => e.currentTarget.select()} />}
  </div>
}
