// Offline comparison, in the local relative major. No access to decoder scores.
const pc = n => (n + 12) % 12
const member = (chord, note) => chord.intervals.includes(pc(note - chord.root))
const third = chord => chord.intervals[1]
const same = (a, b) => a.root === b.root && a.intervals.join() === b.intervals.join()

function role(chord) {
  const { root } = chord
  if (root === 0 && third(chord) === 4 || root === 9 && third(chord) === 3) return 'tonic'
  if (root === 5 && third(chord) === 4 || root === 2 && third(chord) === 3) return 'predominant'
  if (root === 7 && third(chord) === 4 || root === 11 && chord.intervals[2] === 6) return 'dominant'
}

// Independent directional checks, including circle motion and plagal closure.
// A missing neighbor supplies no evidence for either choice.
function connection(a, b) {
  if (!a || !b) return
  const from = role(a), to = role(b)
  if (pc(b.root - a.root) === 5) return 1
  if (a.root === 5 && b.root === 0) return .95
  if (from === 'predominant' && to === 'dominant') return .92
  if (from === 'tonic' && to === 'predominant') return .85
  if (from === 'dominant' && to === 'tonic') return b.root === 0 ? .95 : .72
  if (from === 'dominant' && to === 'predominant') return .35
  if (a.root === b.root) return .6
  return .55
}

function evaluate(chord, notes, before, after) {
  let sum = 0, total = 0, risk = 0
  for (const n of notes) {
    const interval = pc(n.pc - chord.root)
    const weight = n.duration * (n.accent ? 1.5 : 1)
    // next is only supplied for a known contiguous successor.
    const resolves = n.next != null && member(chord, n.next) &&
      [1, 2, 10, 11].includes(pc(n.pc - n.next)) && n.duration <= 1
    const clash = inspectClash(chord, interval)
    const fit = member(chord, n.pc) ? 1 : resolves ? .85 : clash ? 0
      : [2, 9, 10].includes(interval) ? .65 : .35
    sum += weight * fit
    total += weight
    if (clash && !resolves && n.duration >= .75) risk += weight
  }
  const incoming = connection(before, chord)
  const outgoing = connection(chord, after)
  const melody = total ? sum / total : undefined
  // Redistribute missing context; never give a free full score.
  const components = [[melody, .6], [incoming, .16], [outgoing, .24]].filter(([x]) => x != null)
  const fit = components.reduce((s, [x, w]) => s + x * w, 0) / components.reduce((s, [, w]) => s + w, 0)
  return { melody, incoming, outgoing, fit, risk: total ? risk / total : 0 }
}

function inspectClash(chord, interval) {
  return !chord.intervals.includes(interval) && (chord.intervals.some(i => pc(interval - i) === 1)
    || interval === 3 && third(chord) === 4)
}

// Directional partial credit for replacing reference by candidate. Compare in
// BOTH contexts when neighbors also change. Do not score an unobserved span.
export function substitution(reference, candidate, notes, original = {}, proposed = original) {
  if (!reference || !candidate) return
  if (candidate.none) return { credit: 0, preferred: 'reference' }
  if (!notes.length) return
  const a = evaluate(reference, notes, original.before, original.after)
  const b = evaluate(candidate, notes, proposed.before, proposed.after)
  if (same(reference, candidate)) return { credit: 1, reference: a, candidate: b, preferred: 'same' }
  const overlap = reference.intervals.filter(i => member(candidate, pc(reference.root + i))).length
    / Math.min(reference.intervals.length, candidate.intervals.length)
  const sharedRole = role(reference) && role(reference) === role(candidate)
  const sameCore = reference.root === candidate.root && third(reference) === third(candidate)
    && reference.intervals[2] === candidate.intervals[2]
  // Preserve the identity of a cadence and the resolution of an active seventh.
  const closure = original.after == null && original.final && reference.root === 0 && candidate.root !== 0
  const seventh = reference.intervals[3]
  const losesResolution = seventh != null && notes.some(n => pc(n.pc - reference.root) === seventh
    && n.next != null && [1, 2].includes(pc(n.pc - n.next)) && !member(candidate, n.pc))
  const functionFit = sameCore ? 1 : sharedRole && !closure ? .9 : .2
  const similarity = .6 * functionFit + .4 * overlap
  const inOriginal = evaluate(candidate, notes, original.before, original.after)
  const loss = Math.max(0, a.fit - Math.min(b.fit, inOriginal.fit))
  const credit = similarity * b.fit * (1 - loss) * (1 - b.risk) * (losesResolution ? .6 : 1)
  const preferred = a.risk > 0 && b.risk > 0 ? 'review' : Math.abs(a.fit - b.fit) <= .04 ? 'either' : a.fit > b.fit ? 'reference' : 'candidate'
  return { credit, preferred, reference: a, candidate: b, overlap, functionFit, losesResolution }
}
