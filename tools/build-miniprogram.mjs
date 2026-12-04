import { build } from 'esbuild'
import { buildMiniAudio } from './miniprogram-audio.mjs'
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
execFileSync(process.execPath, ['--import', 'tsx', resolve(root, 'tools/miniprogram-icons.tsx')], { cwd: root, stdio: 'inherit', env: { ...process.env, TSX_TSCONFIG_PATH: resolve(root, 'tsconfig.app.json') } })
const audioManifest = buildMiniAudio(root, output)
const fontAssets = resolve(root, 'packages/numbered-notation/src/font-assets')
for (const [entry, target] of [['font-loading.ts', 'shared/fonts.js'], ['harmonica-diagram.ts', 'shared/scales.js'], ['library.ts', 'shared/library.js'], ['score.ts', 'shared/score.js'], ['rendering.ts', 'pages/reader/rendering.js'], ['reader-settings.ts', 'shared/reader-settings.js'], ['runtime.ts', 'shared/runtime.js']]) {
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
      name: 'mini-program-sf3-audio',
      setup(api) {
        api.onResolve({ filter: /^m3n-mini-audio$/ }, () => ({ path: 'assets', namespace: 'mini-audio' }))
        api.onLoad({ filter: /.*/, namespace: 'mini-audio' }, () => ({
          loader: 'js', contents: `export const manifest = ${JSON.stringify(audioManifest)};`,
        }))
        api.onLoad({ filter: /[/]spessasynth_core[/]dist[/]index\.js$/ }, ({ path }) => {
          let source = readFileSync(path, 'utf8')
          const start = source.indexOf('//#region src/externals/stbvorbis_sync/stbvorbis_sync.min.js')
          const end = source.indexOf('//#region src/externals/stbvorbis_sync/stbvorbis_wrapper.ts', start)
          if (start < 0 || end < start) throw new Error('SpessaSynth 解码器结构已变更，请检查 WXWebAssembly 适配。')
          let decoder = source.slice(start, end)
          const binary = /Uint8Array\.from\(atob\("([A-Za-z0-9+/=]+)"\), function\(A\) \{\s*return A\.charCodeAt\(0\);\s*\}\)/
          const match = decoder.match(binary)
          if (!match) throw new Error('SpessaSynth Vorbis WASM 未找到。')
          mkdirSync(resolve(output, 'shared'), { recursive: true })
          writeFileSync(resolve(output, 'shared/vorbis.wasm'), Buffer.from(match[1], 'base64'))
          // WeChat accepts a code-package path, while the browser accepts bytes.
          decoder = decoder.replace(binary, 'new Uint8Array(0)')
          const replace = (before, after) => {
            if (!decoder.includes(before)) throw new Error('SpessaSynth Vorbis 初始化结构已变更。')
            decoder = decoder.replace(before, after)
          }
          replace('let isReady = !1, readySolver;', 'let isReady = !1, readySolver, readyReject;')
          replace('new Promise((A) => readySolver = A);', `new Promise((resolve, reject) => { readySolver = resolve; readyReject = reject; });
            stbvorbis.isInitialized.catch(() => {});`)
          replace('(function() {', '(function() { try {')
          const close = decoder.lastIndexOf('})();')
          decoder = decoder.slice(0, close) + '} catch (error) { readyReject(error); }' + decoder.slice(close)
          decoder = decoder.replace(/\bWebAssembly\b/g, 'WXWebAssembly')
          replace('WXWebAssembly.instantiate(A, E)', 'WXWebAssembly.instantiate("shared/vorbis.wasm", E)')
          replace('H("failed to asynchronously prepare wasm: " + A), IE(A);',
            'readyReject(new Error("音频解码器加载失败，请重新进入小程序。", { cause: A }));')
          source = source.slice(0, start) + decoder + source.slice(end)
          // Core logs readiness with a second promise. Handle decoder failures there too.
          const logReady = /this\.processorInitialized\.then\(\(\) => \{\s*SpessaLog\.info\([^\n]+\);\s*\}\);/
          if (!logReady.test(source)) throw new Error('SpessaSynth 就绪回调结构已变更。')
          source = source.replace(logReady, text => text.replace('});', '}, () => {});'))
          return { loader: 'js', contents: source }
        })
      },
    }, {
      name: 'mini-program-font-data',
      setup(api) {
        // One App-level font registry, shared by all reader page instances.
        api.onResolve({ filter: /^\.\/font-loading\.js$/ }, () => ({ path: '../../shared/fonts', external: true }))
        // Browser font URLs are only used by the browser platform. The native
        // adapter registers first-party HTTPS fonts and never invokes that loader.
        api.onLoad({ filter: /[/]font-resources\.js$/ }, ({ path }) => ({
          loader: 'js', contents: readFileSync(path, 'utf8').replace(
            /new URL\("(.+?\.ttf)", import\.meta\.url\)\.href/g, '"$1"'),
        }))
        api.onResolve({ filter: /^m3n-font:/ }, ({ path }) => ({
          path: resolve(fontAssets, path.slice('m3n-font:'.length)), namespace: 'm3n-font',
        }))
        api.onLoad({ filter: /\.ttf$/, namespace: 'm3n-font' }, ({ path }) => {
          const bytes = readFileSync(path)
          let hash = 2166136261
          for (const byte of bytes) hash = Math.imul(hash ^ byte, 16777619) >>> 0
          return { loader: 'js', contents: `export const metadata = ${JSON.stringify({ bytes: bytes.length, fnv1a: hash.toString(16) })}` }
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
for (const [name, path] of [['spessasynth', 'node_modules/spessasynth_core/LICENSE'], ['fluidr3', 'public/licenses/fluidr3/LICENSE.txt']]) {
  writeFileSync(resolve(licenseDirectory, `${name}.txt`), readFileSync(resolve(root, path)))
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
