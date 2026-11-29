import WidthWorker from './staff-width-worker.mjs?worker'
import { loadScoreFontDesigns } from '@m3n/numbered-notation/fonts'
import { selectBestWidth, exactScoreWidthPolicy, WidthSearchPruned } from '../scorebook-width.mjs'

class WorkerFailure extends Error {}
class Endpoint {
  calls = new Map()
  fonts = new Map()
  next = 0
  stopped = false
  constructor() {
    try { this.worker = new WidthWorker() }
    catch (error) { throw new WorkerFailure(String(error)) }
    this.worker.onmessage = ({ data }) => {
      const call = this.calls.get(data.id)
      if (!call) return
      this.calls.delete(data.id)
      if (data.pruned) call.reject(new WidthSearchPruned())
      else if (data.error) call.reject(new Error(data.error))
      else call.resolve(data.value)
    }
    this.worker.onerror = event => this.dispose(new WorkerFailure(event.message || 'Width worker failed'))
    this.worker.onmessageerror = () => this.dispose(new WorkerFailure('Invalid width worker response'))
  }
  call(method, ...args) {
    return new Promise((resolve, reject) => {
      if (this.stopped) { reject(new WorkerFailure('Width worker stopped')); return }
      const id = this.next++
      this.calls.set(id, { resolve, reject })
      try { this.worker.postMessage({ id, method, args }) }
      catch (error) { this.calls.delete(id); reject(new WorkerFailure(String(error))) }
    })
  }
  dispose(error = new WorkerFailure('Width worker stopped')) {
    this.stopped = true
    this.worker.terminate()
    for (const call of this.calls.values()) call.reject(error)
    this.calls.clear()
  }
}

let pool, queue = Promise.resolve(), idleTimer
const supported = () => typeof Worker !== 'undefined' && (globalThis.navigator?.hardwareConcurrency ?? 1) > 1
function dispose() {
  clearTimeout(idleTimer)
  pool?.forEach(worker => worker.dispose())
  pool = undefined
}
async function exclusive(work) {
  const previous = queue
  let release
  queue = new Promise(resolve => { release = resolve })
  await previous
  clearTimeout(idleTimer)
  try { return await work() }
  finally {
    idleTimer = setTimeout(dispose, 30000)
    release()
  }
}
async function initialize(resources) {
  if (!pool) {
    pool = []
    try {
      for (let i = 0; i < Math.min(4, globalThis.navigator.hardwareConcurrency); i++) pool.push(new Endpoint())
    } catch (error) { dispose(); throw error }
  }
  await Promise.all(pool.map(async worker => {
    const missing = resources.filter(font => worker.fonts.get(font.file) !== font.data)
    if (missing.length) await worker.call('fonts', missing)
    for (const font of missing) worker.fonts.set(font.file, font.data)
  }))
}

/** Font loading is outside numeric search, just as in the serial reader. */
export async function warmStaffWidthWorkers(resources) {
  if (!supported()) return
  await exclusive(async () => {
    try { await initialize(resources) }
    catch { dispose() } // CSP, unsupported workers, etc. keep the exact serial path.
  })
}

export async function prepareStaffWidthWorkers(score, settings = {}) {
  if (!supported() || settings.systemCjk) return
  await warmStaffWidthWorkers(await loadScoreFontDesigns(score, settings))
}

/** A single bounded pool owns one score at a time, across reader and export.
 * Only numeric settings cross the boundary. Completed rows never leave workers;
 * final SVG rendering rebuilds the winning exact geometry on the main thread. */
export async function searchStaffWidthWithWorkers(score, settings = {}, { signal, prune = true, onCandidate } = {}) {
  if (!supported() || settings.systemCjk) return
  return exclusive(async () => {
    signal?.throwIfAborted()
    // Explicitly select cloneable engraving settings; caller state includes DOM
    // callbacks, AbortSignals and measurement caches which must remain local.
    const numericSettings = {}
    for (const key of ['fontScope', 'transpose', 'includeBass', 'tempoScale', 'measureNumbers', 'pageMargin', 'coreGap'])
      if (settings[key] !== undefined) numericSettings[key] = settings[key]
    const abort = () => dispose()
    signal?.addEventListener('abort', abort, { once: true })
    let broken
    try {
      const resources = await loadScoreFontDesigns(score, settings)
      signal?.throwIfAborted()
      await initialize(resources)
      await Promise.all(pool.map(worker => worker.call('prepare', score, numericSettings)))
      const available = [...pool]
      const result = await selectBestWidth(async (width, _best, policy) => {
        const worker = available.shift()
        try {
          const candidate = await worker.call('measure', width, policy)
          onCandidate?.(candidate)
          return candidate
        } catch (error) {
          if (error instanceof WorkerFailure) broken = error
          throw error
        } finally { available.push(worker) }
      }, { signal, prune, candidatePolicy: exactScoreWidthPolicy, concurrency: pool.length })
      if (broken) throw broken
      return result
    } catch (error) {
      signal?.throwIfAborted()
      // Infrastructure failures fall back to the same exact serial algorithm.
      // Musical/layout errors remain visible and cannot silently change a score.
      if (!(error instanceof WorkerFailure) && !broken) throw error
      dispose()
    } finally {
      signal?.removeEventListener('abort', abort)
      if (pool) {
        try { await Promise.all(pool.map(worker => worker.call('release'))) }
        catch { dispose() }
      }
    }
  })
}
