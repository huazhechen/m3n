import type { ScoreStorage } from '@m3n/score-core/local'

// Resolve localStorage at the point of use. Access itself can throw in private contexts.
export const browserScoreStorage: ScoreStorage = {
  getItem: key => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
  removeItem: key => localStorage.removeItem(key),
}
