import { readdirSync, mkdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { createVerificationRunner } from './lib/verification-runner.mjs'

const root = resolve(import.meta.dirname, '..')
const browserTests = ['native-ink-collisions', 'online-scorebook-parity', 'scorebook-notation', 'scorebook-pdf']
const mode = process.argv[2] ?? 'full'
if (!['full', 'ci', 'tools', 'browser', 'e2e', 'integration', 'non-e2e', 'offline'].includes(mode)) throw new Error(`Unknown verification mode: ${mode}`)

const target = 120
const performanceTarget = mode === 'full' ? 100 : target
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
  console.log(`[verify] ${mode}: ${seconds.toFixed(2)}s (${seconds < target ? 'within' : 'over'} ${target}s target)`)
})
const runner = createVerificationRunner({ cwd: root, onStage: stage => stages.push(stage) })
const { run, parallel } = runner
const npm = (script, args = [], env) => run('npm', ['run', script, ...args], env)
const nodeTests = (files, isolate = true, env) => run(process.execPath,
  ['--import', 'tsx', '--test', '--test-concurrency=1', ...(isolate ? [] : ['--experimental-test-isolation=none']), ...files], env)

const audioTool = 'tools/playback-loudness.test.mjs'
async function toolChecks(includeAudio = true) {
  // Discover offline tool regressions automatically. Browser and PDF-font
  // checks have separate stages so they cannot overlap generation in this lane.
  await nodeTests(readdirSync(resolve(root, 'tools')).filter(file => /\.test\.(mjs|mts)$/.test(file)
    && (includeAudio || `tools/${file}` !== audioTool)
    && ![...browserTests, 'builtin-pdf-font'].some(name => file === `${name}.test.mjs`))
    .sort().map(file => `tools/${file}`), false, { NODE_OPTIONS: '--max-old-space-size=256' })
}
const unitChecks = () => run(process.execPath, ['--max-old-space-size=512', 'node_modules/vitest/vitest.mjs', 'run',
  '--reporter=default', '--reporter=json', '--outputFile=.tmp/vitest-timing.json'], { NODE_OPTIONS: '--max-old-space-size=512' })
async function offlineChecks() {
  await npm('build:packages')
  await unitChecks()
  await toolChecks()
  await nodeTests(['tools/builtin-pdf-font.test.mjs'])
}
async function browserChecks() {
  // One freshly generated fixture font per invocation, shared serially by the
  // browser bundle workers. No prior-run cache participates in verification.
  const fontDirectory = mkdtempSync(join(tmpdir(), 'm3n-browser-font-'))
  try {
    await nodeTests(browserTests.map(name => `tools/${name}.test.mjs`), true,
      { M3N_BROWSER_FIXTURE_FONT_DIR: fontDirectory, M3N_BROWSER_FIXTURE_BUNDLE_DIR: join(fontDirectory, 'bundle') })
  } finally { rmSync(fontDirectory, { recursive: true, force: true }) }
}
async function integrationChecks() {
  await browserChecks()
  await run(process.execPath, ['tools/compare-notation-density.mjs', '--regression'])
}
const e2eFiles = () => readdirSync(resolve(root, 'tests/e2e')).filter(file => file.endsWith('.spec.ts')).sort()
async function e2eChecks({ files = e2eFiles(), port = process.env.M3N_E2E_PORT ?? '4173',
  output = `.tmp/playwright-dist-${port}`, packagesReady = process.env.M3N_E2E_PACKAGES_READY === '1',
  skipBuild = process.env.M3N_E2E_SKIP_BUILD === '1' } = {}) {
  if (!files.length) return
  const env = { M3N_E2E_SKIP_BUILD: '1', M3N_E2E_LOW_MEMORY: '1',
    M3N_E2E_PORT: String(port), M3N_E2E_OUTPUT_DIR: output, NODE_OPTIONS: '--max-old-space-size=128' }
  if (!skipBuild) {
    if (!packagesReady) await npm('build:packages')
    await run(process.execPath, ['tools/build-web.mjs', '--outDir', output], { VITE_BASE_URL: '/', M3N_E2E_FIXTURES: '1' })
  }
  // One worker, fresh contexts; the 3 GB aggregate guard covers native caches.
  await run(process.execPath, [fileURLToPath(import.meta.resolve('@playwright/test/cli')), 'test',
    ...files.map(file => `tests/e2e/${file}`), '--workers=1'], env)
}
async function basicChecks() {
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
    // The source-only audio audit never reads package outputs. Run it while
    // packages build, before either main browser or unit worker starts.
    await parallel([basicChecks, () => npm('build:packages'), () => nodeTests([audioTool])])
    // Both test lanes start only after package outputs and static checks pass.
    const port = process.env.M3N_E2E_PORT ?? '4173'
    const output = `.tmp/playwright-dist-${port}`
    const files = e2eFiles()
    const tailFile = file => file === 'guide-example.spec.ts'
    // Build one immutable preview shared by the two serial E2E queues.
    const webReady = run(process.execPath, ['tools/build-web.mjs', '--outDir', output], { VITE_BASE_URL: '/', M3N_E2E_FIXTURES: '1' })
    await parallel([
      async () => {
        // Release the unit worker before type checking; its module transforms
        // otherwise compete with both the web build and initial browser loads.
        await unitChecks()
        await parallel([typecheck, async () => {
          await nodeTests(['tools/builtin-pdf-font.test.mjs'])
          await integrationChecks()
          await webReady
          await parallel([() => toolChecks(false), () => e2eChecks({
            files: files.filter(tailFile), port: Number(port) + 1, output, skipBuild: true,
          })])
        }])
      },
      async () => {
        await webReady
        await e2eChecks({ files: files.filter(file => !tailFile(file)), port, output, skipBuild: true })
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
  if ((performance.now() - started) / 1000 >= target) throw new Error(`[verify] ${mode} exceeded the ${target}s budget`)
  complete = true
} catch (error) {
  await runner.stop(error)
  console.error(error)
  process.exitCode = error.exitCode ?? 1
}
