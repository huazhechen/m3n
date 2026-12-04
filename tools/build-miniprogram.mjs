import { build } from 'esbuild'
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { parse } from 'acorn'
import rewritePattern from 'regexpu-core'

const root = resolve(import.meta.dirname, '..')
const source = resolve(root, 'miniprogram')
const output = resolve(source, 'dist')
rmSync(output, { recursive: true, force: true })
mkdirSync(output, { recursive: true })
for (const entry of ['app.js', 'app.json', 'app.wxss', 'pages', 'components', 'project.config.json', 'sitemap.json']) {
  cpSync(resolve(source, entry), resolve(output, entry), { recursive: true })
}
// Stamp the actual source revision into the native UI, including local edits.
const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
const dirty = Boolean(execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { cwd: root, encoding: 'utf8' }).trim())
mkdirSync(resolve(output, 'shared'), { recursive: true })
writeFileSync(resolve(output, 'shared/build-info.js'), 'module.exports = ' + JSON.stringify({ revision, hash: revision.slice(0, 8) + (dirty ? '+' : ''), dirty }) + '\n')
// Both the source project and the standalone output must open compiled files.
const projectConfig = JSON.parse(readFileSync(resolve(source, 'project.config.json'), 'utf8'))
writeFileSync(resolve(output, 'project.config.json'), JSON.stringify({ ...projectConfig, miniprogramRoot: './' }, null, 2) + '\n')
// Keep native page scripts compatible with the compiler when ES6 rewriting is disabled.
for (const file of readdirSync(output, { recursive: true })) {
  if (!file.endsWith('.js')) continue
  const path = resolve(output, file)
  await build({ entryPoints: [path], outfile: path + '.compiled', target: 'es2017', allowOverwrite: true })
  writeFileSync(path, readFileSync(path + '.compiled'))
  rmSync(path + '.compiled')
}
execFileSync(process.execPath, ['--import', 'tsx', resolve(root, 'tools/miniprogram-catalog.ts')], { cwd: root, stdio: 'inherit' })
const fontAssets = resolve(root, 'packages/numbered-notation/src/font-assets')
for (const [entry, target] of [['font-loading.ts', 'shared/fonts.js'], ['library.ts', 'shared/library.js'], ['score.ts', 'shared/score.js'], ['rendering.ts', 'pages/reader/rendering.js'], ['font-diagnostics.ts', 'pages/reader/font-diagnostics.js']]) {
  const result = await build({
    entryPoints: [resolve(source, entry)],
    outfile: resolve(output, target),
    bundle: true,
    platform: 'browser',
    format: 'cjs',
    target: 'es2017',
    supported: { bigint: true, 'regexp-unicode-property-escapes': true },
    write: false,
    minify: true,
    legalComments: 'none',
    inject: [resolve(source, 'platform-clock.ts')],
    plugins: [{
      name: 'mini-program-font-data',
      setup(api) {
        // One App-level font registry, shared by all reader page instances.
        api.onResolve({ filter: /^\.\/font-loading\.js$/ }, () => ({ path: '../../shared/fonts', external: true }))
        // Browser font URLs are only used by the browser platform. The native
        // adapter installs its TTFs inline and never invokes that loader.
        api.onLoad({ filter: /[/]font-resources\.js$/ }, ({ path }) => ({
          loader: 'js', contents: readFileSync(path, 'utf8').replace(
            /new URL\("(.+?\.ttf)", import\.meta\.url\)\.href/g, '"$1"'),
        }))
        api.onResolve({ filter: /^m3n-font:/ }, ({ path }) => ({
          path: resolve(fontAssets, path.slice('m3n-font:'.length)), namespace: 'm3n-font',
        }))
        api.onResolve({ filter: /^m3n-probe:/ }, ({ path }) => ({
          path: resolve(source, 'fixtures', path.slice('m3n-probe:'.length)), namespace: 'm3n-font',
        }))
        api.onLoad({ filter: /\.ttf$/, namespace: 'm3n-font' }, ({ path }) => {
          const bytes = readFileSync(path)
          let hash = 2166136261
          for (const byte of bytes) hash = Math.imul(hash ^ byte, 16777619) >>> 0
          return { loader: 'js', contents: `export const metadata = ${JSON.stringify({ bytes: bytes.length, fnv1a: hash.toString(16) })}; export default "data:font/truetype;charset=utf-8;base64,${bytes.toString('base64')}"` }
        })
      },
    }],
  })
  // Older Android JS engines reject Unicode property escapes at module load.
  // Expand the exact Unicode sets at build time, preserving lyric semantics.
  let code = result.outputFiles[0].text
  const edits = []
  function visit(node) {
    if (!node || typeof node !== 'object') return
    if (node.regex && /\\[pP]\{/.test(node.regex.pattern)) {
      const pattern = rewritePattern(node.regex.pattern, node.regex.flags, { unicodePropertyEscapes: 'transform', unicodeFlag: 'transform' })
      edits.push({ start: node.start, end: node.end, text: '/' + pattern + '/' + node.regex.flags.replace('u', '') })
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit)
      else if (value && typeof value === 'object') visit(value)
    }
  }
  visit(parse(code, { ecmaVersion: 'latest' }))
  for (const edit of edits.sort((a, b) => b.start - a.start)) code = code.slice(0, edit.start) + edit.text + code.slice(edit.end)
  mkdirSync(dirname(resolve(output, target)), { recursive: true })
  writeFileSync(resolve(output, target), code)
}
const licenseDirectory = resolve(output, 'licenses')
mkdirSync(licenseDirectory, { recursive: true })
for (const font of ['barlow', 'bravura']) {
  writeFileSync(resolve(licenseDirectory, `${font}.txt`), readFileSync(resolve(root, 'public/licenses', font, 'LICENSE.txt')))
}
const packageRoots = JSON.parse(readFileSync(resolve(output, 'app.json'), 'utf8')).subPackages.map(pkg => pkg.root + '/')
const sizes = new Map([['主包', 0], ...packageRoots.map(root => [root, 0])])
for (const file of readdirSync(output, { recursive: true })) {
  const stats = statSync(resolve(output, file))
  if (!stats.isFile()) continue
  const name = packageRoots.find(root => file.startsWith(root)) ?? '主包'
  sizes.set(name, sizes.get(name) + stats.size)
}
for (const [name, bytes] of sizes) {
  if (bytes > 2 * 1024 * 1024) throw new Error(`微信小程序${name}超过 2 MiB（${bytes} 字节）。`)
}
if ([...sizes.values()].reduce((sum, bytes) => sum + bytes, 0) > 20 * 1024 * 1024) throw new Error('微信小程序总大小超过 20 MiB。')
console.log('微信小程序已构建到 miniprogram/dist：' + [...sizes].map(([name, bytes]) => `${name} ${bytes} 字节`).join('，'))
