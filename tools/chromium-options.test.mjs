import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromiumExecutablePath, chromiumLaunchOptions } from './lib/chromium-options.mjs'

test('local checks and CI use the same pinned browser unless explicitly overridden', () => {
  assert.equal(chromiumExecutablePath({}), undefined)
  assert.equal(chromiumExecutablePath({ CI: 'true' }), undefined)
  assert.equal(chromiumExecutablePath({ CI: 'true', CHROMIUM_PATH: '/custom/chromium' }), '/custom/chromium')
  assert.equal(chromiumExecutablePath({ CHROMIUM_PATH: '/custom/chromium' }), '/custom/chromium')
})

test('audits can expose GC while keeping Chromium in multi-process mode', () => {
  const { args } = chromiumLaunchOptions({ exposeGc: true })
  assert.ok(args.includes('--js-flags=--expose-gc'))
  assert.ok(!args.includes('--single-process'))
  assert.ok(!args.includes('--no-zygote'))
})
