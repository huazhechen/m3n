import { existsSync } from 'node:fs'
import { join, basename, dirname } from 'node:path'

/** Serve shared TTFs and the synthetic fixture font without embedding bytes in JS. */
export function browserTestFontAssets(root, fixtureFont, { origin = 'http://scorebook.local' } = {}) {
  const directory = join(root, 'packages/numbered-notation/src/font-assets')
  return {
    plugin: {
      name: 'browser-test-font-assets', enforce: 'pre',
      transform(code, id) {
        if (!id.includes('/numbered-notation/')) return
        let transformed = code.replace(/new URL\(["']\.\/font-assets\/([^"']+)["'], import\.meta\.url\)\.href/g,
          (_, file) => JSON.stringify(`${origin}/font-assets/${file}`))
        if (fixtureFont && /\/font-resources\.[jt]s$/.test(id)) transformed += `\nCJK_FONTS.push(${JSON.stringify({
          file: 'fixture-font.ttf', characters: fixtureFont.characters, bytes: fixtureFont.bytes,
          url: `${origin}/font-assets/fixture-font.ttf`, webUrl: `${origin}/font-assets/fixture-font.ttf`,
        })});`
        return transformed
      },
    },
    async prepareBookFont(page) {
      await page.evaluate(() => window.scorebook.prepare())
    },
    async fulfill(route) {
      const pathname = new URL(route.request().url()).pathname
      if (pathname.startsWith('/assets/') && fixtureFont?.fontFile) {
        const asset = join(dirname(fixtureFont.fontFile), pathname.slice(1))
        if (!existsSync(asset)) throw new Error(`Missing browser fixture asset: ${asset}`)
        await route.fulfill({ path: asset, contentType: asset.endsWith('.js') ? 'application/javascript; charset=utf-8'
          : asset.endsWith('.woff2') ? 'font/woff2' : 'font/ttf' })
        return true
      }
      if (!pathname.startsWith('/font-assets/')) return false
      const file = basename(pathname) === 'fixture-font.ttf' ? fixtureFont.fontFile
        : join(directory, basename(pathname))
      if (!existsSync(file)) throw new Error(`Missing test font: ${file}`)
      await route.fulfill({ path: file, contentType: file.endsWith('.woff2') ? 'font/woff2' : 'font/ttf' })
      return true
    },
  }
}
