import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'

/** Hash actual build inputs, including uncommitted code and generated fonts. */
export function widthCacheVersion(root: string): string {
  const directories = ['src', 'tools', 'config', 'packages/notation/src', 'packages/numbered-notation/src', 'packages/score-renderer/src']
  const files = directories.flatMap(directory => readdirSync(resolve(root, directory), { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => resolve(entry.parentPath, entry.name)))
    .filter(file => /\.(?:ts|tsx|mts|mjs|json|ttf|woff2?)$/.test(file) && !/\.(?:test|spec)\./.test(file))
  files.push(...['package-lock.json', 'vite.config.ts'].map(file => resolve(root, file)))
  const digest = createHash('sha256')
  for (const file of files.sort()) digest.update(file.slice(root.length)).update('\0').update(readFileSync(file)).update('\0')
  return digest.digest('hex')
}
