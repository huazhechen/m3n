// Compare the two harmonizations symmetrically. Neither is treated as ground truth for taste.
const types = new Map([
  ['maj', '0,4,7'], ['min', '0,3,7'], ['dim', '0,3,6'], ['sus4', '0,5,7'],
  ['7', '0,4,7,10'], ['maj7', '0,4,7,11'], ['min7', '0,3,7,10'], ['minmaj7', '0,3,7,11'],
  ['maj6', '0,4,7,9'], ['min6', '0,3,7,9'], ['min9', '0,3,7,10,2'],
  ['maj9', '0,4,7,11,2'], ['9', '0,4,7,10,2'], ['11', '0,4,7,10,2,5'], ['13', '0,4,7,10,2,5,9'], ['min11', '0,3,7,10,2,5'],
  ['aug', '0,4,8'], ['sus2', '0,2,7'], ['dim7', '0,3,6,9'],
  ['hdim7', '0,3,6,10'], ['sus4(b7)', '0,5,7,10'],
])

function inspect(notes, root, intervals) {
  let outside = 0, clashes = 0
  for (const pc of notes) {
    const interval = (pc - root + 12) % 12
    if (intervals.includes(interval)) continue
    outside++
    if (intervals.some(n => (interval - n + 12) % 12 === 1)
        || (interval === 3 && intervals[1] === 4)) clashes++
  }
  return { outside, clashes }
}

export function review(notes, chord, root, quality, before, after) {
  const chosen = inspect(notes, chord.root, chord.intervals)
  const ref = types.get(quality)
  const same = chord.root === root
  const result = { clashes: chosen.clashes }
  if (same && chord.intervals.join() === ref) return { ...result, category: 'exact' }
  if (!notes.length || !ref) return { ...result, category: same ? 'sameOther' : 'unknown' }
  const reference = inspect(notes, root, ref.split(',').map(Number))
  if (same) {
    const simpler = !chosen.outside && chord.intervals.length === 3 && ref.startsWith(chord.intervals.join() + ',')
    return { ...result, category: simpler ? 'simpler' : 'sameOther' }
  }
  if (chosen.clashes) return { ...result, category: reference.clashes ? 'bothRisk' : 'chosenRisk' }
  if (reference.clashes) return { ...result, category: 'referenceRisk' }
  if (chosen.outside || reference.outside) return { ...result, category: 'nonChord' }

  // For a conservative functional alternative, require the same surrounding
  // roots on both paths, an intact destination and compatible chord qualities.
  const pair = [root, chord.root].sort((a, b) => a - b).join()
  const major = [0, 5].includes(root)
  const substitute = before >= 0 && after >= 0 && chord.intervals.length === 3
    && ref.startsWith(major ? '0,4,7' : '0,3,7')
    && chord.intervals[1] === (major ? 3 : 4) && chord.intervals[2] === 7
    && ((pair === '2,5' && after === 7)
      || (pair === '0,9' && [2, 5].includes(after) && ![4, 7].includes(before)))
  return { ...result, category: substitute ? 'substitute' : 'commonTones' }
}

function interval(text) {
  const match = /^([b#]?)([1-9]|1[0-3])$/.exec(text)
  if (!match) return
  const alter = { b: -1, '#': 1, '': 0 }[match[1]]
  return ([0, 2, 4, 5, 7, 9, 11][(Number(match[2]) - 1) % 7] + alter + 12) % 12
}

export function referenceChord(root, quality) {
  if (!(root >= 0) || !quality) return
  const parts = quality.split('/')
  const match = /^([^()]+)(?:\(([^()]+)\))?$/.exec(parts[0])
  if (!match || parts.length > 2 || !types.has(match[1])) return
  const intervals = types.get(match[1]).split(',').map(Number)
  if (match[2]) for (const extra of match[2].split(',')) {
    const value = interval(extra)
    if (value == null) return
    if (!intervals.includes(value)) intervals.push(value)
  }
  if (parts.length === 1) return { root, intervals }
  const bass = interval(parts[1])
  if (bass != null) return { root, intervals, bass: (root + bass) % 12 }
}
