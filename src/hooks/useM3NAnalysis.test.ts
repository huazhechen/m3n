// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { analyzeM3N } from '@m3n/notation'
import { useM3NAnalysis } from './useM3NAnalysis'
import type { AnalysisRequest, AnalysisResponse } from '../lib/analysis-worker-protocol'

const state = vi.hoisted(() => ({
  unsupported: false,
  workers: [] as Array<{
    onmessage: ((event: { data: AnalysisResponse }) => void) | null
    requests: AnalysisRequest[]
  }>,
}))
vi.mock('../lib/analysis.worker?worker&inline', () => ({
  default: class {
    onmessage = null
    onerror = null
    requests: AnalysisRequest[] = []
    constructor() {
      if (state.unsupported) throw Error('Worker unavailable')
      state.workers.push(this)
    }
    postMessage(request: AnalysisRequest) { this.requests.push(request) }
    terminate() {}
  },
}))
vi.mock('@m3n/notation', async original => {
  const module = await original<typeof import('@m3n/notation')>()
  return { ...module, analyzeM3N: vi.fn(module.analyzeM3N) }
})

let result: ReturnType<typeof useM3NAnalysis>
const host = document.createElement('div')
const root = createRoot(host)

function Harness({ source }: { source: string }) {
  result = useM3NAnalysis(source)
  return null
}

beforeEach(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true))
afterEach(async () => {
  await act(async () => root.render(null))
  state.workers.length = 0
  state.unsupported = false
  vi.mocked(analyzeM3N).mockClear()
  vi.unstubAllGlobals()
})

it('starts initial analysis in the worker and ignores an initial snapshot superseded by typing', async () => {
  const first = 'N: 1 2 3 4 |||', latest = 'N: 4 3 2 1 |||'
  await act(async () => root.render(createElement(Harness, { source: first })))
  expect(result.analysis).toBeUndefined()
  expect(analyzeM3N).not.toHaveBeenCalled()
  await vi.waitFor(() => expect(state.workers[0]?.requests).toHaveLength(1))
  await act(async () => root.render(createElement(Harness, { source: latest })))
  // Reply after the new edit's callback has queued it behind the initial analysis.
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)) })
  const worker = state.workers[0]!
  await act(async () => worker.onmessage!({ data: { revision: 1, snapshot: analyzeM3N(first) } }))
  expect(result.analysis).toBeUndefined()
  expect(worker.requests[1]?.source).toBe(latest)
  await act(async () => worker.onmessage!({ data: { revision: 2, snapshot: analyzeM3N(latest) } }))
  expect(result.analysis?.source).toBe(latest)
  expect(result.isAnalyzing).toBe(false)
})

it('uses deferred synchronous analysis when workers are unavailable', async () => {
  state.unsupported = true
  const source = 'N: 1 2 3 4 |||'
  await act(async () => root.render(createElement(Harness, { source })))
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)) })
  expect(result.analysis?.source).toBe(source)
  expect(analyzeM3N).toHaveBeenCalledOnce()
  expect(result.error).toBe('')
})
