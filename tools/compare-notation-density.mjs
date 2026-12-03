import { densityCases, densityRegressionFailures } from './lib/density-regression.mjs'
import { browserTestFontAssets } from './lib/browser-test-font-assets.mjs'
import { browserPages } from './lib/browser-pages.mjs'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { resolve, join } from 'node:path'

const argument = name => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3)
const root = resolve(import.meta.dirname, '..')
const output = resolve(argument('output') ?? '.tmp/notation-density')
// Functional guardrails use synthetic scores and the same fonts and ink audit as manual catalog reviews.
const autoStaffWidth = process.argv.includes('--auto-staff-width')
const regression = process.argv.includes('--regression')
const coreGap = argument('core-gap') === undefined ? undefined : Number(argument('core-gap'))
if (coreGap !== undefined && (!Number.isFinite(coreGap) || coreGap < 0)) throw new Error('Invalid core gap')

if (regression && (['scores', 'widths', 'staff-sizes', 'core-gap'].some(name => argument(name))
    || process.argv.includes('--all') || process.argv.includes('--metrics-only') || autoStaffWidth)) {
  throw new Error('--regression uses fixed fixtures and widths and full ink audits')
}
if (!regression && !process.argv.includes('--bundle-only') && !process.argv.includes('--all') && !argument('scores')) {
  throw new Error('Choose --regression for synthetic checks, or --scores/--all for a manual catalog audit')
}
const origin = 'http://notation-density.local'
// Share real binary font assets with the browser measurement and export paths.
const fonts = browserTestFontAssets(root, undefined, { origin })
if (process.argv.includes('--bundle-only')) {
  const { build } = await import('vite')
  await build({ plugins: [fonts.plugin], configFile: false, logLevel: 'error', base: '/',
    define: { 'import.meta.url': JSON.stringify(`${origin}/bundle.js`) },
    build: { outDir: join(output, 'bundle'), emptyOutDir: true, minify: false,
      lib: { entry: join(root, 'tools/notation-density-layout.mjs'), name: 'notationDensity', formats: ['iife'], fileName: () => 'bundle.js' } } })
} else {
  mkdirSync(output, { recursive: true })
  // Release all bundler/font buffers before launching Chromium.
  execFileSync(process.execPath, [import.meta.filename, '--bundle-only', `--output=${output}`], { stdio: 'inherit' })
  let inputs
  if (regression) {
    inputs = densityCases.map(({ file, limit }) => ({ file: `fixtures/${file}`, path: join(root, 'tools/fixtures', file), limit }))
  } else {
    const available = ['scores', 'works', 'examples'].flatMap(scope => readdirSync(join(root, 'src', scope))
      .filter(file => file.endsWith('.m3n')).map(file => `${scope}/${file}`))
    const selected = argument('scores')?.split(',')
    if (selected?.some(name => !available.some(file => file === name || file.split('/').at(-1).replace(/\.m3n$/, '') === name))) throw new Error('Unknown --scores entry')
    const sources = selected ? available.filter(file => selected.includes(file) || selected.includes(file.split('/').at(-1).replace(/\.m3n$/, ''))) : available
    inputs = sources.map(file => ({ file, path: join(root, 'src', file) }))
  }
  const auditLayout = !process.argv.includes('--metrics-only')
  const includeSvg = process.argv.includes('--screenshots')
  const includePdf = process.argv.includes('--pdfs')
  const profile = process.argv.includes('--profile')
  const widths = (regression ? '640' : argument('widths') ?? '528,640,768').split(',').map(Number)
  if (widths.some(width => !Number.isFinite(width) || width < 320)) throw new Error('Invalid widths')
  const sizes = argument('staff-sizes')?.split(',').map(Number) ?? [undefined]
  if (sizes.some(size => size !== undefined && (!Number.isFinite(size) || size < 16))) throw new Error('Invalid staff sizes')
  const entries = []
  const writeReport = (complete = false) => {
    const comparable = entries.filter(entry => entry.numbered.displayedEvents === entry.staff.displayedEvents)
    const ratios = comparable.map(entry => entry.staff.naturalHeight / entry.numbered.naturalHeight).sort((a, b) => a - b)
    const quantile = fraction => ratios.length ? ratios[Math.min(ratios.length - 1, Math.floor((ratios.length - 1) * fraction))] : null
    writeFileSync(join(output, 'report.json'), JSON.stringify({ complete, auditLayout,
      expectedEntries: inputs.length * (autoStaffWidth ? 1 : widths.length) * sizes.length,
      summary: { comparable: comparable.length, expanded: entries.length - comparable.length,
        medianHeightRatio: quantile(.5), p90HeightRatio: quantile(.9),
        samePageCount: comparable.filter(entry => entry.numbered.pages === entry.staff.pages).length,
        sameRowCount: comparable.filter(entry => entry.numbered.rows === entry.staff.rows).length,
        withinOneRow: comparable.filter(entry => Math.abs(entry.numbered.rows - entry.staff.rows) <= 1).length,
        absoluteRowDifference: comparable.reduce((sum, entry) => sum + Math.abs(entry.numbered.rows - entry.staff.rows), 0),
        numberedRows: comparable.reduce((sum, entry) => sum + entry.numbered.rows, 0),
        staffRows: comparable.reduce((sum, entry) => sum + entry.staff.rows, 0),
        outside: entries.reduce((sum, entry) => sum + entry.numbered.outside.length + entry.staff.outside.length, 0),
        overlaps: entries.reduce((sum, entry) => sum + entry.numbered.overlaps.length + entry.staff.overlaps.length, 0) }, entries }, null, 2) + '\n')
  }
  // Synthetic regressions all use the same published fonts and bundle.
  // Manual audits still use per-score pages so long catalogs release ink.
  const batches = regression ? [inputs] : inputs.map(input => [input])
  for await (const { input: batch, page } of browserPages(batches)) {
    await page.route(`${origin}/**`, async route => {
      if (await fonts.fulfill(route)) return
      if (new URL(route.request().url()).pathname === '/') {
        await route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><html lang="zh-CN" style="font-synthesis:none"><body></body></html>' })
      } else await route.fulfill({ path: join(output, 'bundle/bundle.js'), contentType: 'application/javascript' })
    })
    await page.goto(origin)
    await page.addScriptTag({ url: `${origin}/bundle.js` })
    for (const { file, path: inputPath, limit } of batch) {
      const source = readFileSync(inputPath, 'utf8')
      const measuredWidths = autoStaffWidth ? [await page.evaluate(source => window.notationDensity.preferredStaffWidth(source), source)] : widths
      for (const width of measuredWidths) for (const staffMusic of sizes) {
        const result = await page.evaluate(({ source, width, auditLayout, staffMusic, includeSvg, profile, includePdf, coreGap }) => window.notationDensity.compare(source, width, { auditLayout, staffMusic, includeSvg, profile, includePdf, coreGap }), { source, width, auditLayout, staffMusic, includeSvg, profile, includePdf, coreGap })
        if (result.pdf) {
          for (const [notation, bytes] of Object.entries(result.pdf)) {
            const name = `${file.replaceAll('/', '_')}-${width}${staffMusic ? `-${staffMusic}` : ''}`
            writeFileSync(join(output, `${name}-${notation}.pdf`), Buffer.from(bytes))
          }
          delete result.pdf
        }
        if (result.svg) {
          const name = `${file.replaceAll('/', '_')}-${width}${staffMusic ? `-${staffMusic}` : ''}`
          for (const [notation, svg] of Object.entries(result.svg)) writeFileSync(join(output, `${name}-${notation}.svg`), svg)
          await page.setViewportSize({ width: width * 2 + 64, height: 900 })
          await page.evaluate(({ svg, width }) => {
            document.body.style.cssText = 'margin:16px;background:white;color:black;font-family:sans-serif'
            const host = document.createElement('main')
            host.style.cssText = 'display:flex;gap:24px;align-items:flex-start'
            for (const notation of ['numbered', 'staff']) {
              const column = document.createElement('section')
              column.style.cssText = `width:${width}px;flex:none`
              const label = document.createElement('p')
              label.textContent = notation
              column.append(label)
              column.insertAdjacentHTML('beforeend', svg[notation])
              host.append(column)
            }
            document.body.replaceChildren(host)
          }, { svg: result.svg, width })
          await page.screenshot({ path: join(output, `${name}.png`), fullPage: true })
          delete result.svg
        }
        if (regression) {
          const failures = densityRegressionFailures(result, limit, width)
          if (failures.length) {
            result.regressionFailures = failures
            console.error(`Density regression: ${file}: ${failures.join(', ')}`)
            process.exitCode = 1
          }
        }
        entries.push({ file, width, staffMusic, ...(coreGap === undefined ? {} : { coreGap }), ...result })
        writeReport()
        console.log(`${file} ${width}px${staffMusic ? ` staff ${staffMusic}px` : ''}: numbered ${result.numbered.pages}p/${result.numbered.rows} rows; staff ${result.staff.pages}p/${result.staff.rows} rows`)
        for (const notation of ['numbered', 'staff']) {
          const { outside, overlaps } = result[notation]
          if (!outside.length && !overlaps.length) continue
          console.error(`Ink audit failed: ${file} ${width}px ${notation}: ${outside.length} outside, ${overlaps.length} overlaps`)
          console.error(JSON.stringify({ outside, overlaps }, null, 2))
          process.exitCode = 1
        }
      }
    }
  }
  writeReport(true)
}
