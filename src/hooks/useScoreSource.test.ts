import { afterEach, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ prepare: vi.fn(), load: vi.fn(), work: vi.fn(), local: vi.fn() }))
vi.mock('../lib/samples', () => ({ initializeCatalog: async () => {}, presetScores: [{ slug: 'builtin' }], preparePresetScores: mocks.prepare, loadPresetScore: mocks.load }))
vi.mock('../lib/works', () => ({ loadWorkScore: mocks.work }))
vi.mock('../lib/local-scores', () => ({ isLocalScoreId: (id: string) => id.startsWith('local-'), loadLocalScore: mocks.local }))
import { loadScoreSource } from './useScoreSource'
afterEach(() => vi.resetAllMocks())

it('reads reader and editor sources through the catalog', async () => {
  mocks.load.mockResolvedValue('source')
  const options = { onProgress: vi.fn() }
  expect(await loadScoreSource('builtin', 'scores', options)).toBe('source')
  expect(mocks.prepare).toHaveBeenCalledWith(options)
  await loadScoreSource('builtin')
  expect(mocks.prepare).toHaveBeenLastCalledWith({})
})
it('resolves local scores and missing IDs without downloading catalog resources', async () => {
  mocks.local.mockReturnValue({ source: 'local' })
  expect(await loadScoreSource('local-test', 'scores', {})).toBe('local')
  expect(await loadScoreSource('removed-remote', 'scores', {})).toBeNull()
  expect(mocks.prepare).not.toHaveBeenCalled()
})
it('loads work sources independently of font preparation', async () => {
  mocks.work.mockResolvedValue('work')
  expect(await loadScoreSource('work', 'works', {})).toBe('work')
  expect(mocks.work).toHaveBeenCalledWith('work')
})
