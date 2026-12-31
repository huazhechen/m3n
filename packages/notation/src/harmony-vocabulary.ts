// Offsets from the relative major tonic. IDs are stable across transposition.
export const vocabulary = [
  { id: 1, root: 0, intervals: [0, 4, 7], major: 1, minor: 3 },
  { id: 2, root: 2, intervals: [0, 3, 7], major: 2, minor: 4 },
  { id: 3, root: 4, intervals: [0, 3, 7], major: 3, minor: 5 },
  { id: 4, root: 5, intervals: [0, 4, 7], major: 4, minor: 6 },
  { id: 5, root: 7, intervals: [0, 4, 7], major: 5, minor: 7 },
  { id: 6, root: 9, intervals: [0, 3, 7], major: 6, minor: 1 },
  { id: 7, root: 4, intervals: [0, 4, 7], major: 3, minor: 5 },
  { id: 8, root: 4, intervals: [0, 4, 7, 10], major: 3, minor: 5 },
  { id: 9, root: 7, intervals: [0, 4, 7, 10], major: 5, minor: 7 },
  { id: 10, root: 7, intervals: [0, 5, 7], major: 5, minor: 7 },
  { id: 11, root: 0, intervals: [0, 5, 7], major: 1, minor: 3 },
] as const

export function tonalChords(base: number, minor: boolean) {
  return vocabulary.map(c => ({
    id: c.id, root: (base + c.root) % 12, intervals: [...c.intervals] as number[],
    degree: minor ? c.minor : c.major,
  }))
}
