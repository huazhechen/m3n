import { M3N_INFO_DIRECTIVES as INFO_FIELDS, M3N_INTERVAL_DIRECTIVES, M3N_DYNAMIC_DIRECTIVES as DYNAMICS, M3N_POSTFIX_DIRECTIVES as POSTFIX_FLAGS, M3N_TEXT_DIRECTIVES, decodeM3NText, isM3NDirectiveParameterValid, m3nDirectiveDefinitions } from './directives.js'
import { m3nIntervalCloseIndex } from './intervals.js'
import { durationInBeats, parseKeyWithOctave } from './m3n-primitives.js'
import { parseM3NGrace, parseM3NTupletPitches } from './m3n-groups.js'
import type { M3NToken as Token } from './m3n-tokens.js'
import type { ScoreDiagnostic } from './diagnostics.js'
import type { M3NDocumentStructure } from './m3n-document.js'
import type { M3NSyntaxTree } from './syntax-tree.js'
import { lineMessage, sourceDiagnostic, attributeName } from './source-diagnostics.js'
import { parsePitch, splitPitchSequence } from './pitch-validation.js'

type Meter = { beats: number; beatValue: number }
type Settings = { key: string; meter: Meter; tempo: number | null }
const copySettings = (settings: Settings): Settings => ({ ...settings, meter: { ...settings.meter } })

type Unit = {
  expected: number
  currentHasAtom: boolean
  multiRestPendingBar: boolean
  interludePendingBar: boolean
}

type SettingEvent = {
  beat: number
  kind: 'key' | 'meter' | 'tempo'
  value: string
}

type Block = {
  name: string
  line: number
  tempoTarget?: number
}

const INTERVAL_FLAGS = new Set([...M3N_INTERVAL_DIRECTIVES].filter(name => name !== 'accel' && name !== 'rit'))

function isTrivia(token: Token) {
  return token.kind === 'space' || token.kind === 'comment'
}

function closingBlockName(content: string) {
  if (content === '/') return null
  return content.startsWith('/') ? content.slice(1) : undefined
}

function createUnit(meter: Meter): Unit {
  return {
    expected: meter.beats * 4 / meter.beatValue,
    currentHasAtom: false,
    multiRestPendingBar: false,
    interludePendingBar: false,
  }
}

function validateBody(
  tokens: Token[],
  diagnostics: ScoreDiagnostic[],
  options: { bass?: boolean; initial?: Settings; inheritedSettingEvents?: SettingEvent[]; requireTerminal?: boolean } = {},
) {
  const bass = options.bass ?? false
  const defaultSettings: Settings = options.initial ?? { key: 'C', meter: { beats: 4, beatValue: 4 }, tempo: null }
  let settings = copySettings(defaultSettings)
  const unit = createUnit(settings.meter)
  const blocks: Block[] = []
  const parens: Array<{ line: number; atoms: number }> = []
  const infoSeen = new Set<string>()
  let firstMusicSeen = false
  let terminalCount = 0
  let fineBeforeTerminal = false
  let postfixTarget: 'note' | 'harmony' | 'tuplet' | false = false
  let pendingSfz: Token | null = null
  let repeatOpen: { line: number } | null = null
  let repeatCountTarget = false
  let segnoCount = 0
  let jumpCount = 0
  let dsCount = 0
  let bodyInitial = copySettings(defaultSettings)
  let elapsedBeats = 0
  let inheritedEventIndex = 0
  const settingEvents: SettingEvent[] = []
  const inheritedSettingEvents = options.inheritedSettingEvents ?? []

  const commitMeasure = () => {
    unit.currentHasAtom = false
    unit.multiRestPendingBar = false
    unit.interludePendingBar = false
  }

  const finishRepeat = () => {
    if (repeatOpen) diagnostics.push(sourceDiagnostic('M3N_SOURCE_REPEAT', `第 ${repeatOpen.line} 行：前反复线无对应后反复线`))
    repeatOpen = null
  }

  const closeBlock = (named: string | null) => {
    const index = m3nIntervalCloseIndex(blocks, named)
    if (index < 0) return
    const top = blocks.splice(index, 1)[0]!
    if (top.tempoTarget !== undefined) {
      settings.tempo = top.tempoTarget
      if (!bass) settingEvents.push({ beat: elapsedBeats, kind: 'tempo', value: String(top.tempoTarget) })
    }
  }

  const invalidatePostfix = () => {
    postfixTarget = false
  }

  const applyInheritedSettings = () => {
    while (inheritedEventIndex < inheritedSettingEvents.length) {
      const event = inheritedSettingEvents[inheritedEventIndex]
      if (!event) break
      if (event.beat - elapsedBeats > 1e-9) break
      if (event.kind === 'key') {
        settings.key = event.value.split(',')[0]!.trim()
      } else if (event.kind === 'meter') {
        const [beats = 0, beatValue = 0] = event.value.split('/').map(Number)
        settings.meter = { beats, beatValue }
        unit.expected = beats * 4 / beatValue
      } else {
        settings.tempo = Number(event.value)
      }
      inheritedEventIndex += 1
    }
  }

  const rejectPendingSfz = (token: Token) => {
    if (pendingSfz) {
      diagnostics.push(lineMessage(pendingSfz, 'sfz 后方第一个元素必须是有音高的普通音符或和音组'))
      pendingSfz = null
    }
    invalidatePostfix()
    return token
  }

  const addAtom = (token: Token, duration: number, atom: { kind: 'note' | 'rest' | 'unpitched' | 'harmony' | 'tuplet' }) => {
    firstMusicSeen = true
    for (const paren of parens) paren.atoms += 1
    if (unit.interludePendingBar) diagnostics.push(lineMessage(token, '不定长间奏必须独占一个小节位置'))
    if (unit.multiRestPendingBar) diagnostics.push(lineMessage(token, '多小节休止必须独占一个小节位置'))
    unit.currentHasAtom = true
    elapsedBeats += duration

    const eligible = m3nDirectiveDefinitions.get('sfz')?.attachment?.targets
      .some(target => target === (atom.kind === 'harmony' ? 'chord' : atom.kind))
    if (pendingSfz) {
      if (!eligible) diagnostics.push(lineMessage(pendingSfz, 'sfz 后方第一个元素必须是有音高的普通音符或和音组'))
      pendingSfz = null
    }

    postfixTarget = atom.kind === 'rest' || atom.kind === 'unpitched' ? false : atom.kind
  }

  const handleBar = (token: Token) => {
    rejectPendingSfz(token)
    if (parens.length > 0) {
      diagnostics.push(lineMessage(token, '圆括号必须在同一小节内闭合'))
      parens.length = 0
    }
    commitMeasure()
    if (token.raw === '||:') {
      if (repeatOpen) diagnostics.push(lineMessage(token, '反复区域不能嵌套或重叠'))
      repeatOpen = { line: token.line }
    } else if (token.raw === ':||' || token.raw === ':|||' || token.raw === ':||:') {
      repeatOpen = null
      if (token.raw === ':||:') {
        repeatOpen = { line: token.line }
      }
    }
    if (token.raw === '|||' || token.raw === ':|||') {
      terminalCount += 1
    }
    fineBeforeTerminal = false
    repeatCountTarget = token.raw === ':||' || token.raw === ':|||' || token.raw === ':||:'
  }

  for (const token of tokens) {
    if (isTrivia(token)) continue

    if (fineBeforeTerminal && token.kind !== 'bar') fineBeforeTerminal = false

    const isRepeatCount = token.kind === 'attribute' && /^x\d+$/.test(token.content ?? '')
    if (!isRepeatCount && token.kind !== 'bar') repeatCountTarget = false


    if (token.kind === 'bar') {
      if (bass && !['|', '||', '|||'].includes(token.raw)) {
        diagnostics.push(lineMessage(token, '低音谱表内不能使用反复线或反复终止线'))
      }
      handleBar(token)
      continue
    }
    if (token.kind === 'open-paren') {
      rejectPendingSfz(token)
      if (unit.multiRestPendingBar) diagnostics.push(lineMessage(token, '多小节休止不能使用圆括号修饰'))
      parens.push({ line: token.line, atoms: 0 })
      continue
    }
    if (token.kind === 'close-paren') {
      if (pendingSfz) {
        diagnostics.push(lineMessage(pendingSfz, 'sfz 后方第一个元素必须是有音高的普通音符或和音组'))
        pendingSfz = null
      }
      const paren = parens.pop()
      if (!paren) diagnostics.push(lineMessage(token, '多余的右括号'))
      else if (paren.atoms === 0) diagnostics.push(lineMessage(token, '圆括号内至少需要一个音乐原子'))
      continue
    }

    if (token.kind === 'attribute') {
      const content = token.content ?? ''
      if (/^x\d+$/.test(content)) {
        const count = Number(content.slice(1))
        if (!repeatCountTarget) diagnostics.push(lineMessage(token, '反复次数标记必须紧跟后反复线'))
        else if (!Number.isSafeInteger(count) || count < 2) diagnostics.push(lineMessage(token, '反复次数必须是不小于 2 的整数'))
        repeatCountTarget = false
        continue
      }
      repeatCountTarget = false
      const closing = closingBlockName(content)
      if (closing !== undefined) {
        rejectPendingSfz(token)
        closeBlock(closing)
        continue
      }

      const equals = content.indexOf('=')
      const name = attributeName(content)
      const rawValue = equals === -1 ? '' : content.slice(equals + 1)
      const textValue = M3N_TEXT_DIRECTIVES.has(name) ? decodeM3NText(rawValue) : undefined
      if (textValue?.error) {
        const diagnostic = lineMessage(token, `${name}：${textValue.error}`)
        if (rawValue && !/["\\\r\n]/.test(rawValue)) diagnostic.fixes = [{ title: '用双引号包裹文字', edits: [{ start: token.start + equals + 2, end: token.end - 1, text: `"${rawValue}"` }] }]
        diagnostics.push(diagnostic)
      }
      const value = textValue ? textValue.value ?? '' : rawValue
      const allowedInStaff = !bass || m3nDirectiveDefinitions.get(name)?.contexts.includes('bass')
      const isInfo = INFO_FIELDS.has(name)
      const isPostfix = POSTFIX_FLAGS.has(content) || /^(?:ac|ap)\(/.test(content)
      if (isPostfix) {
        if (!postfixTarget || (postfixTarget === 'tuplet' && !/^(?:ac|ap)\(/.test(content))) diagnostics.push(lineMessage(token, '后置指令必须紧跟有音高的普通音符、和音组或同目标的后置指令'))
        else if (!/^(?:ac|ap)\(/.test(content) && !m3nDirectiveDefinitions.get(name)?.attachment?.targets.some(target => target === (postfixTarget === 'harmony' ? 'chord' : postfixTarget))) diagnostics.push(lineMessage(token, '琶音只能附在和音组之后'))
      } else if (content === 'sfz') {
        invalidatePostfix()
        if (pendingSfz) diagnostics.push(lineMessage(token, 'sfz 不能连续叠加'))
        pendingSfz = token
      } else {
        rejectPendingSfz(token)
      }

      if (isInfo) {
        if (!allowedInStaff) diagnostics.push(lineMessage(token, '低音谱表内不能声明乐谱信息'))
        if (firstMusicSeen) diagnostics.push(lineMessage(token, '乐谱信息必须写在第一个音乐原子之前'))
        if (infoSeen.has(name)) diagnostics.push(lineMessage(token, `乐谱信息重复声明：${name}`))
        infoSeen.add(name)
        if (!textValue?.error && value.length === 0) diagnostics.push(lineMessage(token, `乐谱信息值不能为空：${name}`))
        if (name === 'transpose' && !isM3NDirectiveParameterValid(name, value)) diagnostics.push(lineMessage(token, 'transpose 必须是整数'))
        continue
      }

      if (name === 'key') {
        const keys = value.split(',').map(key => key.trim())
        if (keys.length > 1 && (unit.currentHasAtom || unit.multiRestPendingBar)) diagnostics.push(lineMessage(token, '分遍调号必须写在小节开头'))
        if (!isM3NDirectiveParameterValid(name, value)) diagnostics.push(lineMessage(token, `调号格式非法：${value}`))
        else {
          const firstKey = keys.length > 1 ? parseKeyWithOctave(keys[0]!).key : keys[0]!
          const changed = settings.key !== firstKey
          settings.key = firstKey
          if (!firstMusicSeen) bodyInitial.key = firstKey
          if (!bass && changed) settingEvents.push({ beat: elapsedBeats, kind: 'key', value })
        }
        if (!allowedInStaff) diagnostics.push(lineMessage(token, '低音谱表内不能声明调号'))
        continue
      }

      if (/^\d+\/\d+$/.test(content)) {
        const [beats = 0, beatValue = 0] = content.split('/').map(Number)
        const valid = Number.isSafeInteger(beats) && beats > 0 && Number.isSafeInteger(beatValue) && beatValue > 0 && Number.isInteger(Math.log2(beatValue))
        if (!valid) diagnostics.push(lineMessage(token, `拍号格式非法：${content}`))
        else {
          if (unit.currentHasAtom || unit.multiRestPendingBar) diagnostics.push(lineMessage(token, '不能在尚未结束的小节中改变拍号'))
          settings.meter = { beats, beatValue }
          unit.expected = beats * 4 / beatValue
          if (!firstMusicSeen) bodyInitial.meter = { beats, beatValue }
          if (!bass) settingEvents.push({ beat: elapsedBeats, kind: 'meter', value: `${beats}/${beatValue}` })
        }
        if (bass) diagnostics.push(lineMessage(token, '低音谱表内不能声明拍号'))
        continue
      }

      if (/^\d+qpm$/.test(content)) {
        const tempo = Number(content.slice(0, -3))
        if (!Number.isSafeInteger(tempo) || tempo <= 0) diagnostics.push(lineMessage(token, '速度必须是正整数'))
        else {
          const changed = settings.tempo !== tempo
          settings.tempo = tempo
          if (!firstMusicSeen) bodyInitial.tempo = tempo
          if (!bass && changed) settingEvents.push({ beat: elapsedBeats, kind: 'tempo', value: String(tempo) })
        }
        if (bass) diagnostics.push(lineMessage(token, '低音谱表内不能声明速度'))
        continue
      }

      if (name === 'accel' || name === 'rit') {
        const tempo = Number(value)
        const validTarget = isM3NDirectiveParameterValid(name, value)
        if (!allowedInStaff) diagnostics.push(lineMessage(token, '低音谱表内不能声明渐快或渐慢'))
        blocks.push({ name, line: token.line, tempoTarget: validTarget ? tempo : undefined })
        continue
      }

      if (m3nDirectiveDefinitions.get(content)?.category === 'navigation') {
        if (!allowedInStaff) diagnostics.push(lineMessage(token, '低音谱表内不能使用反复导航标记'))
        if (content === 'coda' && (unit.currentHasAtom || unit.multiRestPendingBar)) diagnostics.push(lineMessage(token, 'Coda 必须写在小节开头'))
        if (content === 'segno') segnoCount += 1
        if (content === 'ds' || content === 'dc') jumpCount += 1
        if (content === 'ds') dsCount += 1
        if (content === 'fine') fineBeforeTerminal = true
        continue
      }

      if (name === 'chord') {
        if (!isM3NDirectiveParameterValid(name, value)) diagnostics.push(lineMessage(token, `和弦标记值非法：${value}`))
        if (!allowedInStaff) diagnostics.push(lineMessage(token, '低音谱表内不能使用和弦标记'))
        continue
      }

      if (name === 'interlude') {
        rejectPendingSfz(token)
        if (value || content !== 'interlude') diagnostics.push(lineMessage(token, 'interlude 不接受参数'))
        if (!allowedInStaff) diagnostics.push(lineMessage(token, '不定长间奏只在旋律行声明，作用于所有声部'))
        if (parens.length) diagnostics.push(lineMessage(token, '不定长间奏不能使用圆括号修饰'))
        if (blocks.length) diagnostics.push(lineMessage(token, '区间不能跨越不定长间奏'))
        if (unit.currentHasAtom) diagnostics.push(lineMessage(token, '不定长间奏必须独占一个小节位置'))
        firstMusicSeen = true
        unit.currentHasAtom = true
        unit.interludePendingBar = true
        continue
      }

      if (name === 'rest') {
        if (unit.interludePendingBar) diagnostics.push(lineMessage(token, '不定长间奏必须独占一个小节位置'))
        applyInheritedSettings()
        const count = Number(value)
        if (!isM3NDirectiveParameterValid(name, value)) {
          diagnostics.push(lineMessage(token, '多小节休止值必须是正整数'))
          continue
        }
        firstMusicSeen = true
        for (const paren of parens) paren.atoms += 1
        if (parens.length > 0) diagnostics.push(lineMessage(token, '多小节休止不能使用圆括号修饰'))
        if (unit.currentHasAtom || unit.multiRestPendingBar) diagnostics.push(lineMessage(token, '多小节休止必须独占一个小节位置'))
        elapsedBeats += count * unit.expected
        unit.currentHasAtom = true
        unit.multiRestPendingBar = true
        postfixTarget = false
        continue
      }

      if (INTERVAL_FLAGS.has(name)) {
        if (value && !isM3NDirectiveParameterValid(name, value)) {
          diagnostics.push(lineMessage(token, `区间指令 {${name}} 不支持参数：${value}`))
          continue
        }
        blocks.push({
          name,
          line: token.line,
        })
        continue
      }

      if (/^(?:ac|ap)\(/.test(content)) {
        const grace = parseM3NGrace(content)
        if (!grace) {
          diagnostics.push(lineMessage(token, '装饰音必须使用同层配对的圆括号包裹音高序列'))
          continue
        }

        if (!grace.pitchSource.replace(/\s+/g, '')) diagnostics.push(lineMessage(token, '装饰音内至少需要一个音高'))
        else {
          const sequence = splitPitchSequence(grace.pitchSource)
          if (sequence.error) diagnostics.push(lineMessage(token, `装饰音${sequence.error}`))
          if (sequence.hasRest) diagnostics.push(lineMessage(token, '装饰音内不允许休止符'))
        }
        continue
      }

      if (POSTFIX_FLAGS.has(content) || DYNAMICS.has(content) || content === 'sfz') continue
      if (content === 'br') {
        if (!allowedInStaff) diagnostics.push(lineMessage(token, '低音谱表内不能使用 br'))
        continue
      }
      if (name === 'text' || name === 'expression') {
        if (!textValue?.error && value.length === 0) diagnostics.push(lineMessage(token, `${name} 的值不能为空`))
        continue
      }

      if (/^\d+qpm$/i.test(content)) diagnostics.push(lineMessage(token, 'qpm 必须使用小写，速度值必须是正整数'))
      else diagnostics.push(lineMessage(token, `未知指令：{${content}}`))
      continue
    }

    if (token.kind === 'note') {
      applyInheritedSettings()
      const match = /^(0|X|[1-7])([#b=]*)([ed]*)(\^*)(\.*)(~?)$/.exec(token.raw)
      if (!match) {
        rejectPendingSfz(token)
        diagnostics.push(lineMessage(token, `音符或时值后缀格式非法：${token.raw}`))
        continue
      }
      const [, degree = '', accidental = '', octave = '', carets = '', dots = '', tie = ''] = match
      if (degree === '0') {
        if (accidental || octave || tie) diagnostics.push(lineMessage(token, '休止符不能使用音高修饰或延音'))
        addAtom(token, durationInBeats(parens.length, carets.length, dots.length), { kind: 'rest' })
      } else if (degree === 'X') {
        if (accidental || octave || tie) diagnostics.push(lineMessage(token, 'X 无固定音高，不能使用变音、八度或延音'))
        addAtom(token, durationInBeats(parens.length, carets.length, dots.length), { kind: 'unpitched' })
      } else {
        const parsed = parsePitch(`${degree}${accidental}${octave}`)
        if (!parsed.pitch) {
          diagnostics.push(lineMessage(token, parsed.error ?? `音高格式非法：${token.raw}`))
          rejectPendingSfz(token)
          continue
        }
        addAtom(token, durationInBeats(parens.length, carets.length, dots.length), {
          kind: 'note',
        })
      }
      continue
    }

    if (token.kind === 'group') {
      applyInheritedSettings()
      const match = /^\[([^\]]*):([^\]]*)\](\^*)(\.*)(~?)$/.exec(token.raw)
      if (!match) {
        rejectPendingSfz(token)
        diagnostics.push(lineMessage(token, `音符分组格式非法：${token.raw}`))
        continue
      }
      const pitchSource = match[1] ?? ''
      const mode = (match[2] ?? '').trim()
      const harmony = mode === 'h'
      const tuplet = !harmony ? parseM3NTupletPitches(pitchSource) : null
      const sequence = splitPitchSequence(tuplet ? pitchSource.replace(/\{lg\}|\{\/\}/g, '') : pitchSource, !harmony)
      if (sequence.error) diagnostics.push(lineMessage(token, `分组${sequence.error}`))
      const elementCount = sequence.pitches.length + (sequence.hasRest ? (pitchSource.replace(/\s+/g, '').match(/0/g)?.length ?? 0) : 0)
      if (elementCount < 2) diagnostics.push(lineMessage(token, '音符分组至少需要两个元素'))
      const units = Number(mode)
      if (!harmony && (!/^\d+$/.test(mode) || !Number.isSafeInteger(units) || units <= 0)) {
        diagnostics.push(lineMessage(token, `分组模式必须是 h 或正整数：${mode}`))
      }
      if (harmony && sequence.hasRest) diagnostics.push(lineMessage(token, '和音组内不允许休止符'))
      if (!harmony && match[5]) diagnostics.push(lineMessage(token, '连音组整体不能使用延音'))
      if (!harmony && sequence.terminalTieOnRest) diagnostics.push(lineMessage(token, '连音组内的延音不能附在休止符上'))
      const duration = (harmony ? 1 : Number.isFinite(units) && units > 0 ? units : 0)
        * durationInBeats(parens.length, (match[3] ?? '').length, (match[4] ?? '').length)
      addAtom(token, duration, {
        kind: harmony ? 'harmony' : 'tuplet',
      })
      continue
    }

    rejectPendingSfz(token)
    diagnostics.push(lineMessage(token, `无法识别的语法：${token.raw}`))
  }

  if (pendingSfz) diagnostics.push(lineMessage(pendingSfz, 'sfz 后缺少目标音符或和音组'))
  if (parens.length > 0) {
    for (const paren of parens) diagnostics.push(sourceDiagnostic('M3N_SOURCE_GROUPING', `第 ${paren.line} 行：圆括号未闭合`))
  }
  finishRepeat()

  if (!bass) {
    if (segnoCount > 1) diagnostics.push(sourceDiagnostic('M3N_SOURCE_REPEAT', 'segno 最多只能使用一次'))
    if (dsCount > 0 && segnoCount !== 1) diagnostics.push(sourceDiagnostic('M3N_SOURCE_REPEAT', 'ds 必须配合唯一的 segno'))
    if (options.requireTerminal !== false && terminalCount !== 1) diagnostics.push(sourceDiagnostic('M3N_SOURCE_REPEAT', `未分段正文必须且只能使用一次终止线，实际 ${terminalCount} 次`))
  }

  return {
    initial: bodyInitial,
    settingEvents,
  }
}

function structureTokens(tree: M3NSyntaxTree, structure: M3NDocumentStructure, staff: 'melody' | 'bass') {
  if (structure.sections.length === 0) return staff === 'melody' ? tree.tokens : []
  const rows = structure.sections.flatMap((section) => section.phrases.flatMap((phrase) => {
    const row = staff === 'melody' ? phrase.melody : phrase.bass
    return row ? [row] : []
  }))
  const header = staff === 'melody' ? structure.headerTokens : []
  return [...header, ...rows.flatMap(row => row.tokens)]
}

export function validateSourceRules(tree: M3NSyntaxTree, structure: M3NDocumentStructure): ScoreDiagnostic[] {
  const diagnostics: ScoreDiagnostic[] = []
  const mainResult = validateBody(structureTokens(tree, structure, 'melody'), diagnostics, {
    requireTerminal: structure.sections.length === 0,
  })
  const bassTokens = structureTokens(tree, structure, 'bass')
  if (bassTokens.length > 0) {
    validateBody(bassTokens, diagnostics, {
      bass: true,
      initial: mainResult.initial,
      inheritedSettingEvents: mainResult.settingEvents,
    })
  }
  return [...new Map(diagnostics.map((diagnostic) => [`${diagnostic.code}:${diagnostic.message}`, diagnostic])).values()]
}
