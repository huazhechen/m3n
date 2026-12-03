export interface ScoreStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export * from './local-scores.js'
export * from './score-drafts.js'
export * from './score-favorites.js'
