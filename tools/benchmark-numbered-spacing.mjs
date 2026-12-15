import { readingAuditScenarios, summarizeReadingAudit, summarizeAggregationAudit } from './lib/reading-audit-policy.mjs'
import { chromiumLaunchOptions } from './lib/chromium-options.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { resolve, join, dirname } from 'node:path'
import { createHash } from 'node:crypto'
import { chromium } from '@playwright/test'

const batchStarted = performance.now()
const root = resolve(import.meta.dirname, '..')
const staffMode = process.argv.includes('--staff')
const argument = name => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3)
const readerMode = argument('reader-mode') ?? 'generic'
const readerMatrix = process.argv.includes('--reader-matrix')
const compareAggregation = process.argv.includes('--compare-aggregation')
const neighboringRows = !compareAggregation && !process.argv.includes('--no-neighbor-rows')
if (compareAggregation && ((!readerMatrix && readerMode === 'generic') || process.argv.includes('--audit')))
  throw new Error('Aggregation comparison requires a reader mode or matrix and cannot perform an ink audit')
const scenarios = readingAuditScenarios({ staff: staffMode, mode: readerMode, matrix: readerMatrix })
if ((readerMatrix || readerMode !== 'generic') && process.argv.includes('--check') && !argument('baseline'))
  throw new Error('Reader audits require an explicit matching --baseline with --check')
const sourceRoot = resolve(argument('source-root') ?? join(root, 'src'))
const fontRoot = join(root, 'packages/numbered-notation/src/font-assets')
const output = resolve(argument('output') ?? '.tmp/numbered-spacing/report.json')
const baselinePath = argument('baseline') ?? (process.argv.includes('--check') ? join(root, staffMode ? 'config/staff-spacing-baseline.json' : 'config/numbered-spacing-baseline.json') : undefined)
const baseline = baselinePath ? JSON.parse(readFileSync(baselinePath, 'utf8')) : undefined
const bundle = join(dirname(output), 'bundle'), origin = 'http://numbered-spacing.local'
mkdirSync(bundle, { recursive: true })
writeFileSync(join(bundle, 'entry.ts'), compareAggregation
  ? `export {initialize,search} from ${JSON.stringify(join(root, 'tools/reading-aggregation-layout.mjs'))};\n`
  : readerMatrix
  ? `import {initialize,search as numbered} from ${JSON.stringify(join(root, 'tools/numbered-spacing-layout.mjs'))};\nimport {searchSpacing as staff} from ${JSON.stringify(join(root, 'tools/staff-width-layout.mjs'))};\nexport {initialize};export const search=(source,audit,prune,mode,notation,neighbors)=>(notation==='staff'?staff:numbered)(source,audit,prune,mode,neighbors);\n`
  : staffMode
  ? `import {initialize,searchSpacing as staff} from ${JSON.stringify(join(root, 'tools/staff-width-layout.mjs'))};export {initialize};export const search=(source,audit,prune,mode,_notation,neighbors)=>staff(source,audit,prune,mode,neighbors);\n`
  : `import {initialize,search as numbered} from ${JSON.stringify(join(root, 'tools/numbered-spacing-layout.mjs'))};export {initialize};export const search=(source,audit,prune,mode,_notation,neighbors)=>numbered(source,audit,prune,mode,neighbors);\n`)
// Package exports resolve dist/. Always rebuild before bundling so a source
// change cannot silently benchmark an outdated implementation.
execFileSync('npm', ['run', 'build:packages'], { cwd: root, stdio: 'inherit' })
const bundleFlags = ['--minify'].filter(flag => process.argv.includes(flag))
execFileSync(process.execPath, [join(root, 'tools/build-numbered-audit-bundle.mjs'), bundle, ...bundleFlags], { stdio: 'inherit' })
const scores = ['scores', 'works', 'examples'].flatMap(scope => readdirSync(join(sourceRoot, scope))
  .filter(file => file.endsWith('.m3n')).sort().map(file => `${scope}/${file}`))
  .filter(file => !argument('score') || file.includes(argument('score')))
assert(scores.length, 'No scores selected')
const rendererHash = createHash('sha256').update(readFileSync(join(bundle, 'bundle/bundle.js'))).digest('hex')
const auditLayout = process.argv.includes('--audit')
const prune = !compareAggregation && !auditLayout && !process.argv.includes('--no-prune')
const coldEachScore=process.argv.includes('--cold-each-score')
const warmupIterations = Number(argument('warmup') ?? 0)
assert(Number.isInteger(warmupIterations) && warmupIterations >= 0 && warmupIterations <= 10, 'Invalid warmup count')
assert(!coldEachScore || !warmupIterations,'Cold-per-score audit cannot warm up scores')
const diagnosticProfiles = ['cpu', 'heap'].filter(kind => argument(`${kind}-profile`))
const checkpoint = process.argv.includes('--resume') && existsSync(output) ? JSON.parse(readFileSync(output, 'utf8')) : undefined
if (checkpoint) {
  assert.deepEqual(checkpoint.diagnosticProfiles ?? [], diagnosticProfiles, 'Cannot resume with different profiling')
  assert.equal(checkpoint.profileScore, argument('profile-score'), 'Cannot resume with a different profiling score')
  assert.equal(checkpoint.notation ?? 'numbered', readerMatrix ? 'both' : staffMode ? 'staff' : 'numbered', 'Cannot resume with a different notation')
  assert.equal(checkpoint.readerMode ?? 'generic', readerMatrix ? 'both' : readerMode, 'Cannot resume with a different reader mode')
  assert.equal(checkpoint.sourceRoot, sourceRoot, 'Cannot resume against a different source root')
  assert.equal(checkpoint.rendererHash, rendererHash, 'Cannot resume after changing the renderer')
  assert.equal(checkpoint.auditLayout, auditLayout, 'Cannot resume with a different ink audit setting')
  assert.equal(checkpoint.prune, prune, 'Cannot resume with a different pruning setting')
  assert.equal(Boolean(checkpoint.neighboringRows), neighboringRows, 'Cannot resume with a different row proposal policy')
  assert.equal(Boolean(checkpoint.compareAggregation), compareAggregation, 'Cannot resume with different aggregation objectives')
  assert.equal(checkpoint.warmupIterations ?? 0, warmupIterations, 'Cannot resume with a different warmup count')
  assert.equal(Boolean(checkpoint.coldEachScore),coldEachScore,'Cannot resume with a different browser reuse policy')
  assert.equal(Boolean(checkpoint.detailedTimings), auditLayout || process.argv.includes('--detailed-timings'), 'Cannot resume with different timing collection')
  assert.equal(checkpoint.baselineRevision, baseline?.revision, 'Cannot resume against a different baseline')
}
const sourceRevision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: sourceRoot, encoding: 'utf8' }).trim()
if (baseline) {
  assert.equal(baseline.notation ?? 'numbered', readerMatrix ? 'both' : staffMode ? 'staff' : 'numbered', 'Baseline notation mismatch')
  assert.equal(baseline.readerMode ?? 'generic', readerMatrix ? 'both' : readerMode, 'Baseline reader mode mismatch')
  assert.equal(Boolean(baseline.compareAggregation), compareAggregation, 'Baseline aggregation objective mismatch')
}
const report = { notation: readerMatrix ? 'both' : staffMode ? 'staff' : 'numbered', readerMode: readerMatrix ? 'both' : readerMode, sourceRoot, sourceRevision, rendererHash, auditLayout, prune, neighboringRows, baselineRevision: baseline?.revision, complete: false, revision: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(), entries: checkpoint?.entries ?? [] }
if (compareAggregation) report.compareAggregation = true
if (diagnosticProfiles.length) report.diagnosticProfiles = diagnosticProfiles
if (argument('profile-score')) report.profileScore = argument('profile-score')
report.bundleFlags = bundleFlags
report.detailedTimings = auditLayout || process.argv.includes('--detailed-timings')
if(coldEachScore)report.coldEachScore=true
report.browserReuse=coldEachScore ? 'fresh-browser-per-score' : 'single-page-shared-fonts'
report.textMetricScope=readerMatrix || readerMode !== 'generic' ? 'per-score' : 'shared-batch'
report.fontPreparationMs=checkpoint?.fontPreparationMs ?? 0
if (warmupIterations) report.warmupIterations = warmupIterations
const save = () => { writeFileSync(output + '.tmp', JSON.stringify(report, null, 2) + '\n'); renameSync(output + '.tmp', output) }
report.fontRoot = fontRoot
report.fontHashes = readdirSync(fontRoot).filter(file => file.endsWith('.woff2')).sort()
  .map(file => ({ file, sha256: createHash('sha256').update(readFileSync(join(fontRoot, file))).digest('hex') }))
if(checkpoint)assert.deepEqual(checkpoint.fontHashes,report.fontHashes,'Cannot resume with different font inputs')
// Fontconfig identifies the host fallback when available; other hosts retain
// the browser/system-font path and record that this optional probe is absent.
try {
  const [path, face] = execFileSync('fc-match', ['-f', '%{file}\n%{index}\n', 'sans-serif:lang=zh-cn'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trimEnd().split('\n')
  report.fontconfigCjkFallback = { path, face, sha256: createHash('sha256').update(readFileSync(path)).digest('hex') }
} catch { report.fontconfigCjkFallback = null }
if(checkpoint && 'fontconfigCjkFallback' in checkpoint)assert.deepEqual(checkpoint.fontconfigCjkFallback, report.fontconfigCjkFallback, 'Cannot resume with a different CJK fallback')
let browser, page, latestFontPreparationMs
const openBrowser=async()=>{
  browser = await chromium.launch(chromiumLaunchOptions({ exposeGc: true }))
  page = await browser.newPage(readerMatrix || readerMode !== 'generic'
    ? { viewport: { width: 744, height: 1133 }, deviceScaleFactor: 2 } : undefined)
  report.browser = { chromium: browser.version(), platform: process.platform, viewport: page.viewportSize(),
    deviceScaleFactor: await page.evaluate(() => devicePixelRatio), systemCjk: false }
  if (process.argv.includes('--trace-widths')) page.on('console', message => console.log(message.text()))
  await page.route(`${origin}/**`, route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><meta charset="utf-8"><html style="font-synthesis:none"><body></body></html>' })
    return route.fulfill({ path: join(bundle, 'bundle/bundle.js'), contentType: 'application/javascript; charset=utf-8' })
  })
  await page.goto(origin)
  await page.addScriptTag({ url: `${origin}/bundle.js` })
  const fontStarted = performance.now()
  await page.evaluate(() => m3n.initialize())
  latestFontPreparationMs = performance.now() - fontStarted
  report.fontPreparationMs=(report.fontPreparationMs ?? 0)+latestFontPreparationMs
  await page.evaluate(enabled => { globalThis.__m3nTraceWidths = enabled }, process.argv.includes('--trace-widths'))
  await page.evaluate(enabled => { globalThis.__m3nDetailedLayoutTimings = enabled }, process.argv.includes('--detailed-timings'))
}
try {
  for (const { notation, readerMode: mode } of scenarios) for (const file of scores) {
    const source = readFileSync(join(sourceRoot, file), 'utf8')
    const sourceHash = createHash('sha256').update(source).digest('hex')
    const saved = report.entries.find(entry => entry.file === file && (entry.notation ?? report.notation) === notation && (entry.readerMode ?? report.readerMode) === mode)
    if (saved) { assert.equal(saved.sourceHash, sourceHash, `Source changed since checkpoint: ${file}`); continue }
    if(!page || coldEachScore){await browser?.close();await openBrowser()}
    for (let iteration = 0; iteration < warmupIterations; iteration++) {
      await page.evaluate(async ({ source, prune, mode, notation, neighboringRows }) => {
        await m3n.search(source, false, prune, mode, notation, neighboringRows)
        if (typeof globalThis.gc === 'function') globalThis.gc()
      }, { source, prune, mode, notation, neighboringRows })
    }
    const profileSelected = !argument('profile-score') || file.includes(argument('profile-score'))
    const cpuProfile = profileSelected && argument('cpu-profile'), heapProfile = profileSelected && argument('heap-profile')
    const profiler = cpuProfile || heapProfile ? await page.context().newCDPSession(page) : undefined
    if (cpuProfile) { await profiler.send('Profiler.enable'); await profiler.send('Profiler.start') }
    if (heapProfile) await profiler.send('HeapProfiler.startSampling', { samplingInterval: 32768,
      includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true })
    const result = await page.evaluate(({ source, audit, prune, mode, notation, neighboringRows }) => m3n.search(source, audit, prune, mode, notation, neighboringRows), { source, audit: auditLayout, prune, mode, notation, neighboringRows })
    if (cpuProfile) {
      const { profile } = await profiler.send('Profiler.stop')
      writeFileSync(resolve(cpuProfile), JSON.stringify(profile))
    }
    if (heapProfile) {
      const { profile } = await profiler.send('HeapProfiler.stopSampling')
      writeFileSync(resolve(heapProfile), JSON.stringify(profile))
    }
    await profiler?.detach()
    const previous = baseline?.entries.find(entry => entry.file === file && (entry.notation ?? baseline.notation) === notation && (entry.readerMode ?? baseline.readerMode ?? 'generic') === mode)
    if (baseline) assert(previous && previous.sourceHash === sourceHash, `Baseline/source mismatch: ${file}`)
    const entry = { file, notation, readerMode: mode, sourceHash, ...result, ...(coldEachScore ? {fontPreparationMs:latestFontPreparationMs} : {}), ...(previous ? { widthDelta: result.width - previous.width, pageDelta: result.pages - previous.pages } : {}) }
    report.entries.push(entry)
    save()
    console.log(`${report.entries.length}/${scores.length * scenarios.length} ${notation}/${mode} ${file}: ${result.width}px / ${result.pages}p${previous ? ` (${entry.widthDelta >= 0 ? '+' : ''}${entry.widthDelta}px, ${entry.pageDelta}p)` : ''}`)
    // Release per-score layout graphs while preserving font and metric caches.
    await page.evaluate(() => { if (typeof globalThis.gc === 'function') globalThis.gc() })
  }
} finally { await browser?.close() }
report.batchMs = performance.now() - batchStarted
report.searchMs = report.entries.reduce((sum, entry) => sum + entry.searchMs, 0)
report.complete = true
report.readingSummary = summarizeReadingAudit(report.entries)
if (compareAggregation) report.aggregationSummary = summarizeAggregationAudit(report.entries)
save()
if (baseline) {
  report.summary = { scores: report.entries.length,
    samePages: report.entries.filter(e => e.pageDelta === 0).length,
    sameWidth: report.entries.filter(e => e.widthDelta === 0).length,
    withinOneWidthLevel: report.entries.filter(e => Math.abs(e.widthDelta) <= 24).length,
    maxWidthDelta: Math.max(...report.entries.map(e => Math.abs(e.widthDelta))),
    outside: report.entries.reduce((n, e) => n + e.outside.length, 0),
    overlaps: report.entries.reduce((n, e) => n + e.overlaps.length, 0) }
  save()
  console.log(JSON.stringify(report.summary))
  if (process.argv.includes('--check')) {
    assert.equal(report.summary.samePages, report.summary.scores, 'Numbered optimal page counts changed')
    assert(report.summary.withinOneWidthLevel / report.summary.scores >= .95, 'Over 5% of numbered optimal widths moved more than 24px')
    assert(report.summary.maxWidthDelta <= 48, 'A numbered optimal width moved more than 48px')
    assert.equal(report.summary.outside + report.summary.overlaps, 0, 'Layout ink audit failed')
  }
}
