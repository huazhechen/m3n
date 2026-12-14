import { useId, useMemo, type RefObject } from 'react'
import type { ScoreDocument } from '@m3n/notation'
import { CircleOfFifths } from './CircleOfFifths'
import { evaluateHarmonicaPiece, pieceRecommendationColor } from '../lib/harmonica-piece-difficulty'
import { nearestKeyTranspose } from '../lib/transpose-key'

function octaveAdvice(offset: number) {
  return offset === 0 ? '口琴与播放同八度' : `口琴比播放${offset > 0 ? '高' : '低'}${Math.abs(offset)}个八度`
}

export function KeySelectionDialog({ dialogRef, originalKey, selectedKey, disabled = false, onSelect, recommendations = false, scoreDocument }: {
  dialogRef: RefObject<HTMLDialogElement | null>
  originalKey: string
  selectedKey: number
  disabled?: boolean
  recommendations?: boolean
  scoreDocument?: ScoreDocument
  onSelect: (target: number) => void
}) {
  const titleId = useId()
  const difficulties = useMemo(() => recommendations && scoreDocument ? evaluateHarmonicaPiece(scoreDocument) : undefined, [recommendations, scoreDocument])
  const selected = difficulties?.[selectedKey]
  return <dialog ref={dialogRef} className={`transpose-dialog key-selection-dialog${recommendations ? ' has-advice' : ''}`} aria-labelledby={titleId} onClick={event => {
    if (event.target === event.currentTarget) {
      const bounds = event.currentTarget.getBoundingClientRect()
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) event.currentTarget.close()
    }
  }}>
    <div className="transpose-dialog-header">
      <h2 id={titleId}>选择调性</h2>
      <button type="button" className="control-button" aria-label="关闭调性选择" onClick={() => dialogRef.current?.close()}>×</button>
    </div>
    {recommendations && <p className="transpose-advice">按口琴能演奏全曲的最低八度估算，兼顾伴奏移调距离，优先降调。越绿越推荐，灰色表示超出音域或无法评估。{selected && !selected.outOfRange && `当前调建议${octaveAdvice(selected.octaveOffset)}。`}</p>}
    <CircleOfFifths advice={recommendations ? (_major, target) => {
      const result = difficulties?.[target]
      if (!result) return { color: '#dedede', description: '无法评估' }
      const shift = nearestKeyTranspose(originalKey, target)
      const direction = shift === 0 ? '原调' : `相对原调${shift > 0 ? '升高' : '降低'}${Math.abs(shift)}半音`
      if (result.outOfRange) return { color: '#dedede', description: `整曲无法放入口琴音域，${direction}` }
      return { color: pieceRecommendationColor(result, shift), description: `全曲难度${result.score.toFixed(1)}，${direction}，${octaveAdvice(result.octaveOffset)}` }
    } : undefined} originalKey={originalKey} selectedKey={selectedKey} disabled={disabled} onSelect={target => {
      onSelect(target)
      dialogRef.current?.close()
    }} />
  </dialog>
}
