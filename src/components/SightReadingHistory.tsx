import { useEffect, useMemo, useRef, useState } from 'react'
import {
  EMPTY_FILTER, emptyHistory, emptyTotals, historyCurve, historyTotals, practiceConfigurationKey, practiceSpeed,
  type HistoryPreferences, type HistoryPoint, type PracticeHistory, type PracticeTotals,
} from '../lib/sight-reading-history'
import { earKeys } from '../lib/ear-exercise'
import { historyStores } from '../lib/sight-reading-history-storage'
import { displaySightReadingPitch, sightReadingRangeLabel, SIGHT_READING_RHYTHM_LEVELS } from '../lib/sight-reading'

const metrics = {
  reading: { name: '视奏', label: '速度', unit: '音/分钟', axis: '行', count: '音', step: 30, value: practiceSpeed },
  rhythm: { name: '节奏', label: '平均偏差', unit: '毫秒', axis: '行', count: '拍', step: 10,
    value: (t: PracticeTotals) => t.onsetCount ? t.onsetTotal / t.onsetCount : undefined },
  ear: { name: '练耳', label: '平均答题时间', unit: '秒', axis: '题', count: '题', step: 1,
    value: (t: PracticeTotals) => t.speedNotes ? (t.durationMs ?? 0) / t.speedNotes / 1000 : undefined },
}
type Metric = typeof metrics[keyof typeof metrics]
function formatMetric(metric: Metric, totals: PracticeTotals) {
  const value = metric.value(totals)
  return value === undefined ? '—' : value.toFixed(metric === metrics.ear ? 2 : 0)
}

const percent = (value: number, total: number) => total ? `${Math.round(value / total * 100)}%` : '—'

export function SightReadingHistory({ preferences }: { preferences: HistoryPreferences }) {
  const mode = preferences.mode ?? 'reading'
  const metric = metrics[mode]
  const { practiceHistoryStatus, readPracticeHistory, replacePracticeHistory, retryPracticeHistory, subscribePracticeHistory } = historyStores[mode]
  const [history, setHistory] = useState<PracticeHistory>(emptyHistory)
  const [scope, setScope] = useState<'all' | 'current'>('current')
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState('')
  const [clearing, setClearing] = useState(false)
  const [saving, setSaving] = useState(false)
  const initialTab = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    let active = true
    const refresh = () => { void readPracticeHistory().then(value => { if (active) { setHistory({ ...value }); setLoading(false) } }) }
    refresh()
    const unsubscribe = subscribePracticeHistory(refresh)
    window.addEventListener('focus', refresh)
    initialTab.current?.focus({ preventScroll: true })
    return () => { active = false; unsubscribe(); window.removeEventListener('focus', refresh) }
  }, [subscribePracticeHistory, readPracticeHistory])
  const configuration = practiceConfigurationKey(preferences)
  const summaries = useMemo(() => {
    const filter = { ...EMPTY_FILTER, configuration }
    // Individual ear questions score either 0% or 100%. Group longer runs for a readable trend.
    const pointLimit = mode === 'ear' ? 16 : undefined
    return {
      all: historyTotals(history, EMPTY_FILTER).all ?? emptyTotals(),
      allPoints: historyCurve(history, EMPTY_FILTER, false, pointLimit),
      current: historyTotals(history, filter).all ?? emptyTotals(),
      currentPoints: historyCurve(history, filter, true, pointLimit),
    }
  }, [history, configuration, mode])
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
  const pitch = `${displaySightReadingPitch(p.settings.key)} 调 · ${sightReadingRangeLabel(p.settings)}`
  const currentLabel = mode === 'ear' ? `练耳 · ${p.ear?.difficulty} · ${p.ear?.length} 个音` : mode === 'rhythm' ? `${rhythm?.label} · ${p.meter} · ${p.settings.tempo} BPM` : `${pitch} · 节奏${rhythm?.label}`
  return <div className="practice-history">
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
      <button type="button" role="tab" ref={initialTab} id="history-current-tab" tabIndex={scope === 'current' ? 0 : -1} aria-selected={scope === 'current'} aria-controls="history-panel" onClick={() => setScope('current')}>当前配置</button>
    </div>
    {!loading && <>
      <HistorySummary key={scope} metric={metric} title={scope === 'all' ? '全局' : '当前配置'} totals={scope === 'all' ? summaries.all : summaries.current} points={scope === 'all' ? summaries.allPoints : summaries.currentPoints}>
        <p className="practice-history-muted">{scope === 'all' ? mode === 'reading' ? '全部调、音域、节奏的练习记录' : `全部${metric.name}记录` : currentLabel}</p>
      </HistorySummary>
    </>}
    <section className="practice-history-section practice-history-management" aria-label="数据管理">
      {!clearing ? <div><button className="practice-history-clear" type="button" onClick={() => { setMessage(''); setClearing(true) }}>清空记录</button></div>
        : <div role="alert"><p>确认清空本机全部{metric.name}记录？此操作无法撤销。</p><div className="practice-history-actions">
          <button className="practice-history-clear" type="button" disabled={saving} onClick={() => { void clear() }}>{saving ? '正在清空…' : '确认清空'}</button>
          <button type="button" disabled={saving} onClick={() => setClearing(false)}>取消</button>
        </div></div>}
    </section>
  </div>
}

function EarBreakdown({ pairs }: { pairs: NonNullable<PracticeTotals['earPairs']> }) {
  return <section className="ear-degrees" aria-labelledby="ear-degrees-title">
    <h3 id="ear-degrees-title">音级辨认</h3>
    <table className="ear-breakdown" aria-labelledby="ear-degrees-title">
      <thead><tr><th>音级</th><th>答对 / 总数</th><th>正确率</th><th>误听为 × 次数</th></tr></thead>
      <tbody>{earKeys.map(({ pitchClass, label, accidental }) => {
        const counts = earKeys.map(key => ({ ...key, count: pairs[pitchClass + '-' + key.pitchClass] ?? 0 }))
        const total = counts.reduce((sum, key) => sum + key.count, 0)
        if (accidental && !total) return null
        const correct = counts[pitchClass]!.count
        const errors = counts.filter(key => key.pitchClass !== pitchClass && key.count).sort((a, b) => b.count - a.count)
        return <tr key={pitchClass}><th scope="row">{label}</th><td>{correct} / {total}</td>
          <td><div className="ear-accuracy">{percent(correct, total)}
            {total > 0 && <span aria-hidden="true"><i style={{ width: percent(correct, total) }} /></span>}
          </div></td>
          <td>{errors.length ? <div className="ear-errors">{errors.map(key =>
            <span key={key.pitchClass}>{key.label} × {key.count}</span>)}</div> : '—'}</td></tr>
      })}</tbody>
    </table>
    <p className="practice-history-muted">仅统计有逐音记录的题目，升降同音合并计算。</p>
  </section>
}

function HistorySummary({ metric, title, totals, points, children }: {
  metric: Metric; title: string; totals: PracticeTotals; points: HistoryPoint[]; children?: React.ReactNode
}) {
  const [pointIndex, setPointIndex] = useState(-1)
  const index = Math.min(pointIndex < 0 ? points.length - 1 : pointIndex, points.length - 1)
  const current = points[index]
  const ear = metric === metrics.ear
  return <section id="history-panel" className="practice-history-section" role="tabpanel" aria-label={title} aria-labelledby={title === '全局' ? 'history-all-tab' : 'history-current-tab'}>
    {children}
    <dl className="practice-history-totals">
      <div><dt>练习数量</dt><dd>{totals.notes.toLocaleString()} <small>{metric.count}</small></dd></div>
      <div><dt>准确率</dt><dd>{percent(totals.first, totals.notes)}</dd></div>
      <div><dt>{metric.label}</dt><dd>{formatMetric(metric, totals)} <small>{metric.unit}</small></dd></div>
    </dl>
    {points.length ? <>
      {ear && <h3>练习趋势</h3>}
      <div className="practice-history-legend"><span>━ 准确率（左轴）</span><span>┄ {metric.label}（右轴 · {metric.unit}）</span></div>
      <HistoryChart metric={metric} points={points} selected={index} onSelect={setPointIndex} title={title} />
      {current && (ear ? <p className="ear-interval" role="status">
        <span>第 {current.from + 1}{current.to > current.from + 1 && '–' + current.to} 题</span>
        <span>准确率 {percent(current.totals.first, current.totals.notes)}</span>
        <span>平均 {formatMetric(metric, current.totals)} 秒</span>
      </p> : <p className="practice-history-muted" role="status">第 {current.from + 1}–{current.to} {metric.axis} · 准确率 {percent(current.totals.first, current.totals.notes)} · {metric.label} {formatMetric(metric, current.totals)} {metric.unit}</p>)}
    </> : <p className="practice-history-muted">{title === '全局' ? '尚无练习记录。' : '此配置下尚无练习记录。'}</p>}
    {metric === metrics.ear && totals.earPairs && <EarBreakdown pairs={totals.earPairs} />}
  </section>
}

function HistoryChart({ metric, points, selected, onSelect, title }: { metric: Metric; points: HistoryPoint[]; selected: number; onSelect: (index: number) => void; title: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const element = canvas.current!
    const draw = () => {
      const width = element.clientWidth
      if (!width) return
      const height = element.clientHeight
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
      const axisMax = Math.max(2, Math.ceil(Math.max(...points.map(point => metric.value(point.totals) ?? 0)) / metric.step)) * metric.step
      for (const fraction of [0, .5, 1]) {
        const y = bottom - fraction * (bottom - top)
        ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke()
        ctx.fillText(`${Math.round(100 * fraction)}%`, 0, y + 4)
        ctx.textAlign = 'right'; ctx.fillText(String(axisMax * fraction), width, y + 4); ctx.textAlign = 'left'
      }
      const min = points[0]!.from, max = points.at(-1)!.to
      ctx.fillText(String(min), left, height - 10)
      ctx.textAlign = 'right'; ctx.fillText(`累计 ${max} ${metric.axis}`, right, height - 10); ctx.textAlign = 'left'
      const x = (point: HistoryPoint) => left + ((point.from + point.to) / 2 - min) / Math.max(1, max - min) * (right - left)
      const series = [
        { color: '#176e6e', dashed: false, value: (p: HistoryPoint) => p.totals.first / p.totals.notes },
        { color: '#a35114', dashed: true, value: (p: HistoryPoint) => { const v = metric.value(p.totals); return v === undefined ? undefined : v / axisMax } },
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
  }, [metric, points, selected])
  return <canvas ref={canvas} className="practice-history-chart" role="img" tabIndex={0}
    aria-label={`${title}准确率与${metric.label}曲线，横轴为练习${metric.axis}数，左轴为准确率，右轴为${metric.unit}。点击或按左右方向键查看区间。`}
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
