import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { chromium } from '@playwright/test'
import { chromiumLaunchOptions } from './lib/chromium-options.mjs'

// Exercise the real browser filters/compressor and the exact limiter DSP; fixed
// musical probes span three octaves, note lengths, polyphony and printed levels.
test('all six tones have useful listening levels, preserved dynamics and bounded peaks', { timeout: 45000 }, async () => {
  const root = resolve(import.meta.dirname, '..'), directory = mkdtempSync(join(tmpdir(), 'm3n-audio-'))
  let browser
  try {
    execFileSync(process.execPath, [join(root, 'tools/playback-loudness-bundle.mjs'), directory], {
      stdio: 'inherit', env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=256' },
    })
    browser = await chromium.launch(chromiumLaunchOptions())
    const page = await browser.newPage()
    await page.route('**/*', route => {
      const path = new URL(route.request().url()).pathname
      if (path === '/bundle.js') return route.fulfill({ path: join(directory, 'bundle.js'), contentType: 'text/javascript' })
      const bank = /^\/banks\/(piano|harmonica|guitar|violin|flute)\.sf3$/.exec(path)?.[1]
      if (bank) return route.fulfill({ path: join(root, `packages/score-renderer/vendor/soundfonts/FluidR3-${bank}-q3.sf3`), contentType: 'application/octet-stream' })
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Audio audit</title>' })
    })
    await page.goto('http://audio.local/')
    await page.addScriptTag({ url: 'http://audio.local/bundle.js' })
    const rows = []
    for (const tone of ['synth', 'piano', 'harmonica', 'guitar', 'violin', 'flute']) rows.push(...await page.evaluate(tone => window.audioAudit.auditTone(tone), tone))
    mkdirSync(join(root, '.tmp'), { recursive: true })
    writeFileSync(join(root, '.tmp/playback-loudness.json'), JSON.stringify(rows, null, 2) + '\n')
    const bodyLevels = []
    for (const tone of [...new Set(rows.map(row => row.tone))]) {
      const level = (velocity, pattern) => rows.find(row => row.tone === tone && row.velocity === velocity && row.pattern === pattern)
      for (const pattern of ['phrase', 'sustain']) {
        assert.ok(level(88, pattern).rmsDb - level(60, pattern).rmsDb >= 4, `${tone}/${pattern}: p to mf contrast`)
        assert.ok(level(114, pattern).rmsDb - level(88, pattern).rmsDb >= 2, `${tone}/${pattern}: mf to ff contrast`)
        const normal = level(96, pattern)
        assert.ok(normal.rmsDb - normal.baseline.rmsDb >= 5, `${tone}/${pattern}: audible gain over previous output`)
        assert.ok(normal.limiterLossDb < 0.5, `${tone}/${pattern}: melody must not depend on continuous limiting`)
      }
      const body = (level(96, 'phrase').rmsDb + level(96, 'sustain').rmsDb) / 2
      bodyLevels.push(body)
      assert.ok(body >= -21 && body <= -12, `${tone}: default listening band (${body.toFixed(2)} dBFS RMS)`)
      assert.ok(level(114, 'chord').limiterLossDb < 6, `${tone}: excessive chord limiting`)
      if (tone === 'piano' || tone === 'guitar') assert.ok(level(96, 'sustain').rmsDb < level(96, 'phrase').rmsDb - 1.5, `${tone}: preserve natural decay`)
      console.log(`${tone}: default body ${body.toFixed(2)} dBFS RMS, ff chord limiter loss ${level(114, 'chord').limiterLossDb.toFixed(2)} dB`)
    }
    assert.ok(Math.max(...bodyLevels) - Math.min(...bodyLevels) <= 6, 'bounded tone-level spread without forcing equal envelopes')
    for (const row of rows) {
      assert.ok(Number.isFinite(row.rmsDb) && Number.isFinite(row.limiterLossDb), `${row.tone}: finite output`)
      assert.ok(row.peak <= 0.94001, `${row.tone}/${row.velocity}/${row.pattern}: peak ceiling`)
    }
  } finally { await browser?.close(); rmSync(directory, { recursive: true, force: true }) }
})
