import { useState, type RefObject } from 'react'

// Paste targets cannot load the site's stylesheet. Keep basic formatting on the
// elements themselves, with bold labels that survive removal of colors.
function styleForPaste(body: HTMLElement) {
  for (const table of body.querySelectorAll('table')) {
    table.style.cssText = 'width:100%;border-collapse:collapse;line-height:1.55;color:#202e29'
    table.setAttribute('border', '1')
    table.setAttribute('cellpadding', '6')
    for (const row of table.rows) {
      const header = row.parentElement === table.tHead
      for (const cell of row.cells) {
        cell.style.cssText = 'border:1px solid #ccdcd6;padding:6px;text-align:left;vertical-align:top'
        cell.style.backgroundColor = header ? '#e9f3ee' : row.rowIndex % 2 ? '#ffffff' : '#f7faf8'
        if (header) cell.style.color = '#165653'
        if (cell.tagName === 'TH') cell.style.fontWeight = 'bold'
      }
    }
  }
  for (const formula of body.querySelectorAll<HTMLElement>('.tuning-formula')) {
    formula.style.cssText = 'padding:10px 16px;background:#eef5f0;border-left:3px solid #639281;font-weight:bold'
  }
}

// Some mobile editors discard the entire table on paste. Keep each row
// self-contained even when the destination only accepts plain text.
function expandTables(body: HTMLElement) {
  for (const table of body.querySelectorAll('table')) {
    const headings = Array.from(table.tHead!.rows[0]!.cells, cell => cell.textContent)
    const paragraphs = Array.from(table.tBodies[0]!.rows, row => {
      const paragraph = document.createElement('p')
      const label = document.createElement('strong')
      label.textContent = `【${row.cells[0]!.textContent}】`
      paragraph.append(label)
      for (let i = 1; i < row.cells.length; i++) {
        if (i > 1) paragraph.append('，')
        if (headings.length > 2 && headings[i] !== '取样规则与示例') paragraph.append(headings[i] + ' ')
        paragraph.append(...row.cells[i]!.childNodes)
      }
      if (!paragraph.textContent?.endsWith('。')) paragraph.append('。')
      return paragraph
    })
    table.replaceWith(...paragraphs)
  }
}

function prepareBody(article: HTMLElement, withImages: boolean, zhihu: boolean) {
  const body = article.cloneNode(true) as HTMLElement
  body.querySelector('h1')?.remove()
  if (zhihu) expandTables(body)
  for (const list of body.querySelectorAll('dl')) {
    const paragraph = document.createElement('p')
    const tradeoffs = list.classList.contains('tuning-tradeoffs')
    if (withImages && tradeoffs) {
      paragraph.style.cssText = 'background:#f5f7f4;color:#202e29;border-radius:8px;padding:12px 16px;line-height:1.8'
    }
    const colors = tradeoffs ? ['#165653', '#984321'] : ['#176244', '#85580c', '#9c3428']
    for (const [index, term] of list.querySelectorAll('dt').entries()) {
      const label = document.createElement('strong')
      label.textContent = zhihu ? `【${term.textContent}】` : term.textContent
      if (withImages) label.style.color = colors[index]!
      if (paragraph.childNodes.length) paragraph.append(document.createElement('br'))
      paragraph.append(label, zhihu ? '' : '　', term.nextElementSibling!.textContent ?? '')
    }
    list.replaceWith(paragraph)
  }
  for (const img of body.querySelectorAll('img')) {
    if (!withImages) {
      img.remove()
      continue
    }
    img.setAttribute('src', img.src)
    img.removeAttribute('loading')
    img.style.cssText = 'max-width:100%;height:auto'
  }
  if (withImages) styleForPaste(body)
  for (const el of body.querySelectorAll('header, section, figure')) el.replaceWith(...el.childNodes)
  const blocks = Array.from(body.children, block => {
    if (block instanceof HTMLTableElement) {
      return Array.from(block.rows, row => Array.from(row.cells, c => c.textContent).join('　')).join('\n')
    }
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
  const [zhihu, setZhihu] = useState(true)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [manual, setManual] = useState('')

  function showManual(text: string) {
    setManual(text)
    setMessage('长按框内文字，选择「全选」后复制。')
  }

  async function copy(withImages: boolean) {
    if (!article.current || busy) return
    const { body, text } = prepareBody(article.current, withImages, zhihu)
    setBusy(true)
    setManual('')
    setMessage('')
    try {
      if (withImages && navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
        // Start the write in the tap handler, before awaiting image loads on iOS.
        await navigator.clipboard.write([new ClipboardItem({
          'text/html': richBody(body),
          'text/plain': new Blob([text], { type: 'text/plain' }),
        })])
        setMessage(zhihu ? '已复制图文，表格已转为分段文字。' : '已复制图文，粘贴后请核对配图和表格。')
        return
      }
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text)
      else if (!copyPlainText(text)) return showManual(text)
      setMessage('已复制正文文字，配图需单独添加。')
    } catch {
      if (!withImages && copyPlainText(text)) setMessage('已复制正文文字，配图需单独添加。')
      else showManual(text)
    } finally {
      setBusy(false)
    }
  }

  return <div className="tuning-copy">
    <button type="button" onClick={() => copy(false)} disabled={busy}>复制正文</button>
    <button type="button" onClick={() => copy(true)} disabled={busy}>复制图文</button>
    <button type="button" aria-expanded={!!manual} onClick={() => {
      if (manual) {
        setManual('')
        setMessage('')
      } else if (article.current) showManual(prepareBody(article.current, false, zhihu).text)
    }}>{manual ? '收起正文框' : '手动复制'}</button>
    <label>
      <input type="checkbox" checked={zhihu} disabled={busy} onChange={event => {
        setZhihu(event.target.checked)
        setMessage('')
        setManual('')
      }} />
      知乎兼容模式（表格转为分段文字）
    </label>
    <span role="status">{manual ? message : busy ? '正在复制…' : message || '正文仅含文字，所有方式均不含标题。'}</span>
    {manual && <textarea readOnly aria-label="文章正文" value={manual} onFocus={e => e.currentTarget.select()} />}
  </div>
}
