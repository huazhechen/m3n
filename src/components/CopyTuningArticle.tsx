import { useEffect, useState, type RefObject } from 'react'
import { HARMONICA_TUNINGS } from '../lib/harmonica-diagram'
import { HARMONICA_TUNING_NAMES } from '../lib/harmonica-scales'
import tuningImages from 'virtual:m3n-harmonica-tuning-svg'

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

type Part = '主帖' | '一楼附录'

function prepareText(article: HTMLElement, part: Part) {
  const body = article.cloneNode(true) as HTMLElement
  for (const block of Array.from(body.children)) {
    if (block.matches('#model, #references') !== (part === '一楼附录')) block.remove()
  }
  for (const table of body.querySelectorAll('table')) expandTable(table)
  for (const list of body.querySelectorAll('dl')) {
    list.replaceWith(...Array.from(list.querySelectorAll('dt'), term =>
      labeledParagraph(term.textContent ?? '', term.nextElementSibling?.textContent ?? '')))
  }
  for (const br of body.querySelectorAll('br')) br.replaceWith('\r\n')
  const blocks = Array.from(body.querySelectorAll<HTMLElement>('h2, h3, p, figcaption, .tuning-formula'), block => {
    const text = block.dataset.tieba ?? block.textContent?.trim()
    return block.tagName === 'H2' ? `【${text}】` : text
  })
  if (part === '主帖') blocks.push('评分方法和参考资料见一楼。')
  return blocks.filter(Boolean).join('\r\n\r\n')
}

function DiagramDownloads() {
  const [images, setImages] = useState<Record<string, string>>({})

  useEffect(() => {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    const diagrams = HARMONICA_TUNINGS.map(tuning => {
      const img = new Image()
      const fallback = () => setImages(current => ({ ...current, [tuning]: '' }))
      img.onerror = fallback
      img.onload = () => {
        if (!ctx) return fallback()
        try {
          canvas.width = img.naturalWidth * 2
          canvas.height = img.naturalHeight * 2
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
          const png = canvas.toDataURL('image/png')
          setImages(current => ({ ...current, [tuning]: png }))
        } catch {
          fallback()
        }
      }
      img.src = tuningImages[tuning]
      return img
    })
    return () => {
      for (const img of diagrams) {
        img.onload = null
        img.onerror = null
      }
    }
  }, [])

  return <div className="tuning-copy-images">
    <p>下载高清评分图，按图号添加到贴吧主帖</p>
    {HARMONICA_TUNINGS.map((tuning, index) => {
      const name = HARMONICA_TUNING_NAMES[tuning]
      const png = images[tuning]
      if (png === undefined) return <button key={tuning} disabled>图{index + 1} 加载中</button>
      const format = png ? 'png' : 'svg'
      return <a key={tuning} href={png || tuningImages[tuning]}
        download={`图${index + 1}-${name}调音.${format}`}
        aria-label={`下载图 ${index + 1} ${name}调音 ${format.toUpperCase()}`}>
        ↓ 图{index + 1} {name}{!png && ' SVG'}
      </a>
    })}
  </div>
}

// Rich paste can flatten paragraph boundaries in the Tieba editor.
async function writeClipboard(text: string) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Older browsers may still allow copying a selected text field.
    }
  }
  const field = document.createElement('textarea')
  field.value = text
  field.readOnly = true
  field.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px'
  document.body.append(field)
  try {
    field.focus()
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

  async function copy(part: Part) {
    if (!article.current || busy) return
    const text = prepareText(article.current, part)
    setBusy(true)
    setManual('')
    setMessage('')
    try {
      if (await writeClipboard(text)) {
        setMessage(`已复制${part}（${text.length} 字符，含换行）`)
      } else {
        setManual(text)
        setMessage(`请长按下方文字，全选后复制${part}。`)
      }
    } finally {
      setBusy(false)
    }
  }

  return <div className="tuning-copy">
    <button type="button" onClick={() => copy('主帖')} disabled={busy}>复制贴吧主帖</button>
    <button type="button" onClick={() => copy('一楼附录')} disabled={busy}>复制一楼附录</button>
    <span role="status">{busy ? '正在复制…' : message}</span>
    {manual && <textarea readOnly aria-label="文章正文" value={manual} onFocus={e => e.currentTarget.select()} />}
    <DiagramDownloads />
  </div>
}
