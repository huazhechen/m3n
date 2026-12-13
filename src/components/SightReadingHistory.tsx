import { useEffect, useMemo, useRef, useState } from 'react'
import {
  EMPTY_FILTER, emptyHistory, emptyTotals, historyCurve, historyTotals, practiceConfigurationKey, practiceSpeed,
  type HistoryPoint, type PracticeHistory, type PracticeTotals,
} from '../lib/sight-reading-history'
import { practiceHistoryStatus, readPracticeHistory, replacePracticeHistory, retryPracticeHistory, subscribePracticeHistory } from '../lib/sight-reading-history-storage'
import { displaySightReadingPitch, sightReadingRangeLabel, SIGHT_READING_RHYTHM_LEVELS } from '../lib/sight-reading'
import type { SightReadingPreferences } from '../lib/sight-reading-preferences'

const speed = (totals: PracticeTotals) => { const value = practiceSpeed(totals); return value === undefined ? '—' : `${Math.round(value)}` }
const percent = (value: number, total: number) => total ? `${Math.round(value / total * 100)}%` : '—'

export function SightReadingHistory({ preferences, onClose }: { preferences: SightReadingPreferences; onClose: () => void }) {
  const [history, setHistory] = useState<PracticeHistory>(emptyHistory)
  const [scope, setScope] = useState<'all' | 'current'>('current')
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
      allPoints: historyCurve(history),
      current: historyTotals(history, filter).all ?? emptyTotals(),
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
  return <div className="practice-history">
    <header className="practice-history-header"><h2 ref={heading} tabIndex={-1}>练习记录</h2><button type="button" onClick={onClose}>返回练习</button></header>
    {loading && <p role="status">正在读取练习记录…</p>}
    {practiceHistoryStatus() && <div role="alert"><p>{practiceHistoryStatus()}</p><button type="button" onClick={() => { void retryPracticeHistory() }}>重试保存</button></div>}
    {message && <p role="status">{message}</p>}

    <div className="practice-history-tabs" role="tablist" aria-label="统计范围" onKeyDown={event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
      event.preventDefault()
      const next = event.key === 'Home' ? 'all' : event.key === 'End' ? 'current' : scope === 'all' ? 'current' : 'all'
      setScope(next)
      event.currentTarget.querySelector<HTMLButtonElement>(`#history-${next}-tab`)?.focus()
    }}>
      <button type="button" role="tab" id="history-all-tab" tabIndex={scope === 'all' ? 0 : -1} aria-selected={scope === 'all'} aria-controls="history-panel" onClick={() => setScope('all')}>全局</button>
      <button type="button" role="tab" id="history-current-tab" tabIndex={scope === 'current' ? 0 : -1} aria-selected={scope === 'current'} aria-controls="history-panel" onClick={() => setScope('current')}>当前配置</button>
    </div>
    {!loading && <>
      <HistorySummary title={scope === 'all' ? '全局' : '当前配置'} totals={scope === 'all' ? summaries.all : summaries.current} points={scope === 'all' ? summaries.allPoints : summaries.currentPoints}>
        <p className="practice-history-muted">{scope === 'all' ? '全部调、音域、节奏的练习记录' : `${displaySightReadingPitch(p.settings.key)} 调 · ${sightReadingRangeLabel(p.settings)} · 节奏${rhythm?.label}`}</p>
      </HistorySummary>
    </>}
    <section className="practice-history-section practice-history-management" aria-label="数据管理">
      {!clearing ? <div><button className="practice-history-clear" type="button" onClick={() => { setMessage(''); setClearing(true) }}>清空记录</button></div>
        : <div role="alert"><p>确认清空本机全部练习记录？此操作无法撤销。</p><div className="practice-history-actions">
          <button className="practice-history-clear" type="button" disabled={saving} onClick={() => { void clear() }}>{saving ? '正在清空…' : '确认清空'}</button>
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
  return <section id="history-panel" className="practice-history-section" role="tabpanel" aria-label={title} aria-labelledby={title === '全局' ? 'history-all-tab' : 'history-current-tab'}>
    {children}
    <dl className="practice-history-totals">
      <div><dt>练习数量</dt><dd>{totals.notes.toLocaleString()} <small>音</small></dd></div>
      <div><dt>准确率</dt><dd>{percent(totals.first, totals.notes)}</dd></div>
      <div><dt>速度</dt><dd>{speed(totals)} <small>音/分钟</small></dd></div>
    </dl>
    <p className="practice-history-muted">准确率按首次答对计算。速度为每分钟练习音数，自由练习计入纠错用时，跟拍练习按谱面时值计算。</p>
    {points.length ? <>
      <div className="practice-history-legend"><span>━ 准确率（左轴）</span><span>┄ 速度（右轴 · 音/分钟）</span></div>
      <HistoryChart points={points} selected={index} onSelect={setPointIndex} title={title} />
      {current && <p className="practice-history-muted" role="status">第 {current.from + 1}–{current.to} 行 · 准确率 {percent(current.totals.first, current.totals.notes)} · 速度 {speed(current.totals)} 音/分钟</p>}
    </> : <p className="practice-history-muted">{title === '全局' ? '尚无练习记录。' : '此配置下尚无练习记录。'}</p>}
  </section>
}

function HistoryChart({ points, selected, onSelect, title }: { points: HistoryPoint[]; selected: number; onSelect: (index: number) => void; title: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const element = canvas.current!
    const draw = () => {
      const width = element.clientWidth
      if (!width) return
      const height = 200
      const scale = window.devicePixelRatio || 1
      element.width = width * scale
      element.height = height * scale
      const ctx = element.getContext('2d')
      if (!ctx) return
      ctx.scale(scale, scale)
      const left = 40, right = width - 44, top = 14, bottom = height - 32
      ctx.font = '12px system-ui'
      ctx.fillStyle = '#4e6660'
      ctx.strokeStyle = '#d7e1d9'
      const maxSpeed = Math.max(60, Math.ceil(Math.max(...points.map(point => practiceSpeed(point.totals) ?? 0)) / 30) * 30)
      for (const fraction of [0, .5, 1]) {
        const y = bottom - fraction * (bottom - top)
        ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke()
        ctx.fillText(`${Math.round(100 * fraction)}%`, 0, y + 4)
        ctx.textAlign = 'right'; ctx.fillText(String(Math.round(maxSpeed * fraction)), width, y + 4); ctx.textAlign = 'left'
      }
      const min = points[0]!.from, max = points.at(-1)!.to
      ctx.fillText(String(min), left, height - 10)
      ctx.textAlign = 'right'; ctx.fillText(`累计 ${max} 行`, right, height - 10); ctx.textAlign = 'left'
      const x = (point: HistoryPoint) => left + ((point.from + point.to) / 2 - min) / Math.max(1, max - min) * (right - left)
      const series = [
        { color: '#176e6e', dashed: false, value: (p: HistoryPoint) => p.totals.first / p.totals.notes },
        { color: '#a35114', dashed: true, value: (p: HistoryPoint) => { const v = practiceSpeed(p.totals); return v === undefined ? undefined : v / maxSpeed } },
      ]
      for (const line of series) {
        ctx.strokeStyle = line.color; ctx.lineWidth = 2; ctx.setLineDash(line.dashed ? [5, 4] : []); ctx.beginPath()
        let connected = false
        for (const point of points) {
          const value = line.value(point)
          if (value === undefined) { connected = false; continue }
          const y = bottom - value * (bottom - top)
          if (connected) ctx.lineTo(x(point), y)
          else ctx.moveTo(x(point), y)
          connected = true
        }
        ctx.stroke(); ctx.setLineDash([])
        points.forEach((point, index) => {
          const value = line.value(point)
          if (value === undefined) return
          ctx.fillStyle = line.color; ctx.beginPath(); ctx.arc(x(point), bottom - value * (bottom - top), index === selected ? 5 : 3, 0, Math.PI * 2); ctx.fill()
        })
      }
    }
    draw()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(draw) : undefined
    observer?.observe(element)
    window.addEventListener('resize', draw)
    return () => { observer?.disconnect(); window.removeEventListener('resize', draw) }
  }, [points, selected])
  return <canvas ref={canvas} className="practice-history-chart" role="img" tabIndex={0}
    aria-label={`${title}准确率与速度曲线，横轴为练习行数，左轴为准确率，右轴为音/分钟。点击或按左右方向键查看区间。`}
    onKeyDown={event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home' && event.key !== 'End') return
      event.preventDefault()
      onSelect(event.key === 'Home' ? 0 : event.key === 'End' ? points.length - 1 : Math.max(0, Math.min(points.length - 1, selected + (event.key === 'ArrowLeft' ? -1 : 1))))
    }} onClick={event => {
      const bounds = event.currentTarget.getBoundingClientRect()
      const fraction = Math.max(0, Math.min(1, (event.clientX - bounds.left - 40) / Math.max(1, bounds.width - 84)))
      const target = points[0]!.from + fraction * (points.at(-1)!.to - points[0]!.from)
      onSelect(points.reduce((best, point, index) => Math.abs((point.from + point.to) / 2 - target) < Math.abs((points[best]!.from + points[best]!.to) / 2 - target) ? index : best, 0))
    }} />
}
