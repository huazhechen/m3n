import { useEffect, useMemo, useRef, useState } from 'react'
import {
  EMPTY_FILTER, emptyHistory, emptyTotals, historyCurve, historyTotals, practiceConfigurationKey,
  type HistoryPoint, type PracticeHistory, type PracticeTotals,
} from '../lib/sight-reading-history'
import { practiceHistoryStatus, readPracticeHistory, replacePracticeHistory, retryPracticeHistory, subscribePracticeHistory } from '../lib/sight-reading-history-storage'
import { displaySightReadingPitch, sightReadingRangeLabel, SIGHT_READING_RHYTHM_LEVELS } from '../lib/sight-reading'
import { SIGHT_READING_LABEL_MODES } from '../lib/harmonica-sight-reading'
import type { SightReadingPreferences } from '../lib/sight-reading-preferences'

const percent = (value: number, total: number) => total ? `${Math.round(value / total * 100)}%` : '—'

export function SightReadingHistory({ preferences, onClose }: { preferences: SightReadingPreferences; onClose: () => void }) {
  const [history, setHistory] = useState<PracticeHistory>(emptyHistory)
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState('')
  const [clearing, setClearing] = useState(false)
  const [saving, setSaving] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    let active = true
    const refresh = () => { void readPracticeHistory().then(value => { if (active) { setHistory({ ...value }); setLoading(false) } }) }
    refresh()
    const unsubscribe = subscribePracticeHistory(refresh)
    window.addEventListener('focus', refresh)
    heading.current?.focus()
    return () => { active = false; unsubscribe(); window.removeEventListener('focus', refresh) }
  }, [])
  const configuration = practiceConfigurationKey(preferences)
  const summaries = useMemo(() => {
    const filter = { ...EMPTY_FILTER, configuration }
    return {
      all: historyTotals(history, EMPTY_FILTER).all ?? emptyTotals(),
      current: historyTotals(history, filter).all ?? emptyTotals(),
      allPoints: historyCurve(history),
      currentPoints: historyCurve(history, filter, true),
    }
  }, [history, configuration])
  const clear = async () => {
    setSaving(true)
    try {
      await replacePracticeHistory(emptyHistory())
      setClearing(false)
      setMessage('练习记录已清空。')
    } catch { setMessage('清空失败，请重试。') }
    finally { setSaving(false) }
  }
  const p = preferences
  const rhythm = SIGHT_READING_RHYTHM_LEVELS.find(level => level.rhythms.length === p.settings.rhythms.length && level.rhythms.every(value => p.settings.rhythms.includes(value)))
  const label = SIGHT_READING_LABEL_MODES.find(mode => mode.value === p.labelMode)?.label
  return <div className="practice-history">
    <header className="practice-history-header"><h2 ref={heading} tabIndex={-1}>练习记录</h2><button type="button" onClick={onClose}>返回练习</button></header>
    {loading && <p role="status">正在读取练习记录…</p>}
    {practiceHistoryStatus() && <div role="alert"><p>{practiceHistoryStatus()}</p><button type="button" onClick={() => { void retryPracticeHistory() }}>重试保存</button></div>}
    {message && <p role="status">{message}</p>}
    <p className="practice-history-muted">准确率按首次答对计算，纠正、漏音和中断均计入练习数量。</p>
    {!loading && <>
      <HistorySummary title="全部练习" totals={summaries.all} points={summaries.allPoints} />
      <HistorySummary key={configuration} title="当前配置" totals={summaries.current} points={summaries.currentPoints}>
        <p className="practice-history-muted">{displaySightReadingPitch(p.settings.key)} 调 · {sightReadingRangeLabel(p.settings)} · 节奏{rhythm?.label} · {p.settings.tempo === 'free' ? '自由速度' : `${p.settings.tempo} BPM`} · {label} · {p.buttonLayout === 'harmonica' ? '口琴布局' : '顺序布局'} · 麦克风{p.microphone ? '开' : '关'} · 按键发声{p.soundEnabled ? '开' : '关'} · {p.continuous ? '无限模式' : '普通模式'}</p>
      </HistorySummary>
    </>}
    <section className="practice-history-section" aria-label="数据管理">
      {!clearing ? <div><button type="button" onClick={() => { setMessage(''); setClearing(true) }}>清空记录</button></div>
        : <div role="alert"><p>确认清空本机全部练习记录？此操作无法撤销。</p><div className="practice-history-actions">
          <button type="button" disabled={saving} onClick={() => { void clear() }}>{saving ? '正在清空…' : '确认清空'}</button>
          <button type="button" disabled={saving} onClick={() => setClearing(false)}>取消</button>
        </div></div>}
    </section>
  </div>
}

function HistorySummary({ title, totals, points, children }: {
  title: string; totals: PracticeTotals; points: HistoryPoint[]; children?: React.ReactNode
}) {
  const [pointIndex, setPointIndex] = useState(-1)
  const index = Math.min(pointIndex < 0 ? points.length - 1 : pointIndex, points.length - 1)
  const current = points[index]
  return <section className="practice-history-section" aria-label={title}>
    <h3>{title}</h3>
    {children}
    <dl className="practice-history-totals">
      <div><dt>练习数量</dt><dd>{totals.notes.toLocaleString()} <small>音</small></dd></div>
      <div><dt>首次正确率</dt><dd>{percent(totals.first, totals.notes)}</dd></div>
    </dl>
    {points.length ? <>
      <HistoryChart points={points} selected={index} onSelect={setPointIndex} title={title} />
      {current && <p className="practice-history-muted" role="status">第 {current.from + 1}–{current.to} 音 · 首次正确率 {percent(current.totals.first, current.totals.notes)}</p>}
    </> : <p className="practice-history-muted">{title === '当前配置' ? '此配置下尚无练习记录。' : '尚无练习记录，练习后会自动保存。'}</p>}
  </section>
}

function HistoryChart({ points, selected, onSelect, title }: { points: HistoryPoint[]; selected: number; onSelect: (index: number) => void; title: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const element = canvas.current!
    const draw = () => {
      const width = element.clientWidth
      if (!width) return
      const height = 160
      const scale = window.devicePixelRatio || 1
      element.width = width * scale
      element.height = height * scale
      const ctx = element.getContext('2d')
      if (!ctx) return
      ctx.scale(scale, scale)
      const left = 40, right = width - 14, top = 14, bottom = height - 32
      ctx.font = '12px system-ui'
      ctx.fillStyle = '#4e6660'
      ctx.strokeStyle = '#d7e1d9'
      for (const fraction of [0, .5, 1]) {
        const y = bottom - fraction * (bottom - top)
        ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke()
        ctx.fillText(`${Math.round(100 * fraction)}%`, 0, y + 4)
      }
      const min = points[0]!.from, max = points.at(-1)!.to
      ctx.fillText(String(min), left, height - 10)
      ctx.textAlign = 'right'; ctx.fillText(`累计 ${max} 音`, right, height - 10); ctx.textAlign = 'left'
      const position = (point: HistoryPoint) => [
        left + (point.to - min) / Math.max(1, max - min) * (right - left),
        bottom - point.totals.first / point.totals.notes * (bottom - top),
      ] as const
      ctx.strokeStyle = '#176e6e'; ctx.lineWidth = 2; ctx.beginPath()
      points.forEach((point, index) => {
        const [x, y] = position(point)
        if (index) ctx.lineTo(x, y)
        else ctx.moveTo(x, y)
      })
      ctx.stroke()
      points.forEach((point, index) => {
        const [x, y] = position(point)
        ctx.fillStyle = '#176e6e'; ctx.beginPath(); ctx.arc(x, y, index === selected ? 5 : 3, 0, Math.PI * 2); ctx.fill()
      })
    }
    draw()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(draw) : undefined
    observer?.observe(element)
    window.addEventListener('resize', draw)
    return () => { observer?.disconnect(); window.removeEventListener('resize', draw) }
  }, [points, selected])
  return <canvas ref={canvas} className="practice-history-chart" role="img" tabIndex={0}
    aria-label={`${title}准确率曲线，横轴为累计练习音数，纵轴为首次正确率。点击或按左右方向键查看区间。`}
    onKeyDown={event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home' && event.key !== 'End') return
      event.preventDefault()
      onSelect(event.key === 'Home' ? 0 : event.key === 'End' ? points.length - 1 : Math.max(0, Math.min(points.length - 1, selected + (event.key === 'ArrowLeft' ? -1 : 1))))
    }} onClick={event => {
      const bounds = event.currentTarget.getBoundingClientRect()
      const fraction = Math.max(0, Math.min(1, (event.clientX - bounds.left - 40) / Math.max(1, bounds.width - 54)))
      const target = points[0]!.from + fraction * (points.at(-1)!.to - points[0]!.from)
      onSelect(points.reduce((best, point, index) => Math.abs(point.to - target) < Math.abs(points[best]!.to - target) ? index : best, 0))
    }} />
}
