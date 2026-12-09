import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { clearScoreDraft, loadScoreDraft, saveScoreDraft } from '../lib/score-drafts'

export function useScoreDraft(initialSource: string, enabled: boolean, scoreId?: string) {
  const [draft] = useState(() => enabled ? loadScoreDraft(scoreId) : null)
  const [source, setSource] = useState(draft?.source ?? initialSource)
  const [draftError, setDraftError] = useState('')
  const errorRef = useRef('')
  const reportError = (message: string) => {
    if (message === errorRef.current) return
    errorRef.current = message
    setDraftError(message)
  }
  const savedSource = useRef(source)
  const latest = useRef(source)
  const persistenceEnabled = useRef(true)
  useLayoutEffect(() => { latest.current = source }, [source])

  useEffect(() => {
    if (!enabled) return
    const flush = () => {
      if (!persistenceEnabled.current || latest.current === savedSource.current) return
      try { saveScoreDraft(latest.current, scoreId); savedSource.current = latest.current } catch { /* Autosave reports failures while mounted. */ }
    }
    window.addEventListener('pagehide', flush)
    return () => { window.removeEventListener('pagehide', flush); flush() }
  }, [enabled, initialSource, scoreId])

  useEffect(() => {
    if (!enabled) return
    if (source === savedSource.current) { reportError(''); return }
    const timer = window.setTimeout(() => {
      if (!persistenceEnabled.current || source !== latest.current) return
      try {
        saveScoreDraft(source, scoreId)
        savedSource.current = source
        reportError('')
      } catch (error) { reportError(error instanceof Error ? error.message : '草稿保存失败。') }
    }, 400)
    return () => window.clearTimeout(timer)
  }, [enabled, initialSource, scoreId, source])

  return {
    source, setSource, draftError,
    pauseDraft: () => { persistenceEnabled.current = false },
    resumeDraft: () => {
      persistenceEnabled.current = true
      try {
        if (latest.current !== savedSource.current) saveScoreDraft(latest.current, scoreId)
        savedSource.current = latest.current
        reportError('')
      } catch (error) { reportError(error instanceof Error ? error.message : '草稿保存失败。') }
    },
    discardDraft: () => { clearScoreDraft(scoreId) },
  }
}
