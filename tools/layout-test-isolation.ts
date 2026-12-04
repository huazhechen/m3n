// Share modules only across pure notation and geometry suites. Font
// installation, global configuration and module mocks require file isolation.
// Per-test spies are restored by test-file-setup before the next suite.
const isolatedNative = new Set(['adaptive-spacing', 'bar-label-bounds', 'layout-task', 'measure'])
const statelessNumbered = new Set([
  'elastic-spacing', 'header-sides', 'last-line-width', 'leading-bar', 'lyric-hyphens', 'lyrics',
  'measure-number-layout', 'measure-number-wrap', 'multi-rest-settings', 'note-spacing', 'numbered-pitch',
  'order-lines', 'page-tail', 'pitch-range', 'public-entry', 'reading-density', 'reading-spacing',
  'repeat-label-axis', 'section-heading-spacing', 'section-keys', 'sustains', 'system-spacing',
  'tuplet-expressions', 'volta-layers',
])
const statelessStaff = new Set([
  'attachment-density', 'ending-ranges', 'key-connections', 'key-signature', 'layout-svg',
  'lyric-hyphens', 'lyric-spacing', 'staff-beam-height', 'staff-beam-preparation',
  'staff-boundary-spacing', 'staff-candidate-isolation', 'staff-document', 'staff-engine',
  'staff-fixed-measure', 'staff-glyph-primitive', 'staff-header', 'staff-layout',
  'staff-lyric-drawing', 'staff-music-font', 'staff-navigation', 'staff-range',
  'staff-stem-direction', 'staff-system-lower-bound', 'staff-tempo-caption', 'staff-tempo',
  'staff-tied-notes', 'staff-tuplet-slur', 'staff-unadorned-row', 'staff-verse-ink',
  'stretch-spacing',
])

export function reuseLayoutModules(file?: string) {
  const absolute = file?.replaceAll('\\', '/')
  const notation = absolute?.split('/packages/notation/src/')[1]
  if (notation) return !['notation/analysis.test.ts', 'notation/directives.test.ts'].includes(notation)
  const staff = /\/packages\/score-renderer\/src\/staff\/([^/]+)\.test\.ts$/.exec(absolute ?? '')?.[1]
  if (staff && statelessStaff.has(staff)) return true
  const core = absolute?.split('/packages/score-core/src/')[1]
  if (core) return core !== 'score-order.test.ts'
  const path = absolute?.split('/packages/numbered-notation/src/')[1]
  if (!path) return false
  if (path.startsWith('layout/')) return true
  if (statelessNumbered.has(path.replace(/\.test\.ts$/, ''))) return true
  const native = /^native-(.+)\.test\.ts$/.exec(path)?.[1]
  return Boolean(native && !isolatedNative.has(native))
}
