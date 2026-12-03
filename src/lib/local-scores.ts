import { createLocalScores } from '@m3n/score-core/local'
import { browserScoreStorage } from './browser-score-storage'

export { LOCAL_SCORES_KEY, isLocalScoreId, type LocalScore } from '@m3n/score-core/local'

export function createLocalScoreId() { return `local-${crypto.randomUUID()}` }

export const { saveLocalScore, loadLocalScore, listLocalScores, deleteLocalScore } = createLocalScores(browserScoreStorage, createLocalScoreId)
