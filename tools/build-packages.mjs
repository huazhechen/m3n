import ts from 'typescript'
import { cpSync, rmSync, readdirSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { basename, dirname, join } from 'node:path'

// Force every project to build so verification never depends on an earlier run.
const started = performance.now()
const packages = ['notation', 'numbered-notation', 'score-core', 'score-renderer']
const emitOnly = process.argv.includes('--emit-only')
const verifyTypes = process.argv.includes('--verify-types')
if (verifyTypes && (emitOnly || process.argv.length !== 3)) throw new Error('--verify-types checks all projects')
const requested = process.argv.slice(2).filter(arg => arg !== '--emit-only' && arg !== '--verify-types')
if (requested.length > 1 || requested.length && !packages.includes(requested[0])) throw new Error('Expected one workspace package name')
const selected = requested.length ? packages.slice(0, packages.indexOf(requested[0]) + 1) : packages
const projects = selected.map(name => fileURLToPath(new URL(`../packages/${name}/tsconfig.json`, import.meta.url)))
const packageProjects = new Set(projects)
const report = ts.createDiagnosticReporter(ts.sys, true)
const parse = path => ts.getParsedCommandLineOfConfigFile(path, {}, {
  ...ts.sys, onUnRecoverableConfigFileDiagnostic: report,
})
const layouts = selected.map((name, index) => {
  const dir = dirname(projects[index])
  return { source: join(dir, 'src'), out: join(dir, 'dist'), config: projects[index] }
})
if (!verifyTypes) for (const { source, out } of layouts) {
  rmSync(out, { recursive: true, force: true })
  // Copy the shared web font, hand-authored ESM and declarations before dependent packages compile.
  for (const file of readdirSync(source, { recursive: true })) {
    if (basename(file) !== 'NotoSansSC-Regular.woff2' && !/\.(?:mjs|d\.mts)$/.test(file) && !(emitOnly && file.endsWith('.json'))) continue
    const target = join(out, file)
    mkdirSync(dirname(target), { recursive: true })
    cpSync(join(source, file), target)
  }
}
if (emitOnly) {
  // Runtime consumers need only JS. Use the same transform as Vite; the
  // full gate generates checked declarations once in its type-only lane.
  const { transformWithOxc } = await import('vite')
  for (const { source, out, config } of layouts) {
    const parsed = parse(config)
    if (!parsed || parsed.errors.length) {
      for (const error of parsed?.errors ?? []) report(error)
      process.exit(1)
    }
    for (const file of parsed.fileNames) {
      if (/\.d\.[cm]?ts$/.test(file)) continue
      const target = join(out, file.slice(source.length + 1).replace(/\.([cm]?)ts$/, '.$1js'))
      const { code, map } = await transformWithOxc(readFileSync(file, 'utf8'), file, {
        target: ts.ScriptTarget[parsed.options.target].toLowerCase(),
        sourcemap: true,
      })
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, code + `\n//# sourceMappingURL=${basename(target)}.map\n`)
      writeFileSync(target + '.map', JSON.stringify(map))
    }
  }
} else {
  // One compiler host retains parsed libraries across packages and app.
  const host = ts.createSolutionBuilderHost(ts.sys, undefined, report)
  if (verifyTypes) {
    projects.push(fileURLToPath(new URL('../tsconfig.json', import.meta.url)))
    host.getParsedCommandLine = path => {
      const config = parse(path)
      if (config && packageProjects.has(path)) {
        config.options.emitDeclarationOnly = true
        config.options.declarationMap = false
      }
      return config
    }
  }
  const status = ts.createSolutionBuilder(host, projects, { force: true }).build()
  if (status !== 0) process.exit(status)
}
if (!verifyTypes && selected.includes('numbered-notation')) cpSync(new URL('../packages/numbered-notation/src/font-assets/', import.meta.url),
  new URL('../packages/numbered-notation/dist/font-assets/', import.meta.url), { recursive: true })
console.log(`${verifyTypes ? 'Checked package and app types' : 'Built ' + selected.join(', ')} in ${((performance.now() - started) / 1000).toFixed(2)}s`)
