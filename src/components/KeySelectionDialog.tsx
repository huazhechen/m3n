import { useId, useMemo, type RefObject } from 'react'
import type { ScoreDocument } from '@m3n/notation'
import { CircleOfFifths } from './CircleOfFifths'
import { evaluateHarmonicaPiece, pieceDistance, pieceRecommendationColor } from '../lib/harmonica-piece-difficulty'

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
    {recommendations && <p className="transpose-advice">实验估计按全曲旋律计算标准调音的演奏负担，并参考距当前调的半音数。越绿表示估计负担越低，灰色表示音域超出或无法评估。模型尚未经演奏校准。</p>}
    <CircleOfFifths advice={recommendations ? (_major, target) => {
      const result = difficulties?.[target]
      if (!result) return { color: '#dedede', description: '无法评估' }
      const distance = pieceDistance(target, selectedKey)
      if (result.outOfRange) return { color: '#dedede', description: `${result.outOfRange}个音超出口琴音域，距当前调${distance}半音` }
      return { color: pieceRecommendationColor(result, distance), description: `全曲难度${result.score.toFixed(1)}，距当前调${distance}半音` }
    } : undefined} originalKey={originalKey} selectedKey={selectedKey} disabled={disabled} onSelect={target => {
      onSelect(target)
      dialogRef.current?.close()
    }} />
  </dialog>
}
