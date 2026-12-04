import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'

export type LibraryIndexEntry = { target: string; initial: string; title: string }

export function LibraryIndex({ entries }: { entries: LibraryIndexEntry[] }) {
  const rail = useRef<HTMLElement>(null)
  const [capacity, setCapacity] = useState(16)
  const [active, setActive] = useState(entries[0]?.target ?? '')
  const [preview, setPreview] = useState<string | null>(null)
  const dragging = useRef<number | null>(null)
  useEffect(() => {
    const element = rail.current
    if (!element) return
    const update = () => {
      const style = getComputedStyle(element)
      const height = element.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
      setCapacity(Math.max(2, Math.floor(height / 28)))
    }
    update()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    observer?.observe(element)
    window.addEventListener('resize', update)
    return () => { observer?.disconnect(); window.removeEventListener('resize', update) }
  }, [])
  const sampled = useMemo(() => {
    if (entries.length <= capacity) return entries
    return Array.from({ length: capacity }, (_, index) => entries[Math.round(index * (entries.length - 1) / (capacity - 1))]!)
  }, [entries, capacity])

  useEffect(() => {
    let frame = 0
    const targets = sampled.map(entry => document.getElementById(entry.target)).filter((target): target is HTMLElement => target !== null)
    const update = () => {
      const atBottom = window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2
      const headerBottom = document.querySelector('.library-page-header')?.getBoundingClientRect().bottom ?? 100
      const headingHeight = document.querySelector('.library-group-heading')?.getBoundingClientRect().height ?? 0
      const current = atBottom ? targets.at(-1) : targets.filter(target => target.getBoundingClientRect().top <= headerBottom + headingHeight + 8).at(-1) ?? targets[0]
      if (current) setActive(current.id)
    }
    const onScroll = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [sampled])

  const jump = (target: string) => {
    document.getElementById(target)?.scrollIntoView({ block: 'start', behavior: 'instant' })
    setActive(target)
  }
  const track = (event: PointerEvent<HTMLElement>) => {
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button')]
    const nearest = buttons.reduce<HTMLButtonElement | undefined>((best, button) => {
      const center = (element: HTMLElement) => { const box = element.getBoundingClientRect(); return box.top + box.height / 2 }
      return !best || Math.abs(center(button) - event.clientY) < Math.abs(center(best) - event.clientY) ? button : best
    }, undefined)
    const target = nearest?.dataset.target
    if (target) { jump(target); setPreview(nearest.textContent) }
  }
  const finish = (event: PointerEvent<HTMLElement>) => {
    if (dragging.current !== event.pointerId) return
    dragging.current = null
    setPreview(null)
  }

  return <>
    <nav ref={rail} className="library-letter-index" aria-label="乐谱首字母索引"
      onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0) return
        dragging.current = event.pointerId
        event.currentTarget.setPointerCapture(event.pointerId)
        track(event)
      }}
      onPointerMove={event => { if (dragging.current === event.pointerId) track(event) }}
      onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}>
      {sampled.map(({ target, initial, title }) => <button type="button" key={target} data-target={target}
        aria-label={`跳至《${title}》`}
        aria-current={active === target ? 'location' : undefined}
        onClick={() => { if (dragging.current === null) jump(target) }}>
        {initial}
      </button>)}
    </nav>
    {preview && <div className="library-index-preview" aria-hidden="true">{preview}</div>}
  </>
}
