import { scoreVerticalComfort, type ScoreVerticalSpacing } from './policy.js'

export const visibleScoreLyric = (text: string) => /[^\s\u200B\u2800]/u.test(text)

/** Integrate the count of visible verses across the bottom lane. Each music
 * anchor owns the interval between neighbouring midpoints within its bar.
 * Empty bars and rests contribute width even when they carry no lyrics. */
export class ScoreLyricCoverage {
  private width = 0
  private start = 0
  private covered = 0
  private left = 0
  private previous?: number
  private layers = 0

  anchor(x: number, layers: number) {
    if (this.previous === x) {
      this.layers = Math.max(this.layers, layers)
      return
    }
    if (this.previous !== undefined) this.advance((this.previous + x) / 2)
    this.previous = x
    this.layers = layers
  }

  private advance(right: number) {
    this.covered += (right - this.left) * this.layers
    this.left = right
  }

  startMeasure(left: number) {
    this.start = this.left = left
    this.previous = undefined
    this.layers = 0
  }

  endMeasure(right: number) {
    this.advance(right)
    this.width += right - this.start
  }

  get effectiveLayers() { return this.width > 0 ? this.covered / this.width : 0 }
}

/** Map one monotone page fitting parameter to a local physical clearance.
 * Both endpoints stay fixed, including explicitly fixed spacing. */
export function scoreLyricRowGap(gap: number, spacing: ScoreVerticalSpacing, layers = 0) {
  if (!layers || gap <= spacing.minimum || gap >= spacing.maximum) return gap
  const comfort = scoreVerticalComfort(spacing)
  if (gap <= comfort) return spacing.minimum + (gap - spacing.minimum) / (1 + layers)
  const target = spacing.minimum + (comfort - spacing.minimum) / (1 + layers)
  return target + (spacing.maximum - target) * (gap - comfort) / (spacing.maximum - comfort)
}
