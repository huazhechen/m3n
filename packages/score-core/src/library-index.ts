import { scoreTitleInitial } from './score-order.js'

export type LibraryIndexGroup = {
  initial: string
  title: string
  items: readonly { title: string; titleSortKey: string }[]
}
export type LibraryIndexEntry = { target: string; label: string; title: string }
export type LibraryIndexTargets = {
  group: (group: LibraryIndexGroup, index: number) => string
  score: (groupIndex: number, itemIndex: number) => string
}
const defaultTargets: LibraryIndexTargets = {
  group: (_group, index) => `group-${index}`,
  score: (group, item) => `score-${group}-${item}`,
}
const compactItemHeight = 18

/** Keep complete alphabetical groups; sample category positions in display order. */
export function scoreIndex(groups: readonly LibraryIndexGroup[], capacity: number, alphabetical = false, targets = defaultTargets): LibraryIndexEntry[] {
  const entries = groups.flatMap((group, groupIndex) => {
    if (!group.items.length) return []
    if (alphabetical || group.initial === '★') return [{ label: group.initial, title: group.title, target: targets.group(group, groupIndex) }]
    return group.items.map((score, itemIndex) => ({
      label: scoreTitleInitial(score.titleSortKey), title: score.title, target: targets.score(groupIndex, itemIndex),
    }))
  })
  if (alphabetical) return entries
  const count = Math.min(entries.length, Math.max(2, Math.floor(capacity)))
  if (entries.length <= count) return entries
  return Array.from({ length: count }, (_, index) => entries[Math.round(index * (entries.length - 1) / (count - 1))]!)
}

/** Both platforms supply measured space; spacing, sampling and hit testing stay shared. */
export function libraryIndexLayout(groups: readonly LibraryIndexGroup[], availableHeight: number, alphabetical: boolean, targets = defaultTargets) {
  const height = Math.max(1, availableHeight)
  const capacity = Math.max(2, Math.floor(height / compactItemHeight))
  const entries = scoreIndex(groups, capacity, alphabetical, targets)
  const itemHeight = Math.min(compactItemHeight, height / Math.max(1, entries.length))
  return { entries, capacity, itemHeight, fontSize: Math.min(13, itemHeight * .75) }
}

export function libraryIndexPosition(clientY: number, top: number, itemHeight: number, count: number) {
  return Math.max(0, Math.min(count - 1, Math.floor((clientY - top) / itemHeight)))
}
