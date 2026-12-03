import { build } from 'esbuild'
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const source = resolve(root, 'miniprogram')
const output = resolve(source, 'dist')
rmSync(output, { recursive: true, force: true })
mkdirSync(output, { recursive: true })
for (const entry of ['app.js', 'app.json', 'pages', 'components', 'project.config.json', 'sitemap.json']) {
  cpSync(resolve(source, entry), resolve(output, entry), { recursive: true })
}
const fontAssets = resolve(root, 'packages/numbered-notation/src/font-assets')
await build({
  entryPoints: [resolve(source, 'runtime.ts')],
  outfile: resolve(output, 'shared/runtime.js'),
  bundle: true,
  platform: 'browser',
  format: 'cjs',
  target: 'es2020',
  minify: true,
  legalComments: 'none',
  inject: [resolve(source, 'platform-clock.ts')],
  plugins: [{
    name: 'mini-program-font-data',
    setup(api) {
      // Browser font URLs are only used by the browser platform. The native
      // adapter installs its TTFs inline and never invokes that loader.
      api.onLoad({ filter: /[/]font-resources\.js$/ }, ({ path }) => ({
        loader: 'js', contents: readFileSync(path, 'utf8').replace(
          /new URL\("(.+?\.ttf)", import\.meta\.url\)\.href/g, '"$1"'),
      }))
      api.onResolve({ filter: /^m3n-font:/ }, ({ path }) => ({
        path: resolve(fontAssets, path.slice('m3n-font:'.length)), namespace: 'm3n-font',
      }))
      api.onLoad({ filter: /\.ttf$/, namespace: 'm3n-font' }, ({ path }) => ({
        loader: 'js', contents: `export default "data:font/ttf;base64,${readFileSync(path).toString('base64')}"`,
      }))
    },
  }],
})
const licenseDirectory = resolve(output, 'licenses')
mkdirSync(licenseDirectory, { recursive: true })
for (const font of ['barlow', 'bravura']) {
  writeFileSync(resolve(licenseDirectory, `${font}.txt`), readFileSync(resolve(root, 'public/licenses', font, 'LICENSE.txt')))
}
const files = readdirSync(output, { recursive: true })
const bytes = files.reduce((total, file) => {
  const stats = statSync(resolve(output, file))
  return total + (stats.isFile() ? stats.size : 0)
}, 0)
if (bytes > 2 * 1024 * 1024) throw new Error(`微信小程序主包超过 2 MiB（${bytes} 字节）。`)
console.log(`微信小程序已构建到 miniprogram/dist（${bytes} 字节）。`)
