export type DocumentHeading = {
  id: string
  title: string
}

export type DocumentSection = DocumentHeading & {
  children: DocumentSection[]
}

export function slugify(value: string) {
  return (
    value
      .trim()
      .toLowerCase()
      .replace(/\./g, '')
      .replace(/[^\w\u4e00-\u9fa5]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'section'
  )
}

export function documentSections(source: string): DocumentSection[] {
  const counts = new Map<string, number>()
  const sections: DocumentSection[] = []
  const parents: { level: number; section: DocumentSection }[] = []
  let fence: { character: string; length: number } | undefined
  for (const line of source.split('\n')) {
    const delimiter = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (delimiter) {
      if (!fence) fence = { character: delimiter[0], length: delimiter.length }
      else if (delimiter[0] === fence.character && delimiter.length >= fence.length) fence = undefined
      continue
    }
    if (fence) continue
    const match = /^\s{0,3}(#{2,6})\s+(.+?)\s*#*\s*$/.exec(line)
    if (!match) continue
    const level = match[1].length
    const title = match[2].trim()
    const baseId = slugify(title)
    const occurrence = (counts.get(baseId) ?? 0) + 1
    counts.set(baseId, occurrence)
    const section: DocumentSection = {
      id: occurrence === 1 ? baseId : `${baseId}-${occurrence}`,
      title,
      children: [],
    }
    while (parents.length && parents.at(-1)!.level >= level) parents.pop()
    const parent = parents.at(-1)?.section
    const siblings = parent?.children ?? sections
    siblings.push(section)
    parents.push({ level, section })
  }
  return sections
}

export function flattenDocumentSections(sections: DocumentSection[]): DocumentHeading[] {
  return sections.flatMap(section => [section, ...flattenDocumentSections(section.children)])
}

/** Old guide/manual links share one document and retain their section anchors. */
export function documentationLocation(search: string, hash: string) {
  const params = new URLSearchParams(search)
  const manual = params.get('doc') === 'manual'
  params.delete('doc')
  params.delete('page')
  return {
    search: params.size ? `?${params.toString()}` : '',
    hash: hash || (manual ? '#完整语法参考' : ''),
  }
}
