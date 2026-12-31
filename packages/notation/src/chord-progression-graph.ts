/** Hand-weighted functional transitions used as a style-neutral pop prior. */
export type HarmonyNode = 'I' | 'ii' | 'iii' | 'IV' | 'V' | 'V7' | 'vi' | 'vii°'
  | 'II' | 'II7' | 'bIII' | 'bVI' | 'i' | 'ii°' | 'III' | 'iv' | 'v' | 'VI' | 'VII' | 'bVII'

type Edge = readonly [from: HarmonyNode, to: HarmonyNode, weight: number]

// Relative preference weights, not probabilities. Their ordering is informed
// by the CC0 McGill Billboard annotations and tempered with tonal function.
// The corpus reflects historical US chart harmony, so it is a prior rather
// than a target distribution for any particular language, era or song.
const majorEdges: Edge[] = [
  ['V', 'iii', .48], ['IV', 'iii', .50], ['iii', 'vi', .74], ['III', 'vi', .88], ['VI', 'ii', .82], ['v', 'I', .50],
  ['I', 'I', .04], ['I', 'ii', .16], ['I', 'iii', .14], ['I', 'IV', .48], ['I', 'iv', .2], ['I', 'V', .34], ['I', 'vi', .44], ['I', 'bVII', .24], ['I', 'bIII', .12], ['I', 'II', .12], ['I', 'II7', .18], ['I', 'bVI', .12],
  ['ii', 'V', .82], ['ii', 'vii°', .38], ['ii', 'IV', .18],
  ['iii', 'IV', .44], ['iii', 'iv', .3], ['iii', 'ii', .18],
  ['IV', 'I', .78], ['IV', 'ii', .22], ['IV', 'V', .72], ['IV', 'vi', .34], ['IV', 'bVII', .18], ['IV', 'bIII', .12],
  ['iv', 'I', .48], ['iv', 'ii', .16], ['iv', 'V', .42], ['iv', 'vi', .22],
  ['V', 'I', .92], ['V', 'vi', .56], ['V', 'IV', .18], ['V7', 'I', 1.12], ['V7', 'vi', .62], ['V7', 'IV', .18],
  ['vi', 'IV', .62], ['vi', 'iv', .4], ['vi', 'ii', .38], ['vi', 'V', .34], ['vi', 'iii', .48], ['vi', 'II', .18],
  ['bVII', 'I', .52], ['bVII', 'IV', .42], ['bVII', 'bVI', .28], ['bVI', 'IV', .32], ['bIII', 'IV', .28], ['bIII', 'V', .24], ['II', 'V', .62], ['II7', 'V', .82],
  ['vii°', 'I', .58], ['vii°', 'iii', .28],
]

const minorEdges: Edge[] = [
  ['i', 'i', .04], ['i', 'iv', .42], ['i', 'v', .20], ['i', 'V', .50], ['i', 'V7', .58], ['i', 'VI', .62], ['i', 'III', .64], ['i', 'VII', .42], ['i', 'bVII', .48],
  ['ii°', 'V', .55], ['ii°', 'V7', .72], ['ii°', 'i', .24],
  ['III', 'VI', .36], ['III', 'VII', .44], ['III', 'iv', .26],
  ['iv', 'i', .42], ['iv', 'V', .72], ['iv', 'V7', .82], ['iv', 'VII', .26],
  ['v', 'i', .46], ['v', 'VI', .28],
  ['V', 'i', .92], ['V', 'VI', .38], ['V7', 'i', 1.12], ['V7', 'VI', .42],
  ['VI', 'III', .52], ['VI', 'iv', .52], ['VI', 'VII', .58], ['VI', 'bVII', .38],
  ['VII', 'i', .66], ['VII', 'III', .54], ['VII', 'VI', .46], ['bVII', 'i', .52], ['bVII', 'III', .52],
]

function edgeMap(edges: Edge[]) {
  return new Map(edges.map(([from, to, weight]) => [`${from}>${to}`, weight]))
}

const major = edgeMap(majorEdges), minor = edgeMap(minorEdges)

export function harmonyNode(degree: number | undefined, intervals: number[], mode: string): HarmonyNode | undefined {
  if (degree === undefined) return undefined
  const third = intervals[1]
  const seventh = intervals[3]
  if (mode === 'm') {
    if (degree === 1) return 'i'
    if (degree === 2) return third === 3 ? 'ii°' : 'ii'
    if (degree === 3) return third === 4 ? 'III' : 'iii'
    if (degree === 4) return third === 4 ? 'IV' : 'iv'
    if (degree === 5) return third === 4 && seventh === 10 ? 'V7' : third === 4 ? 'V' : 'v'
    if (degree === 6) return 'VI'
    if (degree === 7) return third === 4 ? 'VII' : 'vii°'
    return undefined
  }
  if (degree === 1) return 'I'
  if (degree === 2) return third === 3 ? 'ii' : 'ii°'
  if (degree === 3) return third === 3 ? 'iii' : 'III'
  if (degree === 4) return third === 4 ? 'IV' : 'iv'
  if (degree === 5) return seventh === 10 ? 'V7' : 'V'
  if (degree === 6) return third === 3 ? 'vi' : 'VI'
  if (degree === 7) return third === 3 ? 'vii°' : 'VII'
  return undefined
}

export function harmonyTransitionWeight(from: HarmonyNode | undefined, to: HarmonyNode | undefined, mode: string) {
  if (!from || !to) return 0
  return (mode === 'm' ? minor : major).get(`${from}>${to}`) ?? -.16
}
