import { M3N_INTERVAL_DIRECTIVES as INTERVALS, isM3NDirectiveParameterValid, m3nDirectiveDefinitions } from './directives.js'
import { m3nIntervalCloseIndex } from './intervals.js'
import { createScoreDiagnostic, type ScoreDiagnostic } from './diagnostics.js' 
import type { M3NSyntaxTree } from './syntax-tree.js'
import { parseM3NDocumentStructure } from './m3n-document.js'
import { endingPhrases, endingSlurBranches } from './ending-connections.js'


export function validateM3NSyntaxTree(tree: M3NSyntaxTree): ScoreDiagnostic[] {
  const diagnostics: ScoreDiagnostic[] = []
  type Active = { name: string; node: M3NSyntaxTree['directives'][number] }
  const stacks: Record<string, Active[]> = { melody: [], bass: [] }
  const report = (code: string, message: string, node: M3NSyntaxTree['directives'][number], related?: M3NSyntaxTree['directives'][number]) => {
    diagnostics.push(createScoreDiagnostic({
      code,
      range: { start: node.start, end: node.end },
      message: `第 ${node.line} 行：${message}`,
      messageArgs: { directive: node.name },
      related: related ? [{ range: { start: related.start, end: related.end }, message: `相关区间：第 ${related.line} 行 ${related.raw}` }] : undefined,
    }))
  }
  const structure = parseM3NDocumentStructure(tree.source, tree)
  const advance = Object.fromEntries(['melody', 'bass'].map(staff => [staff,
    endingSlurBranches(endingPhrases(structure, staff as 'melody' | 'bass'), item => ({ ...item }), () => {},
      (item: Active) => report('M3N_DIRECTIVE_UNCLOSED', '圆滑线必须在每个房子内分别闭合', item.node))]))
  const lyricLines = new Set(tree.lines.filter(line => line.row?.kind === 'lyrics').map(line => line.line))
  // Include row boundaries without directives, so an omitted branch close is diagnosed.
  const items = [...tree.directives.map(directive => ({ start: directive.start, directive })),
    ...tree.lines.filter(line => line.row?.kind === 'melody' || line.row?.kind === 'bass')
      .map(line => ({ start: line.row!.contentStart, directive: undefined, staff: line.row!.kind }))]
    .sort((a, b) => a.start - b.start)
  for (const item of items) {
    const directive = item.directive
    const staff = 'staff' in item ? item.staff! : tree.lines[(directive?.line ?? 1) - 1]?.row?.kind === 'bass' ? 'bass' : 'melody'
    const stack = stacks[staff]!
    advance[staff]!(item.start, stack)
    if (!directive) continue
    if (lyricLines.has(directive.line)) continue
    if (directive.name === 'interlude' && (directive.closing || directive.value !== undefined
      || !tree.lines.some(line => line.line === directive.line && line.row?.kind === 'melody'))) {
      report('M3N_DIRECTIVE_INVALID_INTERLUDE', 'interlude 只能作为无参数指令写在 N: 行中', directive)
    }
    if (directive.name === 'equal-measures') {
      if (directive.closing || !isM3NDirectiveParameterValid(directive.name, directive.value)) {
        report('M3N_DIRECTIVE_INVALID_LAYOUT', 'equal-measures 必须为 true 或 false', directive)
      }
      if (!tree.lines.some(line => line.line === directive.line && line.kind === 'header')) {
        report('M3N_DIRECTIVE_INVALID_LAYOUT', 'equal-measures 只能写在文档首部', directive)
      }
    }
    if (m3nDirectiveDefinitions.get(directive.name)?.parameter === 'display'
      && !isM3NDirectiveParameterValid(directive.name, directive.value)) {
      report('M3N_DIRECTIVE_INVALID_DISPLAY', '渐强渐弱只支持 text 显示参数', directive)
    }
    if ((directive.name === 'accel' || directive.name === 'rit') && !directive.closing) {
      if (!isM3NDirectiveParameterValid(directive.name, directive.value)) {
        report('M3N_DIRECTIVE_INVALID_TEMPO_TARGET', '渐快或渐慢的目标速度必须是十进制正整数', directive)
      }
    }
    if (directive.closing && directive.name === '') {
      if (stack.length === 0) report('M3N_DIRECTIVE_UNMATCHED_CLOSE', `多余的区间结束指令：${directive.raw}`, directive)
      else stack.pop()
      continue
    }
    if (!INTERVALS.has(directive.name)) continue
    if (!directive.closing) {
      stack.push({ name: directive.name, node: directive })
      continue
    }
    const index = m3nIntervalCloseIndex(stack, directive.name)
    if (index >= 0) stack.splice(index, 1)
    else if (!stack.length) report('M3N_DIRECTIVE_UNMATCHED_CLOSE', `多余的区间结束指令：${directive.raw}`, directive)
    else report('M3N_DIRECTIVE_MISMATCHED_CLOSE', stack.some(interval => interval.name === directive.name)
      ? `区间结束指令 ${directive.raw} 必须先关闭后打开的同类区间`
      : `区间结束指令 ${directive.raw} 没有对应的未关闭区间`, directive, stack.findLast(active => active.name === directive.name)?.node ?? stack.at(-1)?.node)
  }
  for (const active of Object.values(stacks).flat()) report('M3N_DIRECTIVE_UNCLOSED', `区间指令未闭合：${active.name}`, active.node)
  return diagnostics
}
