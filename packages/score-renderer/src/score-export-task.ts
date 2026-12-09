/** Stop waiting immediately while retaining handlers for a late native result. */
export function waitForScoreExport<T>(request: PromiseLike<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return Promise.resolve(request)
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const abort = () => {
      signal.removeEventListener('abort', abort)
      reject(signal.reason)
    }
    const cleanup = () => signal.removeEventListener('abort', abort)
    signal.addEventListener('abort', abort, { once: true })
    Promise.resolve(request).then(
      value => { cleanup(); resolve(value) },
      error => { cleanup(); reject(error) },
    )
  })
}

/** Yield in short batches so navigation can cancel CPU-bound raster work. */
export function scoreExportCheckpoint(signal?: AbortSignal) {
  let deadline = performance.now() + 8
  return () => {
    signal?.throwIfAborted()
    if (!signal || performance.now() < deadline) return
    // A timer also lets pending timer-based route changes run. Prioritized
    // scheduler continuations can otherwise keep those cancellation tasks queued.
    return new Promise<void>(resolve => setTimeout(resolve, 0)).then(() => {
      signal.throwIfAborted()
      deadline = performance.now() + 8
    })
  }
}
