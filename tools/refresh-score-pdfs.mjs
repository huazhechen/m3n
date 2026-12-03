#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { resolve } from 'node:path'

export function refreshScorePdfs(args, { execute = spawnSync, output = console } = {}) {
  const root = fileURLToPath(new URL('../', import.meta.url))
  if (args.includes('--help')) {
    output.log('Usage: node tools/refresh-score-pdfs.mjs\n\nBuild the renderer, regenerate the complete scorebook, refresh every solo PDF and proof PDF.\nUses config/scorebook/editorial-plan.json; stops at the first failed step.')
    return 0
  }
  if (args.length) {
    output.error(`Unknown arguments: ${args.join(' ')}. Use --help for usage.`)
    return 1
  }

  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
  const steps = [
    ['Build renderer packages', npm, ['run', 'build:packages']],
    ['Generate and validate scorebook', process.execPath, ['tools/build-scorebook.mjs']],
    ['Generate and validate all solo PDFs and proof PDFs', process.execPath, ['tools/export-score-pdfs.mjs']],
  ]
  for (const [index, [label, command, commandArgs]] of steps.entries()) {
    output.log(`\n[${index + 1}/${steps.length}] ${label}`)
    const result = execute(command, commandArgs, { cwd: root, stdio: 'inherit' })
    if (result.error || result.status !== 0) {
      output.error(`PDF refresh stopped: ${label}${result.error ? ` (${result.error.message})` : result.signal ? ` (${result.signal})` : ''}`)
      return result.status || 1
    }
  }
  output.log('\nPDF refresh complete. All PDFs are in scorebook/. Score sources are unchanged.')
  return 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = refreshScorePdfs(process.argv.slice(2))
}
