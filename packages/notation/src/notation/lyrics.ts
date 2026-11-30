export type ParsedLyricItem = { 
  text: string
  sourceStart: number
  sourceEnd: number
  forceTiedTarget: boolean
  kind: 'text' | 'placeholder' | 'extender'
  underlined: boolean
  wordpos?: 'i' | 'm' | 't'
}

// Latin words retain their combining marks and straight/curly apostrophes.
// CJK remains character-aligned; no host segmentation API is required.
const wordPattern = /^(?:[\p{Script=Latin}\p{Nd}]\p{M}*)+(?:[-'’](?:[\p{Script=Latin}\p{Nd}]\p{M}*)+)*-?/u
const characterPattern = /^(?:\P{M}\p{M}*|\p{M}+)/u
export const isLyricWordCharacter = (value: string) => /[\p{Script=Latin}\p{Nd}\p{M}]/u.test(value)

const punctuation = /^\p{P}+$/u

function addPunctuation(items: ParsedLyricItem[], value: string, sourceEnd: number) {
  const previous = items.at(-1)
  if (previous?.kind === 'text') { previous.text += value; previous.sourceEnd = sourceEnd }
}

function addItem(items: ParsedLyricItem[], text: string, sourceStart: number, sourceEnd: number, forceTiedTarget: boolean, underlined = false, wordpos?: ParsedLyricItem['wordpos']) {
  items.push({ text, sourceStart, sourceEnd, forceTiedTarget, kind: 'text', underlined, wordpos })
}

function parseUnit(items: ParsedLyricItem[], raw: string, sourceStart: number, forceTiedTarget: boolean, mode: 'char' | 'word') {
  if (raw === '%') {
    items.push({ text: '%', sourceStart, sourceEnd: sourceStart + raw.length, forceTiedTarget, kind: 'placeholder', underlined: false })
    return
  }
  const repeated = /^\{%([1-9]\d*)\}$/.exec(raw)
  if (repeated) {
    for (let index = 0; index < Number(repeated[1]); index += 1) {
      items.push({ text: '%', sourceStart, sourceEnd: sourceStart + raw.length, forceTiedTarget: forceTiedTarget && index === 0, kind: 'placeholder', underlined: false })
    }
    return
  }
  if (/^_\{[^}]*\}$/.test(raw) || raw === '_') {
    items.push({ text: '', sourceStart, sourceEnd: sourceStart + raw.length, forceTiedTarget, kind: 'extender', underlined: true })
    return
  }
  const grouped = /^\((.+)\)$/s.exec(raw)
  if (grouped) {
    addItem(items, grouped[1]!, sourceStart, sourceStart + raw.length, forceTiedTarget, true)
    return
  }
  if (mode === 'word') {
    let offset = 0
    const syllables = raw.split('-').filter(Boolean)
    let syllableIndex = 0
    for (const syllable of raw.split('-')) {
      const start = sourceStart + offset
      offset += syllable.length + 1
      if (!syllable) continue
      if (punctuation.test(syllable)) addPunctuation(items, syllable, start + syllable.length)
      else {
        const wordpos = syllables.length > 1
          ? syllableIndex === 0 ? 'i' : syllableIndex === syllables.length - 1 ? 't' : 'm'
          : undefined
        addItem(items, syllable, start, start + syllable.length, forceTiedTarget && syllableIndex === 0, false, wordpos)
        syllableIndex += 1
      }
    }
    return
  }
  let offset = 0
  let characterIndex = 0
  for (const character of raw.match(/\P{M}\p{M}*|\p{M}+/gu) ?? []) {
    const start = sourceStart + offset
    offset += character.length
    if (punctuation.test(character)) addPunctuation(items, character, start + character.length)
    else {
      addItem(items, character, start, start + character.length, forceTiedTarget && characterIndex === 0)
      characterIndex += 1
    }
  }
}

export function parseLyricItems(source: string, sourceStart: number): ParsedLyricItem[] {
  const items: ParsedLyricItem[] = []
  let index = 0
  let forceNext = false
  while (index < source.length) {
    const character = characterPattern.exec(source.slice(index))![0]
    if (/\s/.test(character) || character === '|') {
      index += character.length
      continue
    }
    if (source.startsWith('//', index)) {
      const newline = source.indexOf('\n', index)
      index = newline === -1 ? source.length : newline + 1
      continue
    }
    if (character === '+') {
      forceNext = true
      index += 1
      continue
    }
    const rest = source.slice(index)
    const repeated = /^\{%[1-9]\d*\}/.exec(rest)?.[0]
    const extender = /^_\{[^}]*\}/.exec(rest)?.[0]
    const grouped = /^\([^)]*\)/.exec(rest)?.[0]
    const word = wordPattern.exec(rest)?.[0]
    const raw = repeated ?? extender ?? grouped ?? word ?? character
    parseUnit(items, raw, sourceStart + index, forceNext, word ? 'word' : 'char')
    forceNext = false
    index += raw.length
  }
  return items
}
