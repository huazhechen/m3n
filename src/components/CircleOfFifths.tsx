import { CIRCLE_OF_FIFTHS, circleKeyTarget, isMinorKey, keyPitchClass } from '../lib/transpose-key'

import { point, sector } from '../lib/circle-of-fifths-geometry'

export function CircleOfFifths({ originalKey, selectedKey, disabled, onSelect }: {
  originalKey?: string
  selectedKey: number
  disabled: boolean
  onSelect: (target: number) => void
}) {
  const minor = originalKey !== undefined && isMinorKey(originalKey)
  const originalIndex = originalKey === undefined ? -1
    : CIRCLE_OF_FIFTHS.findIndex(([major]) => circleKeyTarget(major, originalKey) === keyPitchClass(originalKey))
  return <svg className="circle-of-fifths" viewBox="0 0 360 360" role="group" aria-label={originalKey === undefined ? '五度圈，大调' : '五度圈，外圈大调，内圈小调'}>
    {CIRCLE_OF_FIFTHS.map(([major, relativeMinor], index) => {
      const target = originalKey === undefined ? keyPitchClass(major) : circleKeyTarget(major, originalKey)
      const paired = target === selectedKey
      return (originalKey === undefined ? [major] : [major, relativeMinor]).map((label, ring) => {
        const selected = paired && (ring === 1) === minor
        const [x, y] = point(ring === 0 ? 147 : 98, index * 30)
        return <g key={label} role="button" tabIndex={disabled ? -1 : 0} aria-label={`${label}${ring === 0 ? '大调' : '小调'}`} aria-pressed={selected} aria-disabled={disabled}
          aria-description={index === originalIndex && (ring === 1) === minor ? '原曲调号' : undefined}
          className={`fifths-key${ring === 1 ? ' fifths-minor' : ''}${paired ? ' is-paired' : ''}`}
          onClick={() => { if (!disabled) onSelect(target) }}
          onKeyDown={event => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              if (!disabled && !event.repeat) onSelect(target)
            }
          }}>
          <path d={sector(ring === 0 ? 122 : 74, ring === 0 ? 172 : 122, index * 30)} />
          <text x={x} y={y} dominantBaseline="central" textAnchor="middle" aria-hidden="true">{label}</text>
        </g>
      })
    })}
    {originalIndex >= 0 && <path className="fifths-original-outline" aria-hidden="true" d={sector(minor ? 74 : 122, minor ? 122 : 172, originalIndex * 30)} />}
  </svg>
}
