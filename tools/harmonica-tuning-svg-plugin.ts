import type { Plugin } from 'vite'
import { HARMONICA_TUNINGS } from '../src/lib/harmonica-diagram.ts'
import { renderHarmonicaTuningSvg, renderTuningSummarySvg } from './harmonica-tuning-artwork.tsx'

const moduleName = 'virtual:m3n-harmonica-tuning-svg'
const resolvedId = '\0' + moduleName

export function harmonicaTuningSvgPlugin(): Plugin {
  let building = false
  return {
    name: 'm3n-harmonica-tuning-svg',
    configResolved(config) { building = config.command === 'build' },
    resolveId(id) { if (id === moduleName) return resolvedId },
    load(id) {
      if (id !== resolvedId) return
      const entries = ([...HARMONICA_TUNINGS, 'summary'] as const).map(tuning => {
        const source = tuning === 'summary' ? renderTuningSummarySvg() : renderHarmonicaTuningSvg(tuning)
        const mediaUrl = building
          ? `import.meta.ROLLUP_FILE_URL_${this.emitFile({ type: 'asset', name: `tuning-${tuning}.svg`, source })}`
          : JSON.stringify(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`)
        return `${JSON.stringify(tuning)}: ${mediaUrl}`
      })
      return `export default {${entries.join(',')}}`
    },
  }
}
