import { useCallback, useEffect, useRef, useState } from 'react'
import type { createNotePlayback } from '@m3n/score-renderer/player'
import type { PlaybackTone } from '@m3n/score-renderer/tones'

type NotePlayer = Awaited<ReturnType<typeof createNotePlayback>>
type PlayArgs = Parameters<NotePlayer['play']>

type Session = {
  context: AudioContext
  player?: NotePlayer
  queued?: PlayArgs
}

function dispose(session?: Session) {
  session?.player?.destroy()
  if (session && session.context.state !== 'closed') void session.context.close().catch(() => {})
}

/** Keep one unlocked instrument across exercises and drop stale clicks during a download. */
export function useNotePlayback(tone: PlaybackTone) {
  const current = useRef<Session>(undefined)
  const [status, setStatus] = useState<'loading' | 'error'>()

  const close = useCallback(() => {
    const session = current.current
    current.current = undefined
    dispose(session)
  }, [])
  useEffect(() => close, [close])

  const prepare = useCallback(() => {
    if (current.current) return current.current
    let session: Session
    try {
      session = { context: new AudioContext() }
    } catch {
      setStatus('error')
      return
    }
    current.current = session
    setStatus('loading')
    void session.context.resume().catch(() => {})
    void import('@m3n/score-renderer/player').then(async ({ createNotePlayback }) => {
      if (current.current !== session) return
      const player = await createNotePlayback(session.context, tone)
      if (current.current !== session) { player.destroy(); return }
      session.player = player
      setStatus(undefined)
      if (session.queued !== undefined) player.play(...session.queued)
      session.queued = undefined
    }).catch(() => {
      if (current.current !== session) return
      close()
      setStatus('error')
    })
    return session
  }, [close, tone])

  const play = useCallback((...args: PlayArgs) => {
    const session = prepare()
    if (!session) return
    if (session.context.state !== 'running') void session.context.resume().catch(() => {})
    if (session.player) session.player.play(...args)
    else session.queued = args
  }, [prepare])

  const stop = useCallback(() => {
    const session = current.current
    if (!session) return
    session.queued = undefined
    session.player?.stop()
  }, [])

  const reset = useCallback(() => {
    close()
    setStatus(undefined)
  }, [close])

  return { status, prepare, play, stop, reset }
}
