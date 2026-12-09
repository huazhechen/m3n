export type PlaybackProgressSource = {
  getSnapshot: () => number
  subscribe: (listener: () => void) => () => void
}

/** Transport ticks notify only the controls that display position. */
export function createPlaybackProgress() {
  let value = 0
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => value,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set(next: number) {
      if (next === value) return
      value = next
      for (const listener of listeners) listener()
    },
  }
}
