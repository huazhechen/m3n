import { createScoreDrafts } from '@m3n/score-core/local'
import { browserScoreStorage } from './browser-score-storage'

export type { ScoreDraft } from '@m3n/score-core/local'

export const { loadScoreDraft, saveScoreDraft, clearScoreDraft } = createScoreDrafts(browserScoreStorage)
