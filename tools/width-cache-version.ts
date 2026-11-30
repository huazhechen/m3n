import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'

/** Hash actual build inputs, including uncommitted code and generated fonts. */
export function widthCacheVersion(root: string): string {
  const directories = ['packages/notation/src', 'packages/numbered-notation/src', 'packages/score-renderer/src/staff']
  const files = directories.flatMap(directory => readdirSync(resolve(root, directory), { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => resolve(entry.parentPath, entry.name)))
    .filter(file => /\.(?:ts|mts|mjs|json|ttf|woff2?)$/.test(file) && !/\.(?:test|spec)\./.test(file)
      && !/font-assets\/manifest\.json$/.test(file))
  // Generated records, catalogs and unrelated UI/tool changes cannot alter
  // geometry. Excluding them avoids cycles and preserves per-score updates.
  files.push(...['src/lib/render-score.ts', 'src/lib/score-width-key.ts', 'src/lib/renderer-settings.ts',
    'tools/score-width-generation.ts', 'tools/width-cache-version.ts', 'package-lock.json'].map(file => resolve(root, file)))
  const digest = createHash('sha256')
  for (const file of files.sort()) digest.update(file.slice(root.length)).update('\0').update(readFileSync(file)).update('\0')
  return digest.digest('hex')
}
