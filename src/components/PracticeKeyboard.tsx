// Chromatic pitch classes follow a two-row honeycomb. The lower row is
// displaced half a key to the right, keeping all twelve positions stable.
const lower = new Set([1, 3, 5, 7, 9, 11])

export type PracticeKey = {
  position: number
  pitchClass: number
  label: string
  alias?: string
  accidental?: boolean
}

export function PracticeKeyboard({ keys, label, disabled, feedback, onAnswer }: {
  keys: PracticeKey[]
  label: string
  disabled: boolean
  feedback?: { position: number; correct: boolean }
  onAnswer: (position: number) => void
}) {
  return <div className="sight-reading-names" role="group" aria-label={label}>
    {keys.map(key => <button key={key.position} type="button"
      data-accidental={key.accidental || undefined}
      aria-label={key.alias ? key.label + ' / ' + key.alias : undefined}
      style={{ gridColumn: (key.pitchClass + 1) + ' / span 2', gridRow: (lower.has(key.pitchClass) ? 4 : 1) + ' / span 4' }}
      disabled={disabled}
      data-feedback={feedback?.position === key.position ? feedback.correct ? 'correct' : 'incorrect' : undefined}
      onClick={() => onAnswer(key.position)}>
      <span>{key.label}</span>{key.alias && <small>{key.alias}</small>}
    </button>)}
  </div>
}
