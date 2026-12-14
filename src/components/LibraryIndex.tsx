import { useEffect, useMemo, useRef, useState, type PointerEvent, type CSSProperties } from 'react'

import { libraryIndexLayout, libraryIndexPosition, type LibraryIndexGroup, type LibraryIndexTargets } from '@m3n/score-core/library'

const webTargets: LibraryIndexTargets = {
  group: group => `library-group-${group.initial}`,
  score: (group, item) => `library-score-${group}-${item}`,
}

export function LibraryIndex({ groups, alphabetical }: { groups: LibraryIndexGroup[]; alphabetical: boolean }) {
  const rail = useRef<HTMLElement>(null)
  const [availableHeight, setAvailableHeight] = useState(444)
  const [active, setActive] = useState('')
  const [preview, setPreview] = useState<string | null>(null)
  const dragging = useRef<number | null>(null)
  useEffect(() => {
    const element = rail.current
    if (!element) return
    const update = () => {
      const style = getComputedStyle(element)
      const height = element.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
      setAvailableHeight(height)
    }
    update()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    observer?.observe(element)
    window.addEventListener('resize', update)
    return () => { observer?.disconnect(); window.removeEventListener('resize', update) }
  }, [])
  const { entries: sampled, itemHeight, fontSize } = useMemo(
    () => libraryIndexLayout(groups, availableHeight, alphabetical, webTargets),
    [groups, availableHeight, alphabetical],
  )

  useEffect(() => {
    let frame = 0
    const targets = sampled.map(entry => document.getElementById(entry.target)).filter((target): target is HTMLElement => target !== null)
    const update = () => {
      const atBottom = window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2
      const headerBottom = document.querySelector('.library-page-header')?.getBoundingClientRect().bottom ?? 100
      const headingHeight = document.querySelector('.library-group-heading')?.getBoundingClientRect().height ?? 0
      const passed = atBottom ? targets : targets.filter(target => target.getBoundingClientRect().top <= headerBottom + (alphabetical ? 0 : headingHeight) + 1)
      const current = passed[passed.length - 1] ?? targets[0]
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
  }, [sampled, alphabetical])

  const jump = (target: string) => {
    const element = document.getElementById(target)
    const header = document.querySelector<HTMLElement>('.library-page-header')
    const heading = element?.closest('.library-group')?.querySelector<HTMLElement>('.library-group-heading')
    if (element?.classList.contains('score-card') && header && heading) {
      // Category cards must clear both sticky layers, including the heading's gap.
      const headerBottom = (parseFloat(getComputedStyle(header).top) || 0) + header.getBoundingClientRect().height
      const headingHeight = heading.getBoundingClientRect().height + (parseFloat(getComputedStyle(heading).marginBottom) || 0)
      window.scrollTo({ top: window.scrollY + element.getBoundingClientRect().top - headerBottom - headingHeight, behavior: 'instant' })
    } else {
      element?.scrollIntoView({ block: 'start', behavior: 'instant' })
    }
    setActive(target)
  }
  const track = (event: PointerEvent<HTMLElement>) => {
    const first = event.currentTarget.querySelector('button')
    if (!first || !sampled.length) return
    const index = libraryIndexPosition(event.clientY, first.getBoundingClientRect().top, itemHeight, sampled.length)
    const entry = sampled[index]!
    jump(entry.target)
    setPreview(entry.label)
  }
  const finish = (event: PointerEvent<HTMLElement>) => {
    if (dragging.current !== event.pointerId) return
    dragging.current = null
    setPreview(null)
  }

  return <>
    <nav ref={rail} className="library-letter-index"
      style={{ '--library-index-item-height': `${itemHeight}px`, '--library-index-font-size': `${fontSize}px` } as CSSProperties} aria-label="乐谱首字母索引"
      onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0) return
        dragging.current = event.pointerId
        event.currentTarget.setPointerCapture(event.pointerId)
        track(event)
      }}
      onPointerMove={event => { if (dragging.current === event.pointerId) track(event) }}
      onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}>
      {sampled.map(({ target, label, title }) => <button type="button" key={target} data-target={target}
        aria-label={`跳到${title}`}
        aria-current={active === target ? 'location' : undefined}
        onClick={() => { if (dragging.current === null) jump(target) }}>
        {label}
      </button>)}
    </nav>
    {preview && <div className="library-index-preview" aria-hidden="true">{preview}</div>}
  </>
}
