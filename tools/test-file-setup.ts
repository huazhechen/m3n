import { afterAll, TestRunner, vi } from 'vitest'
import { reuseLayoutModules } from './layout-test-isolation'

// Reuse the worker and DOM environment, but clear
// global and mocked state before the next file is evaluated.
vi.useRealTimers()
vi.unstubAllGlobals()
vi.unstubAllEnvs()
vi.restoreAllMocks()
const reuse = reuseLayoutModules(TestRunner.getCurrentSuite().file?.filepath)
if (!reuse) vi.resetModules()

if (typeof document !== 'undefined') {
  document.head.replaceChildren()
  document.body.replaceChildren()
  document.defaultView?.localStorage?.clear()
  document.defaultView?.sessionStorage?.clear()
}

// Release recorded DOM arguments before reusing this worker for another file.
afterAll(() => {
  vi.clearAllMocks()
  if (!reuse) vi.resetModules()
})
