// Offline comparison, in the local relative major. No access to decoder scores.
const pc = n => (n + 12) % 12
const member = (chord, note) => chord.intervals.includes(pc(note - chord.root))
const third = chord => chord.intervals[1]
const same = (a, b) => a.root === b.root && a.intervals.join() === b.intervals.join()

function role(chord, minor) {
  const { root } = chord
  if (minor) {
    if (root === 9 && third(chord) === 3 || root === 0 && third(chord) === 4) return 'tonic'
    if (root === 2 && third(chord) === 3 || root === 5 && third(chord) === 4 || root === 11 && chord.intervals[2] === 6) return 'predominant'
    if (root === 4 && [3, 4].includes(third(chord))) return 'dominant'
    return
  }
  if (root === 0 && third(chord) === 4 || root === 9 && third(chord) === 3) return 'tonic'
  if (root === 5 && third(chord) === 4 || root === 2 && third(chord) === 3) return 'predominant'
  if (root === 7 && third(chord) === 4 || root === 11 && chord.intervals[2] === 6) return 'dominant'
}

// Independent directional checks, including circle motion and plagal closure.
// A missing neighbor supplies no evidence for either choice.
function connection(a, b, minor) {
  if (!a || !b) return
  const from = role(a, minor), to = role(b, minor)
  if (pc(b.root - a.root) === 5) return 1
  if (a.root === (minor ? 2 : 5) && b.root === (minor ? 9 : 0)) return .95
  if (from === 'predominant' && to === 'dominant') return .92
  if (from === 'tonic' && to === 'predominant') return .85
  if (from === 'dominant' && to === 'tonic') return b.root === (minor ? 9 : 0) ? .95 : .72
  if (from === 'dominant' && to === 'predominant') return .35
  if (a.root === b.root) return .6
  return .55
}

function evaluate(chord, notes, before, after, minor) {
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
  const incoming = connection(before, chord, minor)
  const outgoing = connection(chord, after, minor)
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
  const minor = original.minor
  const a = evaluate(reference, notes, original.before, original.after, minor)
  const b = evaluate(candidate, notes, proposed.before, proposed.after, minor)
  const bassChange = reference.bass != null && reference.bass !== (candidate.bass ?? candidate.root)
  if (same(reference, candidate) && !bassChange) {
    return { credit: 1 - b.risk, reference: a, candidate: b, preferred: b.risk ? 'review' : 'same' }
  }
  const overlap = reference.intervals.filter(i => member(candidate, pc(reference.root + i))).length
    / Math.min(reference.intervals.length, candidate.intervals.length)
  const sharedRole = role(reference, minor) && role(reference, minor) === role(candidate, minor)
  const sameCore = reference.root === candidate.root && third(reference) === third(candidate)
    && reference.intervals[2] === candidate.intervals[2]
  // Preserve the identity of a cadence and the resolution of an active seventh.
  const closure = original.after == null && original.final && reference.root === (minor ? 9 : 0) && candidate.root !== reference.root
  const seventh = reference.intervals.find(i => i === 10 || i === 11)
  const losesResolution = seventh != null && notes.some(n => pc(n.pc - reference.root) === seventh
    && n.next != null && [1, 2].includes(pc(n.pc - n.next)) && !member(candidate, n.pc))
  const functionFit = sameCore ? 1 : sharedRole && !closure ? .9 : .2
  const similarity = .6 * functionFit + .4 * overlap
  const inOriginal = evaluate(candidate, notes, original.before, original.after, minor)
  const loss = Math.max(0, a.fit - Math.min(b.fit, inOriginal.fit))
  // Preserve half the evidence for melodic fit, one quarter for both
  // connections and one quarter for the original harmonic intention.
  // Keep the poorer context when a neighbor is also replaced.
  const connections = [b.incoming, b.outgoing].filter(x => x != null)
  const progression = connections.length ? connections.reduce((s, x) => s + x, 0) / connections.length : undefined
  const fit = progression == null ? (2 * b.melody + similarity) / 3
    : .5 * b.melody + .25 * progression + .25 * similarity
  const credit = Math.max(0, fit - loss - (bassChange ? .1 : 0))
    * (1 - b.risk) * (losesResolution ? .6 : 1) * (closure ? .6 : 1)
  const preferred = a.risk > 0 && b.risk > 0 ? 'review' : Math.abs(a.fit - b.fit) <= .04 ? 'either' : a.fit > b.fit ? 'reference' : 'candidate'
  return { credit, preferred, reference: a, candidate: b, inOriginal, overlap, functionFit, losesResolution }
}
