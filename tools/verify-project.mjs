import { readdirSync, mkdirSync, writeFileSync, mkdtempSync, rmSync, watch, existsSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { createVerificationRunner } from './lib/verification-runner.mjs'

const root = resolve(import.meta.dirname, '..')
// Vite/Oxc shares the CPU with a unit worker, Chromium and type checking.
// Bound native transform threads instead of oversubscribing every lane.
process.env.RAYON_NUM_THREADS ??= '1'
const scorebookTests = ['scorebook-notation']
const separateToolTests = ['native-ink-collisions', ...scorebookTests, 'service-worker-cleanup']
const buildToolTests = ['hosting-build']
const mode = process.argv[2] ?? 'full'
if (!['full', 'ci', 'tools', 'browser', 'e2e', 'integration', 'non-e2e', 'offline'].includes(mode)) throw new Error(`Unknown verification mode: ${mode}`)

const target = 120
const performanceTarget = ['full', 'e2e'].includes(mode) ? 60 : target
const started = performance.now()
const stages = []
let complete = false
const reportPath = resolve(root, `.tmp/verification-${mode}.json`)
mkdirSync(resolve(root, '.tmp'), { recursive: true })
function report(code) {
  const seconds = (performance.now() - started) / 1000
  writeFileSync(reportPath, JSON.stringify({
    mode, complete, code, seconds, targetSeconds: target, withinTarget: seconds < target,
    performanceTargetSeconds: performanceTarget, withinPerformanceTarget: seconds < performanceTarget, stages,
  }, null, 2) + '\n')
  return seconds
}
// An interrupted process must not leave the previous successful report behind.
report(null)
process.on('exit', code => {
  const seconds = report(code)
  const budget = performanceTarget === target ? `${target}s limit` : `${performanceTarget}s performance target; ${target}s limit`
  console.log(`[verify] ${mode}: ${seconds.toFixed(2)}s (${seconds < performanceTarget ? 'within' : 'over'} ${budget})`)
})
const runner = createVerificationRunner({ cwd: root, onStage: stage => stages.push(stage) })
const { run, parallel } = runner
const npm = (script, args = [], env) => run('npm', ['run', script, ...args], env)
const nodeTests = (files, isolate = true, env) => run(process.execPath,
  ['--import', 'tsx', '--test', '--test-concurrency=1', ...(isolate ? [] : ['--experimental-test-isolation=none']), ...files], env)

const audioTool = 'tools/playback-loudness.test.mjs'
const toolFiles = () => readdirSync(resolve(root, 'tools')).filter(file => /\.test\.(mjs|mts)$/.test(file)
  && !separateToolTests.some(name => file === `${name}.test.mjs`)).sort().map(file => `tools/${file}`)
const runToolFiles = files => nodeTests(files, false, { NODE_OPTIONS: '--max-old-space-size=256' })
async function toolChecks() {
  // Discover offline tool regressions automatically. Browser audits stay in
  // their own lane; offline tests run serially in one process.
  await runToolFiles(toolFiles())
}
const unitChecks = (phaseFile) => run(process.execPath, ['--max-old-space-size=768', '--max-semi-space-size=128', 'node_modules/vitest/vitest.mjs', 'run',
  '--reporter=dot', '--reporter=json', '--outputFile=.tmp/vitest-timing.json',
  ...(phaseFile ? ['--reporter=./tools/unit-progress-reporter.ts'] : [])],
{ NODE_OPTIONS: '--max-old-space-size=768 --max-semi-space-size=128', ...(phaseFile ? { M3N_UNIT_TYPES_READY: phaseFile } : {}) })
async function offlineChecks() {
  await npm('build:packages')
  await unitChecks()
  await toolChecks()
}
async function browserChecks() {
  // One freshly generated fixture font per invocation, shared serially by the
  // browser bundle workers. No prior-run cache participates in verification.
  const fontDirectory = mkdtempSync(join(tmpdir(), 'm3n-browser-font-'))
  try {
    await nodeTests([...scorebookTests, 'native-ink-collisions', 'service-worker-cleanup'].map(name => `tools/${name}.test.mjs`), false,
      { M3N_BROWSER_FIXTURE_FONT_DIR: fontDirectory, M3N_BROWSER_FIXTURE_BUNDLE_DIR: join(fontDirectory, 'bundle') })
  } finally { rmSync(fontDirectory, { recursive: true, force: true }) }
}
async function integrationChecks() {
  await browserChecks()
  await run(process.execPath, ['tools/compare-notation-density.mjs', '--regression'])
}
const e2eFiles = () => readdirSync(resolve(root, 'tests/e2e')).filter(file => file.endsWith('.spec.ts')).sort()
const e2ePreview = (port = process.env.M3N_E2E_PORT ?? '4173') => ({
  port, output: `.tmp/playwright-dist-${port}`,
})
const buildE2ePreview = output => run(process.execPath, ['tools/build-web.mjs', '--outDir', output],
  { VITE_BASE_URL: '/', M3N_E2E_FIXTURES: '1' })
async function e2eChecks({ files = e2eFiles(), ...options } = {}) {
  const { port, output, packagesReady = process.env.M3N_E2E_PACKAGES_READY === '1',
    skipBuild = process.env.M3N_E2E_SKIP_BUILD === '1' } = { ...e2ePreview(), ...options }
  if (!files.length) return
  const env = { M3N_E2E_SKIP_BUILD: '1', M3N_E2E_LOW_MEMORY: '1',
    M3N_E2E_PORT: String(port), M3N_E2E_OUTPUT_DIR: output, NODE_OPTIONS: '--max-old-space-size=128' }
  if (!skipBuild) {
    if (!packagesReady) await npm('build:packages', ['--', '--emit-only'])
    await buildE2ePreview(output)
  }
  // One worker, fresh contexts; the 3 GB aggregate guard covers native caches.
  await run(process.execPath, [fileURLToPath(import.meta.resolve('@playwright/test/cli')), 'test',
    ...files.map(file => `tests/e2e/${file}`), '--workers=1'], env)
}
async function basicChecks() {
  await run('python3', ['tools/run-low-memory.test.py'])
  await npm('check:boundaries')
  await npm('lint')
  await npm('check:score-artifacts')
}
const typecheck = () => run(process.execPath, ['--max-old-space-size=384', 'node_modules/typescript/bin/tsc', '-b'])

async function verify() {
  if (mode === 'offline') await offlineChecks()
  else if (mode === 'tools') await toolChecks()
  else if (mode === 'browser') await browserChecks()
  else if (mode === 'e2e') await e2eChecks()
  else if (mode === 'integration') {
    if (process.env.M3N_E2E_SKIP_BUILD !== '1') {
      await npm('build:packages')
      const port = process.env.M3N_E2E_PORT ?? '4173'
      await run(process.execPath, ['tools/build-web.mjs', '--outDir', `.tmp/playwright-dist-${port}`], { VITE_BASE_URL: '/', M3N_E2E_FIXTURES: '1' })
    }
    await parallel([integrationChecks, () => e2eChecks({ skipBuild: true })])
  } else if (mode === 'ci') {
    await npm('build:packages')
    await nodeTests(['tools/score-artifacts.test.mjs', 'tools/chromium-options.test.mjs', 'tools/density-regression.test.mjs'])
    await npm('check:score-artifacts')
      await nodeTests(['tools/native-ink-collisions.test.mjs'])
    await run(process.execPath, ['tools/compare-notation-density.mjs', '--regression'])
  } else if (mode === 'full') {
    const e2e = e2ePreview()
    const packages = run(process.execPath, ['tools/build-packages.mjs', '--emit-only'])
    const preview = packages.then(() => buildE2ePreview(e2e.output))
    const audio = run(process.execPath, ['--test', audioTool])
    await parallel([
      async () => {
        await basicChecks()
        await packages
        await runToolFiles(toolFiles().filter(file => file !== audioTool && !buildToolTests.some(name => file === `tools/${name}.test.mjs`)))
      },
      async () => {
        await parallel([() => preview, () => audio])
        await e2eChecks({ ...e2e, skipBuild: true })
        await integrationChecks()
      },
      async () => {
        await parallel([() => packages, () => Promise.race([preview, audio])])
        // Avoid contending with the unit worker's initial module loading.
        // Progress, not a fixed delay or prior-run cache, releases type checks.
        const phaseDirectory = mkdtempSync(join(tmpdir(), 'm3n-unit-progress-'))
        const phaseFile = join(phaseDirectory, 'types-ready')
        let watcher
        const ready = new Promise(resolve => {
          watcher = watch(phaseDirectory, () => { if (existsSync(phaseFile)) resolve() })
        })
        try {
          const units = unitChecks(phaseFile)
          await parallel([
            () => units,
            async () => {
              await Promise.race([ready, units])
              await audio
              await run(process.execPath, ['--max-old-space-size=768', 'tools/build-packages.mjs', '--verify-types'])
            },
          ])
        } finally {
          watcher.close()
          rmSync(phaseDirectory, { recursive: true, force: true })
        }
        await runToolFiles(buildToolTests.map(name => `tools/${name}.test.mjs`))
      },
    ])
  } else {
    await basicChecks()
    await offlineChecks()
    await typecheck()
    await integrationChecks()
  }
}
try {
  await verify()
  const budget = mode === 'full' ? performanceTarget : target
  if ((performance.now() - started) / 1000 >= budget) throw new Error(`[verify] ${mode} exceeded the ${budget}s budget`)
  complete = true
} catch (error) {
  await runner.stop(error)
  console.error(error)
  process.exitCode = error.exitCode ?? 1
}
