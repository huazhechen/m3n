import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { refreshScorePdfs } from './refresh-score-pdfs.mjs'

test('PDF refresh stops at each failed step and rejects unsupported arguments', () => {
  const output = { log() {}, error() {} }
  let executions = 0
  const execute = () => { executions++; return { status: 0 } }
  assert.equal(refreshScorePdfs(['--help'], { execute, output }), 0)
  assert.equal(refreshScorePdfs(['--unknown'], { execute, output }), 1)
  assert.equal(executions, 0)
  for (const failAt of [1, 2, 3]) {
    const errors = []
    executions = 0
    const code = refreshScorePdfs([], {
      execute: () => ({ status: ++executions === failAt ? 7 : 0 }),
      output: { log() {}, error(message) { errors.push(message) } },
    })
    assert.equal(code, 7)
    assert.equal(executions, failAt)
    assert.match(errors[0], /PDF refresh stopped/)
  }
})

test('the actual CLI runs subprocesses in project order from a different cwd', () => {
  const root = mkdtempSync(join(tmpdir(), 'm3n-refresh-pdfs-'))
  try {
    mkdirSync(join(root, 'tools'))
    copyFileSync(new URL('./refresh-score-pdfs.mjs', import.meta.url), join(root, 'tools/refresh-score-pdfs.mjs'))
    writeFileSync(join(root, 'package.json'), JSON.stringify({ scripts: { 'build:packages': 'node tools/packages.mjs' } }))
    for (const [filename, step] of [['packages', 'packages'], ['build-scorebook', 'book'], ['export-score-pdfs', 'solo']]) {
      writeFileSync(join(root, `tools/${filename}.mjs`), `import { appendFileSync } from 'node:fs';
appendFileSync('steps.log', ${JSON.stringify(step + '\n')});
`)
    }
    const result = spawnSync(process.execPath, [join(root, 'tools/refresh-score-pdfs.mjs')], {
      cwd: tmpdir(), encoding: 'utf8',
    })
    assert.equal(result.status, 0, result.stderr)
    assert.equal(readFileSync(join(root, 'steps.log'), 'utf8'), 'packages\nbook\nsolo\n')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
