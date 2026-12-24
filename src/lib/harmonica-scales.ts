export type HarmonicaAction = { hole: number; breath: 'blow' | 'draw'; pressed: boolean; midi: number }
export type ScaleNote = { name: string; midi: number; actions: HarmonicaAction[] }
export type ScaleTransition = { from: HarmonicaAction; to: HarmonicaAction; base: number; isolation: number; score: number }

export const HARMONICA_KEYS = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'] as const
const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B']
const NATURALS = [0, 2, 4, 5, 7, 9, 11]
const MAJOR = [0, 2, 4, 5, 7, 9, 11]

export type HarmonicaTuning = 'standard' | 'c6' | 'diminished' | 'full-blow-draw' | 's2-solo' | 's2-bebop' | 'periodic'
export const HARMONICA_TUNING_NAMES: Record<HarmonicaTuning, string> = {
  standard: '标准', c6: 'C6', diminished: '减音阶', 'full-blow-draw': '全吹吸', 's2-solo': 'S2', 's2-bebop': 'S2-Bebop', periodic: 'ATON',
}
export type HarmonicaFourHoleBlock = { blow: readonly number[]; draw: readonly number[] }
export const C6_BLOCK: HarmonicaFourHoleBlock = { blow: [0, 4, 7, 9], draw: [2, 5, 9, 11] }
export const S2_SOLO_BLOCK: HarmonicaFourHoleBlock = { blow: [0, 5, 7, 12], draw: [2, 4, 9, 11] }
export const S2_BEBOP_BLOCK: HarmonicaFourHoleBlock = { blow: [0, 5, 7, 10], draw: [2, 4, 9, 11] }
type TuningInput = HarmonicaTuning | boolean
function tuningMode(tuning: TuningInput = 'standard'): HarmonicaTuning { return tuning === true ? 'c6' : tuning === false ? 'standard' : tuning }

export const STANDARD_BLOCK: HarmonicaFourHoleBlock = { blow: [0, 4, 7, 12], draw: [2, 5, 9, 11] }

// The final hole extends the range to D7, with a minor-third slide on the draw reed.
export function harmonicaFourHoleLayout(blocks: readonly HarmonicaFourHoleBlock[]): HarmonicaAction[] {
  return blocks.flatMap((block, octave) => block.blow.flatMap((_, index) => {
    const hole = octave * 4 + index + 1
    return (['blow', 'draw'] as const).flatMap(breath => [false, true].map(pressed => {
      const open = hole === 12 ? (breath === 'blow' ? 96 : 95) : 60 + octave * 12 + block[breath][index]!
      const slide = hole === 12 && breath === 'draw' ? 3 : 1
      const midi = open + (pressed ? slide : 0)
      return { hole, breath, pressed, midi }
    }))
  }))
}

// Open blow/draw in each hole, in semitones from C4. Every slide raises by one.
export const PERIODIC_OFFSETS = [0, 2, 6, 4, 8, 6, 10, 12] as const

export function periodicHarmonicaLayout(offsets: readonly number[]): HarmonicaAction[] {
  if (offsets.length !== 8) throw new RangeError('A four-hole cycle requires eight open pitches')
  return Array.from({ length: 48 }, (_, i) => ({
    hole: 1 + Math.floor(i / 4),
    breath: i % 4 < 2 ? 'blow' : 'draw',
    pressed: i % 2 === 1,
    midi: 60 + offsets[Math.floor(i / 2) % 8]! + i % 2 + 12 * Math.floor(i / 16),
  }))
}

/** Physical note positions for each twelve-hole chromatic layout. */
export function harmonicaLayout(tuning: TuningInput = 'standard'): HarmonicaAction[] {
  const mode = tuningMode(tuning)
  if (mode === 'periodic') return periodicHarmonicaLayout(PERIODIC_OFFSETS)
  if (mode === 'standard') return harmonicaFourHoleLayout([STANDARD_BLOCK, STANDARD_BLOCK, STANDARD_BLOCK])
  if (mode === 'c6') return harmonicaFourHoleLayout([C6_BLOCK, C6_BLOCK, C6_BLOCK])
  if (mode === 's2-solo') return harmonicaFourHoleLayout([S2_SOLO_BLOCK, S2_SOLO_BLOCK, S2_SOLO_BLOCK])
  if (mode === 's2-bebop') return harmonicaFourHoleLayout([S2_BEBOP_BLOCK, S2_BEBOP_BLOCK, S2_BEBOP_BLOCK])
  return Array.from({ length: 12 }, (_, index) => {
    if (mode === 'full-blow-draw') {
      const offsets = {
        'blow-pressed': [5, 8, 11, 1, 3],
        'blow-open': [4, 7, 9, 0, 2],
        'draw-open': [6, 9, 11, 2, 4],
        'draw-pressed': [7, 10, 0, 3, 5],
      }
      return (['blow', 'draw'] as const).flatMap(breath => [false, true].map(pressed => ({
        hole: index + 1, breath, pressed,
        midi: 60 + Math.floor(index / 5) * 12 + (() => {
          const row = offsets[`${breath}-${pressed ? 'pressed' : 'open'}` as keyof typeof offsets]
          return row.slice(0, index % 5 + 1).reduce((pitch, pitchClass, position) => {
            let value = pitchClass
            if (position) while (value <= pitch) value += 12
            return value
          }, -1)
        })(),
      })))
    }
    const block = 60 + Math.floor(index / 4) * 12
    return (['blow', 'draw'] as const).flatMap(breath => [false, true].map(pressed => ({
      hole: index + 1, breath, pressed,
      midi: block + (breath === 'blow' ? [0, 3, 6, 9] : [2, 5, 8, 11])[index % 4]! + Number(pressed),
    })))
  }).flat()
}

export function actionLabel(action: HarmonicaAction): string {
  return `${action.hole}孔${action.breath === 'blow' ? '吹' : '吸'}·${action.pressed ? '按键' : '松键'}`
}

/** Scientific pitch notation: C4 is middle C, each C starts a new octave. */
export function pitchLabel(midi: number): string {
  return `${HARMONICA_KEYS[midi % 12]}${Math.floor(midi / 12) - 1}`
}

export function scalePitchLabel(midi: number, key: number): string {
  const degree = MAJOR.indexOf((midi % 12 - key + 12) % 12)
  if (degree < 0) return pitchLabel(midi)
  const letter = (LETTERS.indexOf(HARMONICA_KEYS[key]![0]!) + degree) % 7
  let accidental = (midi % 12 - NATURALS[letter]! + 12) % 12
  if (accidental > 6) accidental -= 12
  const name = LETTERS[letter]! + (accidental > 0 ? '♯'.repeat(accidental) : '♭'.repeat(-accidental))
  const octave = Math.floor((midi - NATURALS[letter]! - accidental) / 12) - 1
  return `${name}${octave}`
}

export function isScaleTone(midi: number, key: number): boolean {
  return MAJOR.includes((midi % 12 - key + 12) % 12)
}

function areNearby(from: HarmonicaAction, to: HarmonicaAction): boolean {
  return Math.abs(from.hole - to.hole) <= 1
}

/** Crossing a hole costs more than moving to a neighbor while changing breath and slide. */
export function continuityScore(from: HarmonicaAction, to: HarmonicaAction): number {
  const distance = Math.abs(from.hole - to.hole)
  const skipped = Math.max(0, distance - 1)
  return 2 * distance ** 2 + 2 * skipped + 6 * Number(from.breath !== to.breath) + Number(from.pressed !== to.pressed)
}

const MAX_COLOR_SCORE = 15

export function continuityColor(score: number): string {
  return `hsl(${120 * (1 - Math.min(MAX_COLOR_SCORE, Math.max(0, score)) / MAX_COLOR_SCORE)} 65% 38%)`
}

export function movableDegree(midi: number, key: number): { degree: string; octave: number } {
  const distance = midi - (60 + key)
  const semitone = ((distance % 12) + 12) % 12
  return { degree: ['1', '♯1', '2', '♭3', '3', '4', '♯4', '5', '♭6', '6', '♭7', '7'][semitone]!, octave: Math.floor(distance / 12) }
}

export function degreeLabel(midi: number, key: number): string {
  const { degree, octave } = movableDegree(midi, key)
  return `${degree}${octave === 0 ? '' : `（${octave > 0 ? '高' : '低'}${Math.abs(octave)}个八度）`}`
}

/** Additional cost after the first breath change in a run. */
export function alternationPenalty(run: number): number {
  return Math.min(3, Math.max(0, run - 1)) * 3
}

/** Choose one playable action per note, retaining breath-run history in the DP.
 * Capping the history at four is exact because the surcharge saturates there.
 */
export function optimizeHarmonicaPhrase(pitches: number[], tuning: TuningInput = 'standard'): { actions: HarmonicaAction[]; total: number } {
  const layout = harmonicaLayout(tuning)
  return optimizeHarmonicaActions(pitches.map(midi => {
    const choices = layout.filter(action => action.midi === midi)
    if (!choices.length) throw new RangeError(`Pitch outside harmonica range: ${midi}`)
    return choices
  }))
}

export function optimizeHarmonicaActions(choicesByNote: readonly (readonly HarmonicaAction[])[]): { actions: HarmonicaAction[]; total: number } {
  type State = { actions: HarmonicaAction[]; total: number; run: number; presses: number }
  let states: State[] = [{ actions: [], total: 0, run: 0, presses: 0 }]
  for (const choices of choicesByNote) {
    if (!choices.length) throw new RangeError('No playable action for a note')
    const next = new Map<string, State>()
    for (const state of states) for (const action of choices) {
      const previous = state.actions.at(-1)
      const run = previous && previous.breath !== action.breath ? Math.min(4, state.run + 1) : 0
      const total = state.total + (previous ? continuityScore(previous, action) + alternationPenalty(run) : 0)
      const candidate = { actions: [...state.actions, action], total, run, presses: state.presses + Number(action.pressed) }
      const id = `${action.hole}-${action.breath}-${action.pressed}-${run}`
      const best = next.get(id)
      if (!best || total < best.total || (total === best.total && candidate.presses < best.presses)) next.set(id, candidate)
    }
    states = [...next.values()]
  }
  const best = states.sort((a, b) => a.total - b.total || a.presses - b.presses)[0]!
  return { actions: best.actions, total: best.total }
}

/** Diagram connections remain local and may use disconnected substitutes.
 * Difficulty combines the worst phrase, mean phrase burden and full-scale burden.
 */
export function harmonicaScale(key: number, tuning: TuningInput = 'standard'): {
  notes: ScaleNote[]; transitions: ScaleTransition[]; descending: ScaleTransition[]; total: number
  diagramTransitions: ScaleTransition[]; diagramDescending: ScaleTransition[]
  difficulty: {
    ascending: ReturnType<typeof optimizeHarmonicaPhrase>; descending: ReturnType<typeof optimizeHarmonicaPhrase>
    windows: { ascending: ReturnType<typeof optimizeHarmonicaPhrase>; descending: ReturnType<typeof optimizeHarmonicaPhrase> }[]
    bottleneck: number; windowAverage: number
  }
} {
  const mode = tuningMode(tuning)
  const layout = harmonicaLayout(mode)
  const pitches = [...new Set(layout.filter(action => isScaleTone(action.midi, key)).map(action => action.midi))].sort((a, b) => a - b)
  const notes = pitches.map(midi => ({ name: scalePitchLabel(midi, key), midi, actions: layout.filter(action => action.midi === midi) }))
  const forcesNearbySwitch = (action: HarmonicaAction, neighbors: HarmonicaAction[] = []) => {
    const nearby = neighbors.filter(neighbor => areNearby(action, neighbor))
    return nearby.length > 0 && nearby.every(neighbor => neighbor.breath !== action.breath)
  }
  const choicesFor = (fromIndex: number, toIndex: number, direction: number): ScaleTransition[] => {
    const before = notes[fromIndex - direction]?.actions
    const after = notes[toIndex + direction]?.actions
    const choices = notes[fromIndex]!.actions.flatMap(from => notes[toIndex]!.actions.map(to => {
      const base = continuityScore(from, to)
      const isolation = from.breath !== to.breath && areNearby(from, to)
        ? alternationPenalty(1 + Number(forcesNearbySwitch(from, before)) + Number(forcesNearbySwitch(to, after)))
        : 0
      return { from, to, base, isolation, score: base + isolation }
    }))
    return choices.sort((a, b) => a.score - b.score
      || Number(a.from.pressed) + Number(a.to.pressed) - Number(b.from.pressed) - Number(b.to.pressed)
      || a.from.hole - b.from.hole || a.to.hole - b.to.hole)
  }
  const ascendingChoices = notes.slice(1).map((_, index) => choicesFor(index, index + 1, 1))
  const descendingChoices = notes.slice(1).map((_, index) => choicesFor(notes.length - 1 - index, notes.length - 2 - index, -1))
  const transitions = ascendingChoices.map(choices => choices[0]!)
  const descending = descendingChoices.map(choices => choices[0]!)
  // Add one same-breath alternative per half when the holes touch or coincide.
  const branches = (choices: ScaleTransition[]) => {
    const selected = new Set([choices[0]!])
    for (const breath of ['blow', 'draw'] as const) {
      const sameHalf = choices.find(edge => edge.from.breath === breath && edge.to.breath === breath && areNearby(edge.from, edge.to))
      if (sameHalf) selected.add(sameHalf)
    }
    return choices.filter(edge => selected.has(edge))
  }
  const diagramTransitions = ascendingChoices.flatMap(branches)
  const diagramDescending = descendingChoices.flatMap(branches)
  let comparisonPitches: number[]
  let windows: { ascending: ReturnType<typeof optimizeHarmonicaPhrase>; descending: ReturnType<typeof optimizeHarmonicaPhrase> }[]
  if (mode === 'full-blow-draw') {
    // Score from the lowest playable tonic through the highest playable tonic.
    const tonicRoots = layout.map(action => action.midi).filter(pitch => pitch % 12 === key).sort((a, b) => a - b)
    const highestTonic = tonicRoots.at(-1)!
    const root = tonicRoots.find(pitch => pitch < highestTonic && MAJOR.every((_, degree) => {
      const note = pitch + MAJOR[degree]!
      return layout.some(action => action.midi === note)
    }))!
    comparisonPitches = []
    for (let degree = 0; ; degree++) {
      const pitch = root + MAJOR[degree % 7]! + Math.floor(degree / 7) * 12
      if (pitch > highestTonic) break
      if (!layout.some(action => action.midi === pitch)) break
      comparisonPitches.push(pitch)
    }
    windows = Array.from({ length: Math.max(1, comparisonPitches.length - 4) }, (_, start) => {
      const phrase = comparisonPitches.slice(start, start + 5)
      return { ascending: optimizeHarmonicaPhrase(phrase, mode), descending: optimizeHarmonicaPhrase([...phrase].reverse(), mode) }
    })
  } else {
    comparisonPitches = Array.from({ length: 15 }, (_, index) => 60 + key + Math.floor(index / 7) * 12 + MAJOR[index % 7]!)
    // Start at every scale degree, including phrases crossing the tonic.
    windows = MAJOR.map((_, start) => {
      const phrase = Array.from({ length: 5 }, (_, index) => {
        const degree = start + index
        return 60 + key + Math.floor(degree / 7) * 12 + MAJOR[degree % 7]!
      })
      return { ascending: optimizeHarmonicaPhrase(phrase, mode), descending: optimizeHarmonicaPhrase([...phrase].reverse(), mode) }
    })
  }
  const difficulty = {
    ascending: optimizeHarmonicaPhrase(comparisonPitches, mode),
    descending: optimizeHarmonicaPhrase([...comparisonPitches].reverse(), mode),
    windows,
    bottleneck: Math.max(...windows.flatMap(window => [window.ascending.total, window.descending.total])),
    windowAverage: windows.reduce((sum, window) => sum + window.ascending.total + window.descending.total, 0) / (windows.length * 2),
  }
  const average = (difficulty.ascending.total + difficulty.descending.total) / 2
  const fullTransitions = comparisonPitches.length - 1
  const total = Math.round((.4 * difficulty.bottleneck / 4 + .4 * difficulty.windowAverage / 4 + .2 * average / fullTransitions) * 14)
  return { notes, transitions, descending, diagramTransitions, diagramDescending, difficulty, total }
}
