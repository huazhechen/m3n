import { useState, type RefObject } from 'react'

// Match the table block markup used by md-to-zhihu. Keep the header in
// the first tbody row, and use ordinary cells for every data row.
function prepareTable(table: HTMLTableElement) {
  const [headings, ...rows] = Array.from(table.rows, row =>
    Array.from(row.cells, cell => cell.textContent ?? ''))
  const result = document.createElement('table')
  result.dataset.draftNode = 'block'
  result.dataset.draftType = 'table'
  result.dataset.size = 'normal'
  const tbody = result.createTBody()
  for (const [index, cells] of [headings!, ...rows].entries()) {
    const row = tbody.insertRow()
    for (const value of cells) {
      const cell = document.createElement(index === 0 ? 'th' : 'td')
      cell.textContent = value
      row.append(cell)
    }
  }
  table.replaceWith(result)

  // Text-only paste needs explicit column labels to remain readable on narrow screens.
  return rows.map(([label, ...values]) => {
    const fields = values.map((value, index) => {
      const heading = headings![index + 1]
      return values.length === 1 || heading === '取样规则与示例' ? value : `${heading} ${value}`
    })
    const line = `【${label}】${fields.join('，')}`
    return line.endsWith('。') ? line : line + '。'
  }).join('\n\n')
}

function prepareBody(article: HTMLElement) {
  const body = article.cloneNode(true) as HTMLElement
  body.querySelector('h1')?.remove()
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
  for (const img of body.querySelectorAll('img')) {
    img.setAttribute('src', img.src)
    img.removeAttribute('loading')
    img.style.cssText = 'max-width:100%;height:auto'
    const paragraph = document.createElement('p')
    img.replaceWith(paragraph)
    paragraph.append(img)
  }
  const blocks = Array.from(body.children, block => {
    if (block instanceof HTMLTableElement) return prepareTable(block)
    block.removeAttribute('id')
    const copy = block.cloneNode(true) as Element
    for (const br of copy.querySelectorAll('br')) br.replaceWith('\n')
    return copy.textContent?.trim()
  })
  return { body, text: blocks.filter(Boolean).join('\n\n') }
}

// The editor may not be able to retrieve local SVG URLs. Embed the diagrams as PNGs.
async function richBody(body: HTMLElement) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (ctx) {
    for (const img of body.querySelectorAll('img')) {
      try {
        await img.decode()
        canvas.width = img.naturalWidth
        canvas.height = img.naturalHeight
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        img.src = canvas.toDataURL('image/png')
      } catch {
        // Keep the absolute URL and caption if decoding or canvas export is unavailable.
      }
    }
  }
  return new Blob([body.innerHTML], { type: 'text/html' })
}

function copyPlainText(text: string) {
  const field = document.createElement('textarea')
  field.value = text
  field.readOnly = true
  field.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px'
  document.body.append(field)
  try {
    field.select()
    field.setSelectionRange(0, text.length)
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    field.remove()
  }
}

export function CopyTuningArticle({ article }: { article: RefObject<HTMLElement | null> }) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [manual, setManual] = useState('')

  async function copy() {
    if (!article.current || busy) return
    const { body, text } = prepareBody(article.current)
    setBusy(true)
    setManual('')
    setMessage('')
    try {
      if (navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
        try {
          // Start the write during the tap, before awaiting image loads on iOS.
          await navigator.clipboard.write([new ClipboardItem({
            'text/html': richBody(body),
            'text/plain': new Blob([text], { type: 'text/plain' }),
          })])
          setMessage('已复制正文，请在知乎核对五张表和六张评分图。')
          return
        } catch {
          // A mobile clipboard may accept text even if it rejects embedded images.
        }
      }
      await navigator.clipboard.writeText(text)
      setMessage('已复制纯文字，请按图注补充评分图。')
    } catch {
      if (copyPlainText(text)) setMessage('已复制纯文字，请按图注补充评分图。')
      else {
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
