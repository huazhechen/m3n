import { createScoreFavorites } from '@m3n/score-core/local'
import { browserScoreStorage } from './browser-score-storage'

export { favoriteFirst } from '@m3n/score-core/library'

export const { readScoreFavorites, writeScoreFavorites } = createScoreFavorites(browserScoreStorage)
