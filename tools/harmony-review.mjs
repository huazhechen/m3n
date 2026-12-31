// Compare the two harmonizations symmetrically. Neither is treated as ground truth for taste.
const types = new Map([
  ['maj', '0,4,7'], ['min', '0,3,7'], ['dim', '0,3,6'], ['sus4', '0,5,7'],
  ['7', '0,4,7,10'], ['maj7', '0,4,7,11'], ['min7', '0,3,7,10'],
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

export function referenceChord(root, quality) {
  const degrees = types.get(quality)
  return root >= 0 && degrees ? { root, intervals: degrees.split(',').map(Number) } : undefined
}
