import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { validateScoreFonts } from './library-bundles.ts'

const root = resolve(import.meta.dirname, '..')
const recordPath = join(root, 'config/score-artifacts.json')
const assetPath = join(root, 'packages/numbered-notation/src/font-assets')
const fontManifestFile = 'packages/numbered-notation/src/font-resources.ts'
const hash = value => createHash('sha256').update(value).digest('hex')
const read = file => readFileSync(join(root, file))
const filesBelow = directory => readdirSync(join(root, directory), { recursive: true }).map(file => `${directory}/${file.replaceAll('\\', '/')}`)

export function sourceFiles() {
  return ['src/scores', 'src/works', 'src/examples'].flatMap(filesBelow).filter(file => file.endsWith('.m3n')).sort()
}

export function rendererInputs() {
  const inputs = ['packages/notation/src', 'packages/numbered-notation/src', 'packages/score-renderer/src/staff'].flatMap(filesBelow)
    .filter(file => /\.(ts|mts|mjs|json)$/.test(file) && !file.endsWith('.test.ts') && !file.endsWith('/font-resources.ts') && !file.endsWith('/font-assets/manifest.json'))
  inputs.push('tools/fonts/NotoSansCJKsc-Regular.otf', 'tools/scorebook-layout.mjs', 'tools/prepare-score-fonts.py', 'tools/prepare-staff-glyphs.py')
  for (const file of readdirSync(assetPath).filter(file => /^(Barlow|Bravura)/.test(file))) inputs.push(`packages/numbered-notation/src/font-assets/${file}`)
  inputs.push('config/scorebook/editorial-plan.json', 'src/lib/render-score.ts', 'src/lib/score-fonts.ts')
  inputs.push('src/lib/select-score-layout.ts', 'src/lib/reader-layout-key.ts', 'tools/prepare-reader-layouts.mjs')
  return [...new Set(inputs)].sort()
}

export function rendererFingerprint() {
  const digest = createHash('sha256')
  for (const file of rendererInputs()) digest.update(file).update(read(file))
  return digest.digest('hex')
}

function previousRecord() {
  return existsSync(recordPath) ? JSON.parse(readFileSync(recordPath, 'utf8')) : { entries: {} }
}

export function staleScores() {
  const previous = previousRecord(), fingerprint = rendererFingerprint()
  const stale = sourceFiles().filter(file => {
    const entry = previous.entries[file]
    return previous.rendererSha256 !== fingerprint || previous.fontManifestSha256 !== hash(read(fontManifestFile)) || !entry || entry.sourceSha256 !== hash(read(file))
  })
  const deleted = Object.keys(previous.entries).filter(file => !existsSync(join(root, file)))
  return { previous, fingerprint, stale, deleted }
}

function python() {
  for (const command of [process.env.M3N_FONT_PYTHON, join(root, '.tmp/font-subset-env/bin/python'), 'python3'].filter(Boolean)) {
    try { execFileSync(command, ['-c', 'import fontTools, brotli; assert fontTools.__version__ == "4.68.0" and brotli.__version__ == "1.2.1"'], { stdio: 'ignore' }); return command } catch { /* Try the next installed interpreter. */ }
  }
  throw new Error('字体生成需要 fonttools==4.68.0 和 brotli==1.2.1。创建 .tmp/font-subset-env 并安装，或设置 M3N_FONT_PYTHON。')
}

export function assertFullyStaged(files, cwd = root) {
  const dirty = new Set(execFileSync('git', ['diff', '--name-only', '-z'], { cwd }).toString().split('\0'))
  for (const file of execFileSync('git', ['ls-files', '--others', '--exclude-standard', '-z'], { cwd }).toString().split('\0')) dirty.add(file)
  const partial = files.filter(file => dirty.has(file))
  if (partial.length) throw new Error(`这些排版输入含未暂存改动，请先完整暂存再提交：\n${partial.join('\n')}`)
}

function stageArtifacts() {
  execFileSync('git', ['add', '--', 'config/score-artifacts.json', fontManifestFile,
    'config/reader-layouts.json',
    'packages/score-renderer/src/staff/staff-glyphs.json', 'packages/numbered-notation/src/font-assets',
    'packages/numbered-notation/src/display-font-data.ts'], { cwd: root, stdio: 'inherit' })
}

function readerLayouts(check) {
  const args = ['--import', 'tsx', 'tools/prepare-reader-layouts.mjs']
  if (check) args.push('--check')
  execFileSync(process.execPath, args, { cwd: root, stdio: 'inherit' })
}

export async function prepareScoreArtifacts({ check = false, staged = false, force = false } = {}) {
  if (staged) assertFullyStaged([...sourceFiles(), ...rendererInputs()])
  const { previous, stale: outdated, deleted } = staleScores()
  const stale = force ? sourceFiles() : outdated
  if (check) {
    assert(!stale.length && !deleted.length, `乐谱生成结果过期，请运行 npm run prepare:scores：\n${[...stale, ...deleted].join('\n')}`)
    await validateScoreFonts()
    readerLayouts(true)
    console.log('Shared fonts match every score.')
    return
  }
  if (!stale.length && !deleted.length) {
    try { await validateScoreFonts() }
    catch {
      // Regenerate the record too, even when only an auxiliary asset is stale.
      return prepareScoreArtifacts({ staged, force: true })
    }
    readerLayouts(false)
    if (staged) stageArtifacts()
    console.log('Score artifacts are current.'); return
  }
  if (staged) assertFullyStaged([...stale, ...deleted])
  const interpreter = python()
  console.log(`Preparing shared fonts for ${stale.length} changed scores.`)
  // Every score contributes to the shared character set, even a previously clean one.
  const snapshots = sourceFiles().map(file => [file, hash(read(file))])
  execFileSync(interpreter, ['tools/prepare-score-fonts.py'], { cwd: root, stdio: 'inherit' })
  execFileSync(interpreter, ['tools/prepare-staff-glyphs.py'], { cwd: root, stdio: 'inherit' })
  // Reject score edits made while shared fonts were generated.
  assert.deepEqual(sourceFiles().map(file => [file, hash(read(file))]), snapshots, '乐谱在字体生成期间发生变化，请重新运行。')
  const preparedFingerprint = rendererFingerprint()
  const entries = { ...previous.entries }
  for (const file of deleted) delete entries[file]
  for (const file of sourceFiles()) {
    entries[file] = { sourceSha256: hash(read(file)) }
  }
  assert.equal(preparedFingerprint, rendererFingerprint(), 'Renderer changed while preparing score artifacts; rerun the command.')
  const output = JSON.stringify({ version: 1, staffGeneration: 'deferred', rendererSha256: preparedFingerprint, fontManifestSha256: hash(read(fontManifestFile)), entries }, null, 2) + '\n'
  writeFileSync(recordPath + '.tmp', output); renameSync(recordPath + '.tmp', recordPath)
  assert.equal(preparedFingerprint, rendererFingerprint(), 'Renderer changed while preparing score artifacts; rerun the command.')
  readerLayouts(false)
  if (staged) stageArtifacts()
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check')
  const lock = join(root, '.tmp/score-artifacts/generation.lock')
  let locked = false
  try {
    if (!check) {
      mkdirSync(join(root, '.tmp/score-artifacts'), { recursive: true })
      if (existsSync(lock)) {
        const pid = Number(readFileSync(lock, 'utf8'))
        let alive = false
        if (pid > 0) try { process.kill(pid, 0); alive = true } catch { /* Previous generation ended. */ }
        assert(!alive, `Another score generation is running (PID ${pid}).`)
        unlinkSync(lock)
      }
      writeFileSync(lock, String(process.pid), { flag: 'wx' }); locked = true
    }
    await prepareScoreArtifacts({ check, staged: process.argv.includes('--staged') })
  } catch (error) { console.error(error.message); process.exitCode = 1 }
  finally { if (locked) unlinkSync(lock) }
}
