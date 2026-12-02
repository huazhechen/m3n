import ts from 'typescript'
import { cpSync, rmSync, readdirSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

// One compiler host retains parsed library files across these serial builds.
// Force every project to emit so verification never depends on a prior build.
const started = performance.now()
const packages = ['notation', 'numbered-notation', 'score-renderer']
const emitOnly = process.argv.includes('--emit-only')
const requested = process.argv.slice(2).filter(arg => arg !== '--emit-only')
if (requested.length > 1 || requested.length && !packages.includes(requested[0])) throw new Error('Expected one workspace package name')
const selected = requested.length ? packages.slice(0, packages.indexOf(requested[0]) + 1) : packages
for (const name of selected) rmSync(new URL(`../packages/${name}/dist/`, import.meta.url), { recursive: true, force: true })
// Copy ESM modules and their declarations before dependent packages compile.
for (const name of selected) {
  const source = fileURLToPath(new URL(`../packages/${name}/src/`, import.meta.url))
  const output = fileURLToPath(new URL(`../packages/${name}/dist/`, import.meta.url))
  for (const file of readdirSync(source, { recursive: true })) {
    if (!/\.(?:mjs|d\.mts)$/.test(file)) continue
    const target = join(output, file)
    mkdirSync(dirname(target), { recursive: true })
    cpSync(join(source, file), target)
  }
}
const projects = selected.map(name =>
  fileURLToPath(new URL(`../packages/${name}/tsconfig.json`, import.meta.url)))
const host = ts.createSolutionBuilderHost(ts.sys, undefined, ts.createDiagnosticReporter(ts.sys, true))
const status = ts.createSolutionBuilder(host, projects, { force: true, noCheck: emitOnly }).build()
if (status !== 0) process.exit(status)
if (selected.includes('numbered-notation')) cpSync(new URL('../packages/numbered-notation/src/font-assets/', import.meta.url),
  new URL('../packages/numbered-notation/dist/font-assets/', import.meta.url), { recursive: true })
console.log(`Built ${selected.join(', ')} in ${((performance.now() - started) / 1000).toFixed(2)}s`)
