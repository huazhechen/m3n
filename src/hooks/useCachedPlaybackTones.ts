import { useEffect, useState } from 'react'
import { cachedPlaybackTones, subscribeToneLoadProgress, type PlaybackTone } from '@m3n/score-renderer/tones'
import { useOnlineStatus } from './useOnlineStatus'

/** Refresh on disconnection and when opening the selector, without polling. */
export function useCachedPlaybackTones() {
  const online = useOnlineStatus()
  const [cached, setCached] = useState<PlaybackTone[]>(['synth'])
  const refresh = () => { if (!online) void cachedPlaybackTones().then(setCached) }
  useEffect(() => {
    if (online) return
    let current = true
    const update = () => { void cachedPlaybackTones().then(tones => { if (current) setCached(tones) }) }
    update()
    const unsubscribe = subscribeToneLoadProgress(progress => { if (progress.stage === 'ready') update() })
    return () => { current = false; unsubscribe() }
  }, [online])
  return { online, cached, refresh }
}
