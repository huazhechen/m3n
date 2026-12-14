import { useId, useMemo, type RefObject } from 'react'
import type { ScoreDocument } from '@m3n/notation'
import { CircleOfFifths } from './CircleOfFifths'
import { evaluateHarmonicaPiece, pieceRecommendationColor } from '../lib/harmonica-piece-difficulty'
import { nearestKeyTranspose } from '../lib/transpose-key'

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
    {recommendations && <p className="transpose-advice">实验估计综合全曲演奏负担与相对原调的移调距离，并优先向下移调。越绿表示综合成本越低，灰色表示音域超出或无法评估。模型尚未经演奏校准。</p>}
    <CircleOfFifths advice={recommendations ? (_major, target) => {
      const result = difficulties?.[target]
      if (!result) return { color: '#dedede', description: '无法评估' }
      const shift = nearestKeyTranspose(originalKey, target)
      const direction = shift === 0 ? '原调' : `相对原调${shift > 0 ? '升高' : '降低'}${Math.abs(shift)}半音`
      if (result.outOfRange) return { color: '#dedede', description: `${result.outOfRange}个音超出口琴音域，${direction}` }
      return { color: pieceRecommendationColor(result, shift), description: `全曲难度${result.score.toFixed(1)}，${direction}` }
    } : undefined} originalKey={originalKey} selectedKey={selectedKey} disabled={disabled} onSelect={target => {
      onSelect(target)
      dialogRef.current?.close()
    }} />
  </dialog>
}
