import { useState, type RefObject } from 'react'

function prepareBody(article: HTMLElement, withImages: boolean) {
  const body = article.cloneNode(true) as HTMLElement
  body.querySelector('h1')?.remove()
  for (const list of body.querySelectorAll('dl')) {
    const paragraph = document.createElement('p')
    for (const term of list.querySelectorAll('dt')) {
      const label = document.createElement('strong')
      label.textContent = term.textContent
      if (paragraph.childNodes.length) paragraph.append(document.createElement('br'))
      paragraph.append(label, '　' + term.nextElementSibling!.textContent)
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
  for (const cell of body.querySelectorAll<HTMLElement>('td, th')) {
    cell.style.cssText = 'border:1px solid #ccdcd6;padding:6px;text-align:left'
  }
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
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [manual, setManual] = useState('')

  function showManual(text: string) {
    setManual(text)
    setMessage('长按框内文字，选择「全选」后复制。')
  }

  async function copy(withImages: boolean) {
    if (!article.current || busy) return
    const { body, text } = prepareBody(article.current, withImages)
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
        setMessage('已复制图文，粘贴后请核对配图和表格。')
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
      } else if (article.current) showManual(prepareBody(article.current, false).text)
    }}>{manual ? '收起正文框' : '手动复制'}</button>
    <span role="status">{manual ? message : busy ? '正在复制…' : message || '正文仅含文字，所有方式均不含标题。'}</span>
    {manual && <textarea readOnly aria-label="文章正文" value={manual} onFocus={e => e.currentTarget.select()} />}
  </div>
}
