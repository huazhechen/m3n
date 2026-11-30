import { pinyin } from 'pinyin-pro'

/** Catalogs carry the final key; browsers never need the pronunciation dictionary. */
export function scoreSortMetadata(title: string) {
  return { titleSortKey: pinyin(title, { toneType: 'none', separator: '' })
    .normalize('NFKD').replace(/\p{M}|\p{P}|\p{Z}/gu, '').toLowerCase() }
}
