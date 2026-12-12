import { useEffect, useMemo, useRef, useState } from 'react'
import {
  addTotals, dimensions, DIMENSION_NAMES, EMPTY_FILTER, HISTORY_LIMITS, RHYTHM_NAMES, emptyHistory, emptyTotals, histogramMedian,
  historyCurve, historyTotals, matchesHistoryFilter, quantile, totalNotes,
  type HistoryFilter, type PracticeHistory, type PracticeNote, type PracticeTotals, type PracticeRow,
} from '../lib/sight-reading-history'
import { parsePracticeBackup, practiceHistoryStatus, readPracticeHistory, replacePracticeHistory, retryPracticeHistory, subscribePracticeHistory } from '../lib/sight-reading-history-storage'
import { displaySightReadingPitch, sightReadingRangeLabel, SIGHT_READING_KEYS } from '../lib/sight-reading'
import { localDay } from '../lib/practice-time'
import { isFixedSightReadingLabel } from '../lib/harmonica-sight-reading'
import { type SightReadingPreferences } from '../lib/sight-reading-preferences'

const percent = (value: number, total: number) => total ? `${Math.round(value / total * 100)}%` : '—'
const seconds = (value: number | undefined) => value === undefined ? '—' : value === Number.MAX_VALUE ? '超过 30 秒' : `${(value / 1000).toFixed(2)} 秒`
const inputNames: Record<string, string> = { button: '屏幕按键', keyboard: '键盘', harmonica: '口琴' }
function dimensionLabel(dimension: string, value: string) {
  if (dimension === 'key') return `${displaySightReadingPitch(value)} 大调`
  if (dimension === 'register') return Number(value) === 0 ? '首调中音区' : `首调${Number(value) > 0 ? '高' : '低'} ${Math.abs(Number(value))} 个八度`
  if (dimension === 'position') {
    const position = Number(value)
    const name = 'EFGABCD'[((position % 7) + 7) % 7]
    return `${name}${Math.floor((position + 2) / 7) + 4} · ${position < 0 || position > 8 ? '谱外' : position % 2 === 0 ? `第 ${position / 2 + 1} 线` : `第 ${(position + 1) / 2} 间`}`
  }
  if (dimension === 'interval') return Number(value) === 0 ? '同音' : `${Number(value) > 0 ? '上行' : '下行'} ${Math.abs(Number(value)) + 1} 度`
  if (dimension === 'rhythm') return RHYTHM_NAMES[value] ?? value
  if (dimension === 'tempo') return value === 'free' ? '自由' : `${value} BPM`
  if (dimension === 'range') return `1–${value} 孔`
  if (dimension === 'layout') return value === 'harmonica' ? '口琴布局' : '顺序布局'
  if (dimension === 'octave') return value === 'required' ? '校验八度' : '音高类别'
  if (dimension === 'sound') return value === 'on' ? '开启' : '关闭'
  return value
}
function recentStatus(notes: PracticeNote[]) {
  if (notes.length < 200) return `样本不足 ${notes.length}/200 音`
  const recent = notes.slice(-200)
  const stable = [recent.slice(0, 100), recent.slice(100)].every(window => window.filter(note => note.first).length >= 95)
  return stable ? '准确稳定' : '练习中'
}
function noteSummary(notes: PracticeNote[]) {
  const totals = totalNotes(notes)
  const responses = notes.flatMap(note => note.responseMs === undefined ? [] : [note.responseMs])
  return `${notes.length} 音 · 首次正确 ${percent(totals.first, totals.notes)} · 中位用时 ${seconds(quantile(responses, .5))}`
}

export function SightReadingHistory({ onClose, onPractice }: { onClose: () => void; onPractice: (preferences: SightReadingPreferences) => void }) {
  const [history, setHistory] = useState<PracticeHistory>(emptyHistory)
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState('')
  const [filter, setFilter] = useState<HistoryFilter>(EMPTY_FILTER)
  const [dimension, setDimension] = useState('key')
  const [condition, setCondition] = useState('all')
  const [selected, setSelected] = useState('')
  const [pointIndex, setPointIndex] = useState(-1)
  const [axis, setAxis] = useState(false)
  const [metric, setMetric] = useState('accuracy')
  const [pendingImport, setPendingImport] = useState<PracticeHistory>()
  const [clearing, setClearing] = useState(false)
  const [openSessions, setOpenSessions] = useState<Set<string>>(() => new Set())
  const importInput = useRef<HTMLInputElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    let active = true
    const refresh = () => { void readPracticeHistory().then(value => { if (active) { setHistory({ ...value }); setLoading(false) } }) }
    refresh()
    const unsubscribe = subscribePracticeHistory(refresh)
    const onFocus = () => refresh()
    window.addEventListener('focus', onFocus)
    heading.current?.focus()
    return () => { active = false; unsubscribe(); window.removeEventListener('focus', onFocus) }
  }, [])
  const totals = useMemo(() => historyTotals(history, filter).all ?? emptyTotals(), [history, filter])
  const all = useMemo(() => historyTotals(history, EMPTY_FILTER).all ?? emptyTotals(), [history])
  const values = useMemo(() => historyTotals(history, filter, dimension), [history, filter, dimension])
  const points = useMemo(() => historyCurve(history, filter, axis), [history, filter, axis])
  const rows = history.rows.filter(row => row.notes.some(note => matchesHistoryFilter(row, note, filter)))
  const recent = rows.flatMap(row => row.notes.filter(note => matchesHistoryFilter(row, note, filter)))
  const currentPoint = points[Math.min(pointIndex < 0 ? points.length - 1 : pointIndex, points.length - 1)]
  const today = localDay(new Date())
  const todayNotes = rows.reduce((sum, row) => sum + row.notes.filter(note => localDay(new Date(note.completedAt ?? row.endedAt)) === today && matchesHistoryFilter(row, note, filter)).length, 0) + Object.entries(history.days[today] ?? {}).reduce((sum, [key, counts]) => {
    const parts = key.split('/')
    return [filter.input, filter.timing, filter.reading, filter.key ?? 'all'].every((value, index) => value === 'all' || value === parts[index]) ? sum + counts.notes : sum
  }, 0)
  const trainingDays = new Set([...Object.keys(history.days), ...history.rows.flatMap(row => row.notes.map(note => localDay(new Date(note.completedAt ?? row.endedAt))))]).size
  const conditions = [...new Map(rows.map(row => [conditionKey(row.preferences), row.preferences])).entries()]
  const sampleRows = rows.filter(row => condition === 'all' || conditionKey(row.preferences) === condition)
  const samplesByValue = new Map<string, PracticeNote[]>()
  for (const row of sampleRows) for (const note of row.notes) {
    if (!matchesHistoryFilter(row, note, filter)) continue
    for (const value of dimensionsFor(row, note, dimension)) {
      const samples = samplesByValue.get(value) ?? []
      samples.push(note)
      samplesByValue.set(value, samples)
    }
  }
  const sessions = [...new Set(rows.map(row => row.session))].reverse()
  const selectedNotes = samplesByValue.get(selected) ?? []
  const download = () => {
    const blob = new Blob([JSON.stringify(history)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `视奏练习记录-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const replace = async (next: PracticeHistory) => {
    try {
      await replacePracticeHistory(next)
      setPendingImport(undefined)
      setClearing(false)
      setSelected('')
      setPointIndex(-1)
      setMessage('练习记录已保存。')
    } catch { setMessage('保存失败，请重试。') }
  }
  return <div className="practice-history">
    <header className="practice-history-header"><h2 ref={heading} tabIndex={-1}>练习记录</h2><button type="button" onClick={onClose}>返回练习</button></header>
    {loading && <p role="status">正在读取练习记录…</p>}
    {practiceHistoryStatus() && <div role="alert"><p>{practiceHistoryStatus()}</p><button type="button" onClick={() => { void retryPracticeHistory() }}>重试保存</button></div>}
    {message && <p role="status">{message}</p>}
    <div className="practice-history-filters">
      <label>输入方式<select value={filter.input} onChange={event => { setFilter({ ...filter, input: event.target.value }); setPointIndex(-1) }}>
        <option value="all">全部</option>{Object.entries(inputNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <label>速度模式<select value={filter.timing} onChange={event => { setFilter({ ...filter, timing: event.target.value }); setPointIndex(-1) }}>
        <option value="all">全部</option><option value="free">自由</option><option value="timed">定速</option>
      </select></label>
      <label>读谱方式<select value={filter.reading} onChange={event => { setFilter({ ...filter, reading: event.target.value }); setPointIndex(-1) }}>
        <option value="all">全部</option><option value="movable">首调</option><option value="fixed">固定调</option>
      </select></label>
      <label>调号<select value={filter.key ?? 'all'} onChange={event => { setFilter({ ...filter, key: event.target.value }); setPointIndex(-1) }}>
        <option value="all">全部</option>{SIGHT_READING_KEYS.map(key => <option key={key} value={key}>{displaySightReadingPitch(key)}</option>)}
      </select></label>
    </div>
    <dl className="practice-history-totals">
      <div><dt>累计练习</dt><dd>{totals.notes.toLocaleString()} <small>音</small></dd></div>
      <div><dt>首次正确</dt><dd>{percent(totals.first, totals.notes)}</dd></div>
      <div><dt>今日练习</dt><dd>{todayNotes.toLocaleString()} <small>音</small></dd></div>
      <div><dt>最长连续正确</dt><dd>{totals.maxStreak.toLocaleString()} <small>音</small></dd></div>
    </dl>
    <p className="practice-history-muted">最近保留范围内练习 {trainingDays} 天 · 已纠正 {(totals.correct - totals.first).toLocaleString()} 音 · 漏音 {totals.missed.toLocaleString()} 音 · 中断 {totals.interrupted.toLocaleString()} 音 · 尝试 {totals.attempts.toLocaleString()} 次</p>
    {!all.notes && !loading && <p>完成一行练习后会自动保存。中途退出时保存已练部分。</p>}
    {!!points.length && <section className="practice-history-section" aria-label="累计音数成长曲线">
      <h3>随练习音数的变化</h3>
      <div className="practice-history-filters">
        <label>统计指标<select value={metric} onChange={event => setMetric(event.target.value)}>
          <option value="accuracy">首次正确率</option><option value="response">自由作答中位用时</option><option value="missed">漏音率</option><option value="onset">定速平均起音偏差</option>
        </select></label>
        <label>横轴<select value={axis ? 'filtered' : 'all'} onChange={event => setAxis(event.target.value === 'filtered')}>
          <option value="all">全部累计练习音数</option><option value="filtered">当前筛选累计音数</option>
        </select></label>
      </div>
      <HistoryChart points={points} metric={metric} onSelect={setPointIndex} />
      <label className="practice-history-point">查看统计区间<input type="range" min="0" max={Math.max(0, points.length - 1)} value={Math.min(pointIndex < 0 ? points.length - 1 : pointIndex, points.length - 1)} onChange={event => setPointIndex(Number(event.target.value))} /></label>
      {currentPoint && <p role="status">第 {currentPoint.from + 1}–{currentPoint.to} 音 · {currentPoint.totals.notes} 个筛选内音 · 首次正确 {percent(currentPoint.totals.first, currentPoint.totals.notes)} · 中位用时约 {seconds(histogramMedian(currentPoint.totals))}</p>}
      <p className="practice-history-muted">每 500 音一个区间，较早区间合并。历史用时采用固定直方图估计，近期明细提供精确分位数。</p>
    </section>}
    <section className="practice-history-section" aria-label="各维度训练水平">
      <h3>各维度训练水平</h3>
      <label>训练维度<select value={dimension} onChange={event => { setDimension(event.target.value); setSelected('') }}>
        {Object.entries(DIMENSION_NAMES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <label>近期水平的练习条件<select value={condition} onChange={event => setCondition(event.target.value)}>
        <option value="all">全部条件，综合查看</option>{conditions.map(([key, preferences]) => <option key={key} value={key}>{conditionLabel(preferences)}</option>)}
      </select></label>
      <div className="practice-history-table"><table><thead><tr><th>项目</th><th>累计音数</th><th>首次正确</th><th>近期状态</th></tr></thead>
        <tbody>{Object.entries(values).sort((a, b) => a[1].first / a[1].notes - b[1].first / b[1].notes || b[1].notes - a[1].notes).map(([value, total]) => {
          const samples = samplesByValue.get(value) ?? []
          return <tr key={value}><td><button type="button" aria-pressed={selected === value} onClick={() => setSelected(value)}>{dimensionLabel(dimension, value)}</button></td><td>{total.notes.toLocaleString()}</td><td>{percent(total.first, total.notes)}</td><td>{condition === 'all' && conditions.length > 1 ? '请选择练习条件' : recentStatus(samples)}</td></tr>
        })}</tbody></table></div>
      {!Object.keys(values).length && <p>此条件下尚无练习记录。</p>}
      {selected && values[selected] && <DimensionDetail name={dimensionLabel(dimension, selected)} notes={selectedNotes} totals={values[selected]!} rows={sampleRows} dimension={dimension} value={selected} filter={filter} />}
      <p className="practice-history-muted">准确稳定要求最近两个各 100 音窗口首次正确率均达到 95%。比较时可筛选输入与速度模式，并在历史中核对音域、节奏、八度及发声条件。</p>
    </section>
    <section className="practice-history-section" aria-label="练习历史">
      <h3>练习历史</h3>
      {sessions.slice(0, 50).map(session => {
        const sessionRows = rows.filter(row => row.session === session)
        const first = sessionRows[0]!
        const sessionNotes = sessionRows.flatMap(row => row.notes.filter(note => matchesHistoryFilter(row, note, filter)))
        const p = first.preferences
        return <details key={session} onToggle={event => {
          const open = event.currentTarget.open
          setOpenSessions(current => { const next = new Set(current); if (open) next.add(session); else next.delete(session); return next })
        }}>
          <summary>{new Date(first.createdAt).toLocaleString()} · {first.continuous ? '无限' : '普通'} · {noteSummary(sessionNotes)}</summary>
          {openSessions.has(session) && <>
            <p>{displaySightReadingPitch(p.settings.key)} 调 · {sightReadingRangeLabel(p.settings)} · {conditionLabel(p)}</p>
            <button type="button" onClick={() => onPractice(p)}>按此条件练习</button>
            {sessionRows.map(row => <HistoryRow key={row.id} row={row} />)}
          </>}
        </details>
      })}
      <p className="practice-history-muted">显示最近 50 次会话，可导出查看全部保留明细。</p>
    </section>
    <section className="practice-history-section" aria-label="记录存储">
      <h3>记录存储</h3>
      <p>本机保存 {history.rows.length.toLocaleString()}/{HISTORY_LIMITS.rows.toLocaleString()} 行明细、{history.rows.reduce((sum, row) => sum + row.notes.length, 0).toLocaleString()}/{HISTORY_LIMITS.notes.toLocaleString()} 音，数据 {(new Blob([JSON.stringify(history)]).size / 1024 / 1024).toFixed(2)}/8 MiB。</p>
      <p className="practice-history-muted">较早的 {history.archivedNotes.toLocaleString()} 音已汇入累计统计。成长曲线最多保留 256 个区间，旧区间自动合并。备份包含当前保留明细与汇总。</p>
      <div className="practice-history-actions"><button type="button" onClick={download}>导出备份</button><button type="button" onClick={() => importInput.current?.click()}>导入备份</button><button type="button" onClick={() => setClearing(true)}>清空记录</button></div>
      <input hidden ref={importInput} type="file" accept="application/json,.json" onChange={async event => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (!file) return
        if (file.size > HISTORY_LIMITS.bytes) { setMessage('文件超过 8 MiB 上限。'); return }
        try { setPendingImport(parsePracticeBackup(await file.text())); setMessage('') }
        catch (cause) { setMessage(cause instanceof Error ? cause.message : '无法读取备份。') }
      }} />
      {pendingImport && <div role="alert"><p>导入将以备份替换本机练习记录，共 {(historyTotals(pendingImport, EMPTY_FILTER).all?.notes ?? 0).toLocaleString()} 音。</p><button type="button" onClick={() => { void replace(pendingImport) }}>确认替换</button><button type="button" onClick={() => setPendingImport(undefined)}>取消</button></div>}
      {clearing && <div role="alert"><p>确认清空本机全部练习明细和累计统计？</p><button type="button" onClick={() => { void replace(emptyHistory()) }}>确认清空</button><button type="button" onClick={() => setClearing(false)}>取消</button></div>}
    </section>
    {!!recent.length && <p className="practice-history-muted">近期保留 {recent.length.toLocaleString()} 音 · {recentStatus(recent)}</p>}
  </div>
}

function HistoryRow({ row }: { row: PracticeRow }) {
  const [open, setOpen] = useState(false)
  return <details className="practice-history-row" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>第 {row.row + 1} 行{row.complete ? '' : ' · 未完成'} · {noteSummary(row.notes)}</summary>
    {open && <ol>{row.notes.map((note, index) => <li key={index}>{note.target.degree} · {note.target.name}{note.target.octave} · {inputNames[note.input]} · {note.interrupted ? '中断' : note.first ? '首次正确' : note.correct ? '已纠正' : '漏音'} · {note.attempts} 次{note.responseMs !== undefined && ` · ${seconds(note.responseMs)}`}{note.onsetMs !== undefined && ` · 起音 ${Math.round(note.onsetMs)} ms`}</li>)}</ol>}
  </details>
}
function dimensionsFor(row: PracticeHistory['rows'][number], note: PracticeNote, dimension: string) {
  return dimensions(row, note).filter(([name]) => name === dimension).map(([, value]) => value)
}
function conditionKey(preferences: SightReadingPreferences) {
  return JSON.stringify([preferences.settings.tempo, preferences.settings.lastHole, preferences.settings.rhythms, preferences.buttonLayout, preferences.soundEnabled, isFixedSightReadingLabel(preferences.labelMode)])
}
function conditionLabel(p: SightReadingPreferences) {
  return `${p.settings.tempo === 'free' ? '自由' : `${p.settings.tempo} BPM`} · 1–${p.settings.lastHole} 孔 · ${p.settings.rhythms.map(value => RHYTHM_NAMES[value]).join('、') || '四分'} · ${p.buttonLayout === 'harmonica' ? '校验八度' : '音高类别'} · ${isFixedSightReadingLabel(p.labelMode) ? '固定调' : '首调'} · 发声${p.soundEnabled ? '开' : '关'}`
}
function DimensionDetail({ name, notes, totals, rows, dimension, value, filter }: {
  name: string; notes: PracticeNote[]; totals: PracticeTotals; rows: PracticeHistory['rows']; dimension: string; value: string; filter: HistoryFilter
}) {
  const current = notes.slice(-200)
  const previous = notes.slice(-400, -200)
  const responses = current.flatMap(note => note.responseMs === undefined ? [] : [note.responseMs])
  const beforeResponses = previous.flatMap(note => note.responseMs === undefined ? [] : [note.responseMs])
  const median = quantile(responses, .5)
  const beforeMedian = quantile(beforeResponses, .5)
  const currentTotals = totalNotes(current)
  const previousTotals = totalNotes(previous)
  const speeds = new Map<string, { preferences: SightReadingPreferences; notes: PracticeNote[] }>()
  for (const row of rows) {
    if (row.preferences.settings.tempo === 'free') continue
    const key = conditionKey(row.preferences)
    const group = speeds.get(key) ?? { preferences: row.preferences, notes: [] }
    group.notes.push(...row.notes.filter(note => matchesHistoryFilter(row, note, filter) && dimensionsFor(row, note, dimension).includes(value)))
    speeds.set(key, group)
  }
  const stableSpeeds = [...speeds.values()].filter(group => recentStatus(group.notes) === '准确稳定')
  return <div className="practice-history-detail">
    <h4>{name}</h4>
    <p>最近练习 {new Date(totals.lastAt).toLocaleString()} · {recentStatus(notes)}</p>
    <p>近期 {current.length} 音 · 首次正确 {percent(currentTotals.first, current.length)} · 作答中位用时 {seconds(median)} · P90 {seconds(quantile(responses, .9))}</p>
    {previous.length === 200 && current.length === 200 && <p>前一窗口首次正确 {percent(previousTotals.first, previous.length)}{median !== undefined && beforeMedian !== undefined && ` · 中位用时变化 ${median > beforeMedian ? '+' : ''}${((median - beforeMedian) / 1000).toFixed(2)} 秒`}</p>}
    {stableSpeeds.map(group => <p key={conditionKey(group.preferences)}>已稳定 · {conditionLabel(group.preferences)}</p>)}
    {!stableSpeeds.length && <p>定速稳定水平待积累，每组相同练习条件需要至少 200 音。</p>}
    {!!currentTotals.onsetCount && <p>定速平均绝对起音偏差 {Math.round(currentTotals.onsetTotal / currentTotals.onsetCount)} ms</p>}
  </div>
}
function HistoryChart({ points, metric, onSelect }: { points: ReturnType<typeof historyCurve>; metric: string; onSelect: (index: number) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const element = canvas.current!
    const draw = () => {
      const width = element.clientWidth
      if (!width) return
      const height = 190
      const scale = window.devicePixelRatio || 1
      element.width = width * scale
      element.height = height * scale
      const ctx = element.getContext('2d')
      if (!ctx) return
      ctx.scale(scale, scale)
      const values = points.map(point => {
        const t = Object.entries(point.contexts).filter(([key]) => {
          if (metric === 'response') return key.split('/')[1] === 'free'
          if (metric === 'onset' || metric === 'missed') return key.split('/')[1] === 'timed'
          return true
        }).reduce((sum, [, totals]) => addTotals(sum, totals), emptyTotals())
        if (!t.notes) return undefined
        if (metric === 'response') { const median = histogramMedian(t); return median === Number.MAX_VALUE ? 30_000 : median }
        if (metric === 'onset') return t.onsetCount ? t.onsetTotal / t.onsetCount : undefined
        return (metric === 'missed' ? t.missed : t.first) / t.notes * 100
      })
      const maximum = metric === 'accuracy' || metric === 'missed' ? 100 : Math.max(100, ...values.filter((value): value is number => value !== undefined && Number.isFinite(value)))
      const left = 48, right = width - 14, top = 14, bottom = height - 32
      ctx.font = '12px system-ui'
      ctx.fillStyle = '#4e6660'
      ctx.strokeStyle = '#d7e1d9'
      for (const fraction of [0, .5, 1]) {
        const y = bottom - fraction * (bottom - top)
        ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke()
        ctx.fillText(`${Math.round(maximum * fraction)}${metric === 'response' || metric === 'onset' ? 'ms' : '%'}`, 0, y + 4)
      }
      const min = points[0]!.from, max = points.at(-1)!.to
      ctx.fillText(String(min), left, height - 10)
      ctx.textAlign = 'right'; ctx.fillText(`${max} 音`, right, height - 10); ctx.textAlign = 'left'
      ctx.strokeStyle = '#176e6e'; ctx.lineWidth = 2; ctx.beginPath()
      let drawing = false
      values.forEach((value, i) => {
        if (value === undefined || !Number.isFinite(value)) { drawing = false; return }
        const x = left + (points[i]!.to - min) / Math.max(1, max - min) * (right - left)
        const y = bottom - value / maximum * (bottom - top)
        if (drawing) ctx.lineTo(x, y)
        else ctx.moveTo(x, y)
        drawing = true
      })
      ctx.stroke()
      values.forEach((value, i) => {
        if (value === undefined || !Number.isFinite(value)) return
        const x = left + (points[i]!.to - min) / Math.max(1, max - min) * (right - left)
        const y = bottom - value / maximum * (bottom - top)
        ctx.fillStyle = '#176e6e'; ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill()
      })
    }
    draw()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(draw) : undefined
    observer?.observe(element)
    window.addEventListener('resize', draw)
    return () => { observer?.disconnect(); window.removeEventListener('resize', draw) }
  }, [points, metric])
  return <canvas ref={canvas} className="practice-history-chart" role="img" aria-label="按累计练习音数显示的成长曲线，使用下方滑轨查看数值" onClick={event => {
    const bounds = event.currentTarget.getBoundingClientRect()
    const fraction = Math.max(0, Math.min(1, (event.clientX - bounds.left - 48) / (bounds.width - 62)))
    const target = points[0]!.from + fraction * (points.at(-1)!.to - points[0]!.from)
    onSelect(points.reduce((best, point, index) => Math.abs(point.to - target) < Math.abs(points[best]!.to - target) ? index : best, 0))
  }} />
}
