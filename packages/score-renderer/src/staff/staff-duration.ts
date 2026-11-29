const durations = [1, 2, 4, 8, 16, 32, 64, 128].flatMap(dur =>
  [0, 1, 2, 3].map(dots => ({ dur, dots, beats: 4 / dur * (2 - 1 / 2 ** dots) })))

export function findStaffDuration(beats: number) {
  return durations.find(d => Math.abs(d.beats - beats) < 1e-7)
}
export function staffDuration(beats: number) {
  const value = findStaffDuration(beats)
  if (!value) throw new Error(`五线谱无法表示时值：${beats}`)
  return value
}
