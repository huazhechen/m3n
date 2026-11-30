/** Exact rational beat arithmetic within safe integer bounds. Numeric render and
 * audio APIs remain unchanged; extreme inputs retain their numeric fallback. */
export type BeatFraction = Readonly<{ numerator: number; denominator: number }>
const gcd = (a: number, b: number): number => { while (b) { const next = a % b; a = b; b = next } return Math.abs(a) }
export function beatFraction(numerator: number, denominator = 1): BeatFraction | undefined {
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) || denominator <= 0) return undefined
  const divisor = gcd(numerator, denominator)
  return { numerator: numerator / divisor, denominator: denominator / divisor }
}
export function fractionFromBeats(beats: number): BeatFraction | undefined {
  if (!Number.isFinite(beats)) return undefined
  let denominator = 1, numerator = beats
  while (!Number.isInteger(numerator) && denominator < 2 ** 52) { denominator *= 2; numerator *= 2 }
  return beatFraction(numerator, denominator)
}
export function addBeatFractions(left: BeatFraction, right: BeatFraction): BeatFraction | undefined {
  const divisor = gcd(left.denominator, right.denominator)
  return beatFraction(left.numerator * (right.denominator / divisor) + right.numerator * (left.denominator / divisor),
    left.denominator * (right.denominator / divisor))
}
/** All consumers of a tuplet use the same exact endpoints, including its final boundary. */
export function beatBoundary(origin: number, duration: number, index: number, count: number) {
  const start = fractionFromBeats(origin), span = fractionFromBeats(duration)
  if (start && span && Number.isSafeInteger(index) && Number.isSafeInteger(count) && count > 0) {
    const divisor = gcd(index, count)
    const part = beatFraction(span.numerator * (index / divisor), span.denominator * (count / divisor))
    const result = part && addBeatFractions(start, part)
    if (result) return result.numerator / result.denominator
  }
  return origin + duration * index / count
}
