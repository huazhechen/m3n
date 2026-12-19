import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { availableParallelism } from 'node:os'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { sourceFiles, rendererFingerprint } from './score-artifacts.mjs'

const root = resolve(import.meta.dirname, '..')
const output = resolve(root, 'config/reader-layouts.json')
const fontsPath = resolve(root, 'packages/numbered-notation/src/font-assets')
const hash = value => createHash('sha256').update(value).digest('hex')

export function readerLayoutFingerprint() {
  return hash([rendererFingerprint(), hash(readFileSync(resolve(fontsPath, 'manifest.json')))].join('/'))
}

async function generate(files) {
  const { analyzeM3N } = await import('@m3n/notation')
  const { NumberedLayoutTask, NumberedTextMeasurementCache } = await import('@m3n/numbered-notation')
  const { prepareFontDesigns } = await import('../packages/numbered-notation/dist/font-design.js')
  const { LATIN_FONTS, BRAVURA_FONTS, CJK_FONT } = await import('../packages/numbered-notation/dist/font-resources.js')
  const { selectScoreLayout } = await import('../src/lib/select-score-layout.ts')
  const { readerLayoutKey } = await import('../src/lib/reader-layout-key.ts')
  const { scoreReadingLayout, scoreDisplaySpacing, widthCannotWin } = await import('@m3n/numbered-notation/layout')
  const { measureNumberedWidth } = await import('@m3n/numbered-notation/width-measurement')
  const { measureStaffWidth } = await import('@m3n/score-renderer/staff-measurement')
  const { prepareStaffLayout } = await import('@m3n/score-renderer/staff-layout')
  const { prepareStaffMeasurementTask } = await import('@m3n/score-renderer/staff')
  await prepareFontDesigns([...LATIN_FONTS, ...BRAVURA_FONTS, CJK_FONT].map(font => ({
    ...font, data: readFileSync(resolve(fontsPath, font.file)),
  })))
  for (const file of files) {
    const source = readFileSync(resolve(root, file), 'utf8')
    const { score, semantics } = analyzeM3N(source)
    const widths = {}
    for (const notation of ['movable', 'fixed', 'staff']) {
      const staff = notation === 'staff'
      const spacing = scoreDisplaySpacing(staff ? 'staff' : 'numbered', true)
      const settings = { ...spacing, semantics, systemCjk: false, measureNumbers: true }
      const notationAdapter = staff ? await staffAdapter(score, settings) : numberedAdapter(score, settings, notation === 'fixed')
      const geometryKeys = new Map()
      const adapter = { measure(width, policy, onPrepared) {
        let geometryKey = geometryKeys.get(width)
        if (!geometryKey) { geometryKey = {}; geometryKeys.set(width, geometryKey) }
        return notationAdapter.measure(width, { ...policy, geometryKey }, onPrepared)
      } }
      const comfortable = scoreReadingLayout(false)
      const compact = scoreReadingLayout(true)
      const { measurement } = await selectScoreLayout(adapter, undefined, comfortable)
      // A one-page winner in the common grid is still optimal when paper
      // costs increase. Discard the wider extension only if even its lowest
      // font cost exceeds that winner's entire cost.
      const wider = comfortable.widthRange.maximum + compact.widthRange.step
      const compactWidth = measurement.pageCount === 1 && widthCannotWin(wider, measurement, 1, compact.pageCostWeight, compact.fontCostRange)
        ? measurement.width : (await selectScoreLayout(adapter, undefined, compact)).width
      widths[notation] = [measurement.width, compactWidth]
    }
    parentPort.postMessage({ file, source: hash(source), key: hash(readerLayoutKey(score)), widths })
  }

  async function staffAdapter(score, settings) {
    const task = await prepareStaffMeasurementTask(score, settings)
    const adapter = { task, prepareLayout: prepareStaffLayout }
    return {
      measure: (width, candidatePolicy, onPrepared) => measureStaffWidth(score, width, settings, undefined, { ...adapter, candidatePolicy, onPrepared }),
    }
  }

  function numberedAdapter(score, settings, fixedDo) {
    const display = { ...settings, pageMargin: 0, fixedDo,
      layoutTask: new NumberedLayoutTask(), textMeasurementCache: new NumberedTextMeasurementCache() }
    return {
      measure: (width, candidatePolicy, onPrepared) => measureNumberedWidth(score, width, { settings: display, candidatePolicy, onPrepared }).candidate,
    }
  }
}

async function prepareReaderLayouts(check) {
  const fingerprint = readerLayoutFingerprint()
  let previous
  try { previous = JSON.parse(readFileSync(output, 'utf8')) } catch { /* Rebuild a missing cache. */ }
  const files = sourceFiles()
  const current = previous?.fingerprint === fingerprint ? previous.files : {}
  const pending = files.filter(file => current[file]?.source !== hash(readFileSync(resolve(root, file))))
  if (!pending.length && Object.keys(current).length === files.length) return
  if (check) throw new Error('阅读器版宽已过期，请运行 npm run prepare:scores。')
  const entries = new Map(Object.entries(current))
  const count = Math.min(availableParallelism(), 8, pending.length)
  const queues = Array.from({ length: count }, () => ({ files: [], bytes: 0 }))
  const jobs = pending.map(file => ({ file, bytes: readFileSync(resolve(root, file)).length }))
    .sort((a, b) => b.bytes - a.bytes)
  for (const job of jobs) {
    const queue = queues.reduce((a, b) => a.bytes <= b.bytes ? a : b)
    queue.files.push(job.file)
    queue.bytes += job.bytes
  }
  console.log(`Preparing exact reader layouts for ${pending.length} scores.`)
  if (count) execFileSync(process.execPath, ['tools/build-packages.mjs', '--emit-only'], { cwd: root, stdio: 'inherit' })
  await Promise.all(Array.from({ length: count }, (_, index) => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: queues[index].files })
    worker.on('message', ({ file, ...entry }) => { entries.set(file, entry) })
    worker.on('error', reject)
    worker.on('exit', code => code === 0 ? resolve() : reject(new Error(`Reader layout worker exited with code ${code}`)))
  })))
  if (fingerprint !== readerLayoutFingerprint()) throw new Error('排版依赖在生成期间发生变化，请重新运行。')
  const data = Object.fromEntries(files.map(file => {
    const entry = entries.get(file) ?? current[file]
    if (entry?.source !== hash(readFileSync(resolve(root, file)))) throw new Error(`谱源在生成期间发生变化：${file}`)
    return [file, entry]
  }))
  const text = Object.entries(data).map(([file, entry]) => `    ${JSON.stringify(file)}: ${JSON.stringify(entry)}`).join(',\n')
  writeFileSync(output + '.tmp', `{\n  "fingerprint": "${fingerprint}",\n  "files": {\n${text}\n  }\n}\n`)
  renameSync(output + '.tmp', output)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (isMainThread) await prepareReaderLayouts(process.argv.includes('--check'))
  else await generate(workerData)
}
