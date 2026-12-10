// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { WorksPage } from './WorksPage'
import { ScoresPage } from './ScoresPage'

vi.mock('../lib/samples', () => ({
  initializeCatalog: async () => {},
  presetScores: ['Alpha', 'Bravo', 'Charlie'].map((title, index) => ({
    slug: `synthetic-${index}`, title, titleSortKey: title.toLowerCase(), modifiedAt: index,
    category: { id: 'synthetic', title: '合成谱例', order: 0, itemOrder: index },
    diagnosticSeverity: 'none', keySignature: 'C', timeSignature: '4/4', tempo: 80,
    hasLyrics: false, hasBass: false, searchText: title.toLowerCase(),
  })),
  preparePresetScores: () => Promise.resolve(),
}))
vi.mock('../lib/local-scores', () => ({ listLocalScores: () => [], deleteLocalScore: vi.fn() }))

vi.mock('../lib/works', () => ({ getWorks: async () => ['Charlie', 'Alpha', 'Bravo'].map(title => ({
  slug: title.toLowerCase(), title, titleSortKey: title.toLowerCase(), diagnosticSeverity: 'none',
  keySignature: 'C', timeSignature: '4/4', tempo: 80, hasLyrics: false, hasBass: false, searchText: title.toLowerCase(),
})) }))

let host: HTMLDivElement
let root: Root
function Location() { return createElement('output', { id: 'location' }, useLocation().pathname) }
async function mount(Page = ScoresPage) {
  root = createRoot(host)
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: ['/'] },
    createElement(Page), createElement(Location))))
}
function favorite(title: string) { return host.querySelector<HTMLButtonElement>(`button[aria-label="收藏《${title}》"]`)! }
function titles() { return [...host.querySelectorAll('.score-card h3')].map(node => node.textContent) }
function groups() { return [...host.querySelectorAll('.library-group-heading')].map(node => node.textContent) }
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
    clear: () => values.clear(),
  })
  localStorage.clear()
  localStorage.setItem('m3n:library-view', 'alphabetical')
  host = document.createElement('div')
  document.body.append(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); localStorage.clear(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

it('toggles a separate star without navigation, persists favorites, and retains the original alphabetical entries', async () => {
  await mount()
  expect(groups()).toEqual(['A', 'B', 'C'])
  expect(favorite('Charlie').closest('a')).toBeNull()
  act(() => favorite('Charlie').click())
  expect(favorite('Charlie').getAttribute('aria-pressed')).toBe('true')
  expect(groups()).toEqual(['收藏', 'A', 'B', 'C'])
  expect(titles()).toEqual(['Charlie', 'Alpha', 'Bravo', 'Charlie'])
  const copies = () => [...host.querySelectorAll<HTMLButtonElement>('button[aria-label="收藏《Charlie》"]')]
  expect(copies().map(button => button.getAttribute('aria-pressed'))).toEqual(['true', 'true'])
  expect(host.querySelector('#location')!.textContent).toBe('/')
  act(() => root.unmount())
  await mount()
  expect(titles()).toEqual(['Charlie', 'Alpha', 'Bravo', 'Charlie'])
  act(() => copies()[1]!.click())
  expect(groups()).toEqual(['A', 'B', 'C'])
  expect(titles()).toEqual(['Alpha', 'Bravo', 'Charlie'])
  expect(favorite('Charlie').getAttribute('aria-pressed')).toBe('false')
  act(() => host.querySelector<HTMLAnchorElement>('.score-card-content')!.click())
  expect(host.querySelector('#location')!.textContent).toBe('/synthetic-0')
})

it('switches directly between category and alphabetical modes with distinct current-mode icons', async () => {
  localStorage.setItem('m3n:library-view', 'category')
  await mount()
  const toggle = () => host.querySelector<HTMLButtonElement>('.library-view-toggle')!
  const categoryIcon = toggle().querySelector('path')!.getAttribute('d')
  expect(toggle().title).toContain('当前分类')
  act(() => favorite('Bravo').click())
  expect(groups()).toEqual(['收藏', '合成谱例'])
  expect(titles()).toEqual(['Bravo', 'Alpha', 'Bravo', 'Charlie'])
  expect([...host.querySelectorAll<HTMLButtonElement>('button[aria-label="收藏《Bravo》"]')].every(button => button.getAttribute('aria-pressed') === 'true')).toBe(true)
  act(() => toggle().click())
  expect(groups()).toEqual(['收藏', 'A', 'B', 'C'])
  expect(titles()).toEqual(['Bravo', 'Alpha', 'Bravo', 'Charlie'])
  expect(toggle().title).toContain('当前首字母')
  expect(toggle().querySelector('path')!.getAttribute('d')).not.toBe(categoryIcon)
  act(() => toggle().click())
  expect(groups()).toEqual(['收藏', '合成谱例'])
  expect(titles()).toEqual(['Bravo', 'Alpha', 'Bravo', 'Charlie'])
  expect(toggle().querySelector('path')!.getAttribute('d')).toBe(categoryIcon)
  act(() => favorite('Bravo').click())
  expect(groups()).toEqual(['合成谱例'])
  expect(titles()).toEqual(['Alpha', 'Bravo', 'Charlie'])
})

it('opens the category view when an obsolete modified-order preference is stored', async () => {
  localStorage.setItem('m3n:library-view', 'modified')
  await mount()
  expect(groups()).toEqual(['合成谱例'])
})

it('keeps toggles usable and reports a persistence failure', async () => {
  await mount()
  vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('storage full') })
  act(() => favorite('Bravo').click())
  expect(favorite('Bravo').getAttribute('aria-pressed')).toBe('true')
  expect(host.textContent).toContain('浏览器未能保存')
})

it('uses the shared library for works with alphabetical groups, favorites and no category toggle', async () => {
  localStorage.setItem('m3n:library-view', 'category')
  await mount(WorksPage)
  expect(groups()).toEqual(['A', 'B', 'C'])
  expect(host.querySelector('.library-view-toggle')).toBeNull()
  act(() => favorite('Bravo').click())
  expect(groups()).toEqual(['收藏', 'A', 'B', 'C'])
  expect(titles()).toEqual(['Bravo', 'Alpha', 'Bravo', 'Charlie'])
  expect(JSON.parse(localStorage.getItem('m3n:score-favorites')!)).toEqual(['work:bravo'])
  act(() => host.querySelector<HTMLAnchorElement>('.score-card-content')!.click())
  expect(host.querySelector('#location')!.textContent).toBe('/works/bravo')
})
