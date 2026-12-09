import catalog, { initializeCatalog as fetchCatalog, loadScoreSource } from 'virtual:m3n-score-catalog'
export { prepareCatalogResources as preparePresetScores } from 'virtual:m3n-score-catalog'

let catalogRequest: Promise<void> | undefined
export function initializeCatalog(): Promise<void> {
  return catalogRequest ??= fetchCatalog().catch(error => {
    catalogRequest = undefined
    throw error
  })
}

export type PresetScore = (typeof catalog)[number]
export const presetScores: PresetScore[] = catalog

export async function loadPresetScore(slug: string): Promise<string | null> {
  const score = presetScores.find(score => score.slug === slug)
  if (!score) return null
  return loadScoreSource(score)
}
