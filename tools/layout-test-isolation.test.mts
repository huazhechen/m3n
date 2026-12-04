import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { reuseLayoutModules } from './layout-test-isolation.ts'

const root = resolve(import.meta.dirname, '..')

test('layout reuse keeps font installation, module mocks and global configuration isolated', () => {
  for (const file of [
    'packages/score-renderer/src/staff/staff-score.test.ts',
    'packages/score-renderer/src/staff/staff-tuplet-proof.test.ts',
    'packages/score-renderer/src/staff/staff-text-design.test.ts',
    'packages/score-renderer/src/staff/staff-measurement-task.test.ts',
    'packages/score-core/src/score-order.test.ts',
    'packages/numbered-notation/src/font-design.test.ts',
    'packages/numbered-notation/src/native-layout-task.test.ts',
  ]) assert.equal(reuseLayoutModules(resolve(root, file)), false, file)
  for (const folder of ['packages/score-renderer/src/staff', 'packages/score-core/src']) {
    for (const name of readdirSync(resolve(root, folder)).filter(name => name.endsWith('.test.ts'))) {
      const file = resolve(root, folder, name)
      if (!reuseLayoutModules(file)) continue
      assert.doesNotMatch(readFileSync(file, 'utf8'), /vi\.(?:mock|doMock|stubGlobal|stubEnv|useFakeTimers)\(|registerScoreFontBundle\(|prepareFontDesigns\(|withScoreWidthCandidatePolicy\(/, file)
    }
  }
  assert.equal(reuseLayoutModules(resolve(root, 'packages/score-renderer/src/staff/staff-layout.test.ts')), true)
  assert.equal(reuseLayoutModules(resolve(root, 'packages/score-core/src/library-index.test.ts').replaceAll('/', '\\')), true)
})
