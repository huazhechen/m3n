type ParsedPitch = {
  degree: number
  accidental: string
  octave: string
}

export function parsePitch(raw: string): { pitch: ParsedPitch | null; error: string | null } {
  const match = /^([1-7])([#b=]*)([ed]*)$/.exec(raw)
  if (!match) return { pitch: null, error: `音高格式非法：${raw}` }
  const accidental = match[2] ?? ''
  const octave = match[3] ?? ''
  if ((accidental.includes('#') && accidental.includes('b')) || (accidental.includes('=') && accidental !== '=')) {
    return { pitch: null, error: `临时变音组合非法：${raw}` }
  }
  if (accidental.length > 2) return { pitch: null, error: `临时变音最多只能使用两个同类记号：${raw}` }
  if (octave.includes('e') && octave.includes('d')) {
    return { pitch: null, error: `八度方向混用：${raw}` }
  }
  return {
    pitch: { degree: Number(match[1]), accidental, octave },
    error: null,
  }
}

export function splitPitchSequence(source: string, allowTerminalTie = false): { pitches: ParsedPitch[]; hasRest: boolean; firstPitch?: ParsedPitch; hasTerminalTie: boolean; terminalTieOnRest: boolean; error: string | null } {
  const normalized = source.replace(/\s+/g, '')
  const hasTerminalTie = allowTerminalTie && normalized.endsWith('~')
  const pitchSource = hasTerminalTie ? normalized.slice(0, -1) : normalized
  const pitches: ParsedPitch[] = []
  let hasRest = false
  let index = 0
  while (index < pitchSource.length) {
    if (pitchSource[index] === '0') {
      hasRest = true
      index += 1
      continue
    }
    const token = /^[1-7][#b=]*[ed]*/.exec(pitchSource.slice(index))?.[0]
    if (!token) return { pitches, hasRest, hasTerminalTie, terminalTieOnRest: false, error: `元素序列含非法内容：${source}` }
    const parsed = parsePitch(token)
    if (!parsed.pitch) return { pitches, hasRest, hasTerminalTie, terminalTieOnRest: false, error: parsed.error }
    pitches.push(parsed.pitch)
    index += token.length
    if (allowTerminalTie && pitchSource[index] === '~') index += 1
  }
  return {
    pitches,
    hasRest,
    firstPitch: pitchSource.startsWith('0') ? undefined : pitches[0],
    hasTerminalTie,
    terminalTieOnRest: /0~/.test(normalized),
    error: null,
  }
}

