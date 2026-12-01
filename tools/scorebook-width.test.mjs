import assert from 'node:assert/strict'
import { test } from 'node:test'
import { scorePageCost, scoreNumberedFontCost } from '@m3n/numbered-notation/layout-quality'
import { chooseBestWidth, exactScoreWidthPolicy, scoreWidthQuality, WidthSearchPruned, widthCandidates, widthQualityUpperBound, probeWidthCandidates, selectBestWidth } from '@m3n/numbered-notation/layout'
import { packScorebook, optimizeScorebook, reorderForSharing, sharedPreferredWidth, sharedScoreGap, sharedWidthMaximum, sharedWidthCandidates, refineSharedWidths } from '@m3n/numbered-notation/layout'

const fullWidthOrder = [...widthCandidates, ...Array.from({ length: 37 }, (_, index) => 540 + index * 5).filter(width => !widthCandidates.includes(width))]

test('the shared online and offline search uses ten 20px levels from 540–720px', () => {
  assert.deepEqual(widthCandidates, Array.from({ length: 10 }, (_, index) => 540 + index * 20))
})

test('a failed search preserves the engraving error for the reader', async () => {
  await assert.rejects(selectBestWidth(async () => { throw new Error('单个五线谱谱行超过页面高度。') }),
    /没有可用的排版候选。 单个五线谱谱行超过页面高度。/)
})
test('minimize combined paper and reading cost, excluding unsafe renders', () => {
  const candidate = (width, pageCount, extra = {}) => ({ width, pageCount, totalCost: scoreNumberedFontCost(width), outside: [], overlaps: [], ...extra })
  const chosen = candidate(700, 1, { totalCost: .1 })
  assert.equal(chooseBestWidth([
    candidate(720, 2), candidate(710, 1, { totalCost: .2, overlaps: ['lyric'] }), candidate(690, 1, { outside: ['note'] }),
    { width: 650, error: 'render failed' }, candidate(800, 1), candidate(700, 1, { totalCost: .3 }), chosen,
  ]), chosen)
  assert.equal(chooseBestWidth([{ width: 720, error: 'render failed' }]), null)
})

test('font cost outweighs small spacing improvements while severe spacing can lose', () => {
  const measure = (width, spacingCost, pageCount = 1) => ({ width, rows: 4, pageCount,
    outside: [], overlaps: [], totalCost: scoreNumberedFontCost(width) + spacingCost })
  const narrow = measure(600, .12), wide = measure(640, .05)
  assert.equal(chooseBestWidth([narrow, wide]), narrow)
  assert.equal(chooseBestWidth([measure(600, 1), wide]), wide)
  assert.equal(chooseBestWidth([measure(580, 0, 2), wide]), wide)
})

const candidate = (width, naturalHeight, pageCount = 1, extra = {}) => ({ width, naturalHeight, pageCount, rows: 2, totalCost: scoreNumberedFontCost(width), outside: [], overlaps: [],
  ...extra })
const entry = (title, candidates, extra = {}) => ({ title, section: 'basics', candidates, ...extra })

test('sharing remains possible when the 640px candidate is unsafe', () => {
  assert.equal(sharedPreferredWidth, 540)
  const make = height => widthCandidates.map(width => candidate(width, height))
  const entries = [entry('A', make(320)), entry('B', make(320))]
  assert.deepEqual(packScorebook(entries), [{ start: 0, end: 2, width: 540, pageCount: 1 }])
  entries[1].candidates.find(item => item.width === 640).overlaps.push('lyric')
  assert.equal(packScorebook(entries).length, 1)
})

test('shared widths stop at 640px while solo selection can still choose 720px', () => {
  assert.equal(sharedWidthMaximum, 640)
  assert.deepEqual(sharedWidthCandidates, Array.from({ length: 21 }, (_, index) => 540 + index * 5))
  const entries = ['A', 'B'].map(title => entry(title, widthCandidates.map(width => candidate(width, 250, 1,
    { totalCost: width === 720 ? 1 : width === 700 ? 1.1 : width === 580 ? 2 : 3 }))))
  assert.equal(chooseBestWidth(entries[0].candidates).width, 720)
  assert.equal(packScorebook(entries)[0].width, 580)
  assert.equal(optimizeScorebook(entries, new Set(['basics'])).groups[0].width, 580)
})

test('nonmonotonic layouts can share at 600px despite failing at 640px', () => {
  for (const atAdmission of [candidate(640, 250, 2), candidate(640, 520)]) {
    const entries = ['A', 'B'].map(title => entry(title, [atAdmission, candidate(600, 250), candidate(720, 250)]))
    assert.equal(packScorebook(entries).length, 1)
    assert.equal(optimizeScorebook(entries, new Set(['basics'])).groups.length, 1)
  }
})

test('a shared page can use 640px when it scores highest', () => {
  const entries = ['A', 'B'].map(title => entry(title, widthCandidates.map(width => candidate(width, 250, 1,
    { totalCost: width === 640 ? .3 : 2 })) ))
  assert.equal(packScorebook(entries)[0].width, 640)
  entries[1].candidates.find(item => item.width === 640).outside.push('ink')
  assert.equal(packScorebook(entries).length, 1)
  assert.notEqual(packScorebook(entries)[0].width, 640)
})

test('packing optimizes the complete sequence instead of greedily choosing the narrowest first page', () => {
  const entries = [200, 200, 560, 200].map((height, index) => entry(String(index), [candidate(600, height), candidate(700, height), candidate(580, height)]))
  const packed = packScorebook(entries)
  assert.equal(packed.length, 2)
  assert.deepEqual(packed.map(group => [group.start, group.end, group.width]), [[0, 2, 580], [2, 4, 580]])
})

test('section boundaries, explicit breaks, opt-outs and long works stay on separate pages', () => {
  const short = [candidate(600, 100), candidate(700, 100)]
  for (const extra of [{ section: 'next' }, { breakBefore: true }, { sharePage: false }]) {
    assert.equal(packScorebook([entry('A', short), entry('B', short, extra)]).length, 2)
  }
  assert.deepEqual(packScorebook([entry('A', [candidate(600, undefined, 2)]), entry('B', short)]), [
    { start: 0, end: 1, width: 600, pageCount: 2 }, { start: 1, end: 2, width: 600, pageCount: 1 },
  ])
  assert.deepEqual(packScorebook([]), [])
})

test('search selects a level across a page-count transition', async () => {
  const measured = []
  const { candidates, searchStats } = await probeWidthCandidates(async width => {
    measured.push(width)
    return candidate(width, 100, width < 640 ? 2 : 1)
  })
  assert.deepEqual(measured, fullWidthOrder)
  assert.equal(searchStats.requests, 37)
  assert.equal(chooseBestWidth(candidates).width, 640)
})

test('scoring checks every formal width and chooses the best composite score', async () => {
  const result = await probeWidthCandidates(async width => candidate(width, 100, 1,
    { totalCost: width === 660 ? .5 : 2 }))
  assert.deepEqual(result.candidates.map(item => item.width), fullWidthOrder)
  assert.equal(chooseBestWidth(result.candidates).width, 660)
  assert.equal(result.searchStats.requests, 37)
})

test('nonmonotone pagination is evaluated across the complete grid', async () => {
  const result = await probeWidthCandidates(async width => candidate(width, 100, width === 640 ? 1 : 2))
  assert.equal(chooseBestWidth(result.candidates).width, 640)
})

test('SVG checks verify coarse and refined candidates', async () => {
  const verified = []
  const result = await probeWidthCandidates(async width => candidate(width, 100), {
    verify: async width => {
      verified.push(width)
      return { outside: width < 600 ? ['ink'] : [], overlaps: [] }
    },
  })
  assert.equal(chooseBestWidth(result.candidates).width, 600)
  assert.deepEqual(verified, fullWidthOrder)
})

test('failed renders are recorded and excluded', async () => {
  const result = await probeWidthCandidates(async width => {
    if (width < 600) throw new Error('render failed')
    return candidate(width, 100)
  })
  assert.equal(chooseBestWidth(result.candidates).width, 600)
  assert.equal(result.candidates.filter(c => c.error).length, 12)
  const failed = await probeWidthCandidates(async () => { throw new Error('unrenderable') })
  assert.equal(chooseBestWidth(failed.candidates), null)
})

test('chapter works can share across distant positions while preserving chapter boundaries and anchors', () => {
  const entries = [200, 900, 900, 900, 900, 900, 200].map((height, index) => entry(String(index), [candidate(580, height), candidate(600, height)]))
  assert.equal(packScorebook(entries).length, 7)
  const ordered = reorderForSharing(entries)
  assert.equal(packScorebook(ordered).length, 6)
  assert.equal(new Set(ordered).size, entries.length)
  assert(ordered.some((work, index) => Math.abs(entries.indexOf(work) - index) > 3))
  assert.deepEqual(reorderForSharing(entries, new Set(['classic', 'golden', 'pop', 'instrumental'])), entries)
  for (const extra of [{ section: 'next' }, { breakBefore: true }]) {
    const blocked = entries.map(work => ({ ...work }))
    Object.assign(blocked[1], extra)
    assert.deepEqual(reorderForSharing(blocked), blocked)
  }
})

test('fixed-order pagination balances the whole chapter instead of leaving a short solo between packed pages', () => {
  const entries = Array.from({ length: 9 }, (_, index) => entry(String(index), [candidate(580, 200), candidate(600, 200)]))
  const result = optimizeScorebook(entries)
  assert.deepEqual(result.entries, entries)
  assert.deepEqual(result.groups.map(group => group.end - group.start), [3, 3, 3])
  assert(result.metrics.pageGroups.every(group => group.naturalFill >= .65 && group.naturalFill < .85))
})

test('inter-work whitespace is a hard capacity constraint at actual candidate widths', () => {
  assert.ok(Math.abs(sharedScoreGap - 21.6) < 1e-9)
  const entries = ['A', 'B'].map(title => entry(title, [candidate(580, 455), candidate(600, 455), candidate(720, 515)]))
  // No shared grid width fits, even if the solo-only 720px width fits.
  assert.equal(packScorebook(entries).length, 2)
  for (const work of entries) work.candidates[1] = candidate(600, 450)
  assert.equal(packScorebook(entries).length, 2) // 921.5px exceeds the 600px capacity.
})

test('joint width and chapter set partitioning matches exhaustive permutation search', () => {
  const entries = [480, 420, 330, 280, 220, 170].map((height, index) => entry(String(index),
    sharedWidthCandidates.map((width, level) => candidate(width, height + (level * 19 + index * 31) % 120 - 60,
      1, { totalCost: ((level + index * 3) % 11) / 10 }))))
  const result = optimizeScorebook(entries, new Set(['basics']))
  let minimum
  function permute(prefix, remaining) {
    if (!remaining.length) {
      const metrics = optimizeScorebook(prefix).metrics
      if (!minimum || metrics.pages < minimum.pages || metrics.pages === minimum.pages && metrics.cost < minimum.cost) minimum = metrics
      return
    }
    for (let index = 0; index < remaining.length; index++) permute([...prefix, remaining[index]], remaining.filter((_, other) => other !== index))
  }
  permute([], entries)
  assert.equal(result.metrics.pages, minimum.pages)
  assert(Math.abs(result.metrics.cost - minimum.cost) < 1e-9)
  assert.equal(new Set(result.entries).size, entries.length)
  const locked = optimizeScorebook(entries, new Set(['classic']))
  assert.deepEqual(locked.entries, entries)
})

test('large chapters retain exact packing across the 32-bit boundary without a chapter-size cap', () => {
  const entries = Array.from({ length: 40 }, (_, index) => entry(String(index), [candidate(580, 900), candidate(600, 900)]))
  for (const index of [0, 39]) entries[index].candidates = [candidate(580, 200), candidate(600, 200), candidate(640, 200), candidate(680, 200), candidate(720, 200)]
  const result = optimizeScorebook(entries, new Set(['basics']))
  assert.equal(result.metrics.pages, 39)
  assert.deepEqual(result.metrics.pageGroups.find(group => group.titles.length === 2).titles, ['0', '39'])
  assert.equal(result.entries.length, 40)
  assert.equal(new Set(result.entries).size, 40)
})

test('forced solo works in a large chapter do not change the optimal partition of short works', () => {
  const shorts = [480, 420, 330, 280, 220, 170].map((height, index) => entry(`short-${index}`, [candidate(580, height), candidate(600, height)]))
  const solos = Array.from({ length: 35 }, (_, index) => entry(`solo-${index}`, [candidate(580, undefined, 2), candidate(600, undefined, 2)]))
  const expected = optimizeScorebook(shorts, new Set(['basics']))
  const result = optimizeScorebook([...solos, ...shorts], new Set(['basics']))
  const soloCost = optimizeScorebook(solos).metrics.cost
  assert(Math.abs(result.metrics.cost - expected.metrics.cost - soloCost) < 1e-9)
  assert.equal(result.metrics.pages, expected.metrics.pages + 70)
  assert.deepEqual(result.entries.slice(35), expected.entries)
})

test('common selection propagates cancellation and rejects every unsafe candidate', async () => {
  const controller = new AbortController(), widths = []
  await assert.rejects(selectBestWidth(async width => {
    widths.push(width); controller.abort(); return candidate(width, 100)
  }, { signal: controller.signal }), { name: 'AbortError' })
  assert.deepEqual(widths, [540])
  await assert.rejects(selectBestWidth(async width => candidate(width, 100, 1, { overlaps: ['lyric'] })), /排版候选/)
})

test('search visits coarse levels once before filling the complete fine grid', async () => {
  const measured = []
  const result = await selectBestWidth(async width => {
    measured.push(width)
    return candidate(width, 100, 1, { totalCost: width === 660 ? .5 : 2 })
  })
  assert.deepEqual(measured, fullWidthOrder)
  assert.equal(result.best.width, 660)
  assert.equal(result.searchStats.requests, 37)
})

test('cancellation between levels stops further measurements', async () => {
  const controller = new AbortController(), measured = []
  await assert.rejects(selectBestWidth(async width => {
    measured.push(width)
    if (width === 640) controller.abort()
    return candidate(width, 100)
  }, { signal: controller.signal }), { name: 'AbortError' })
  assert.deepEqual(measured, [540, 560, 580, 600, 620, 640])
})

test('shared packing includes isolated winners outside the coarse winner neighborhood', () => {
  const entries = ['A', 'B'].map(title => entry(title, widthCandidates.map(width => candidate(width, 250, 1, { totalCost: 2 }))))
  for (const work of entries) work.candidates.push(candidate(615, 250, 1, { totalCost: .3 }))
  assert.equal(packScorebook(entries)[0].width, 615)
  assert(sharedWidthCandidates.every(width => width % 5 === 0 && width <= 640))
})

for (const coarseBest of [540, 660, 720]) {
  test(`5px refinement around ${coarseBest}px stays in bounds and finds a better width`, async () => {
    const fineBest = coarseBest === 720 ? 715 : coarseBest + 5
    const measured = []
    const result = await selectBestWidth(async width => {
      measured.push(width)
      return candidate(width, 100, 1, { totalCost: width === fineBest ? 1 : width === coarseBest ? 2 : 3 })
    })
    assert.deepEqual(measured.slice(0, widthCandidates.length), widthCandidates)
    assert.equal(new Set(measured).size, measured.length)
    assert(measured.every(width => width >= 540 && width <= 720))
    assert.equal(result.best.width, fineBest)
    assert.equal(measured.length, 37)
  })
}

test('refinement preserves page-count priority and excludes unsafe fine candidates', async () => {
  const result = await selectBestWidth(async width => candidate(width, 100, width === 655 ? 2 : 1,
    { totalCost: width === 655 || width === 665 ? .5 : width === 660 ? 1 : 2,
      overlaps: width === 665 ? ['lyric'] : [] }))
  assert.equal(result.best.width, 660)
})

test('cancellation during refinement stops immediately', async () => {
  const controller = new AbortController(), measured = []
  await assert.rejects(selectBestWidth(async width => {
    measured.push(width)
    if (width === 545) controller.abort()
    return candidate(width, 100)
  }, { signal: controller.signal }), { name: 'AbortError' })
  assert.deepEqual(measured, [...widthCandidates, 545])
})

const refinementEntries = () => ['A', 'B'].map(title => entry(title, widthCandidates.map(width =>
  candidate(width, 300, 1, { totalCost: width === 720 ? 1 : width === 600 ? 2 : 3 }))))

test('sharing measures the complete grid and preserves independent solo candidates', async () => {
  const entries = refinementEntries(), original = structuredClone(entries), requests = []
  await refineSharedWidths(entries, async (work, width) => {
    requests.push(`${work.title}:${width}`)
    return candidate(width, 300, 1, { totalCost: width === 605 ? 1.5 : 3 })
  })
  assert.equal(new Set(requests).size, requests.length)
  assert.equal(requests.length, 30)
  assert(entries.every((work, index) => JSON.stringify(work.candidates) === JSON.stringify(original[index].candidates)))
  assert.equal(chooseBestWidth(entries[0].candidates).width, 720)
  assert.equal(packScorebook(entries)[0].width, 605)
  await refineSharedWidths(entries, async () => { throw new Error('must reuse measured candidates') })
  assert.equal(packScorebook(entries)[0].width, 605)
})

test('every member must pass page count, capacity and safety checks at a refined shared width', async () => {
  for (const invalid of [{ pageCount: 2 }, { overlaps: ['lyric'] }, { naturalHeight: 900 }]) {
    const entries = refinementEntries()
    await refineSharedWidths(entries, async (work, width) => candidate(width, 300, 1,
      { totalCost: width === 605 ? 1.5 : 3, ...(work.title === 'B' && width === 605 ? invalid : {}) }))
    assert.equal(packScorebook(entries)[0].width, 600)
  }
})

test('shared search includes distant groups and solo-only works but respects chapter anchors', async () => {
  const entries = refinementEntries()
  entries.splice(1, 0, entry('solo', widthCandidates.map(width => candidate(width, undefined, 2))))
  const measured = []
  const measure = async (work, width) => { measured.push(work.title); return candidate(width, 300) }
  await refineSharedWidths(entries, measure)
  assert.deepEqual(new Set(measured), new Set(['A', 'solo', 'B']))
  const count = measured.length
  await refineSharedWidths(entries, measure, { movableSections: new Set(['basics']) })
  assert.equal(measured.length, count)
  const blocked = refinementEntries(); blocked[1].breakBefore = true
  await refineSharedWidths(blocked, async () => { throw new Error('must not cross an anchor') })
  assert(blocked.every(work => !work.sharedCandidates))
})

test('shared refinement is bounded by 540–640px and propagates cancellation', async () => {
  for (const winner of [540, 640]) {
    const entries = refinementEntries()
    for (const work of entries) for (const c of work.candidates) c.totalCost = c.width === winner ? .3 : 2
    const widths = []
    await refineSharedWidths(entries, async (_work, width) => { widths.push(width); return candidate(width, 300) })
    assert(widths.length > 0)
    assert(widths.every(width => width >= 540 && width <= 640 && width % 5 === 0))
  }
  const controller = new AbortController()
  await assert.rejects(refineSharedWidths(refinementEntries(), async (_work, width) => {
    controller.abort(); return candidate(width, 300)
  }, { signal: controller.signal }), { name: 'AbortError' })
})

test('quality bounds prune only certified losers, including nonmonotonic pagination and narrow refinement wins', async () => {
  for (const winner of [540, 560, 640, 740]) {
    const measure = async width => candidate(width, 200, width < winner || width === winner + 5 ? 2 : 1,
      { totalCost: scoreNumberedFontCost(width) + (width === winner - 5 ? .01 : .15) })
    const exhaustive = await selectBestWidth(measure)
    const pruned = await selectBestWidth(measure, { prune: true })
    assert.deepEqual(pruned.best, exhaustive.best)
    assert(pruned.searchStats.requests <= exhaustive.searchStats.requests)
    for (const width of pruned.searchStats.skippedWidths) {
      assert(widthQualityUpperBound(width) < scoreWidthQuality(pruned.best))
    }
  }
  // One-page incumbents cannot certify a wider width with an equal upper bound.
  const ties = await selectBestWidth(async width => candidate(width, 200, 1,
    { totalCost: scoreNumberedFontCost(width === 540 ? 560 : width) }), { prune: true })
  assert(ties.candidates.some(c => c.width === 560))
  const multi = await selectBestWidth(async width => candidate(width, undefined, 2), { prune: true })
  assert.equal(multi.searchStats.skippedWidths.length, 0)
})

test('audited search retains all candidates even when pruning was requested', async () => {
  const result = await probeWidthCandidates(async width => candidate(width, 200), {
    prune: true, verify: async () => ({}),
  })
  assert.equal(result.searchStats.requests, 37)
  assert.deepEqual(result.searchStats.skippedWidths, [])
})

test('hierarchical search fills the original 20px grid before 5px refinement, retaining isolated winners', async () => {
  const widths = []
  const measure = async width => {
    widths.push(width)
    // A single winning width between the 40px samples must not be lost.
    return candidate(width, 200, width === 600 ? 1 : 2)
  }
  const result = await selectBestWidth(measure, { prune: true })
  assert.deepEqual(widths.slice(0, 5), [540, 580, 620, 660, 700])
  assert.equal(result.best.width, 600)
  assert(widths.includes(560) && widths.includes(600))
  assert(widths.slice(widthCandidates.length).every(width => width % 5 === 0))
})

test('lazy solo and shared searches preserve exhaustive packing across adversarial canonical scores', async () => {
  let state = 14215
  const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 2 ** 32 }
  for (let trial = 0; trial < 60; trial++) {
    const tables = Array.from({ length: 6 }, () => new Map(Array.from({ length: 37 }, (_, i) => {
      const width = 540 + 5 * i
      return [width, candidate(width, 80 + random() * 470, random() < .2 ? 2 : 1, {
        totalCost: scoreNumberedFontCost(width) + random() * 2, overlaps: random() < .03 ? ['ink'] : [],
      })]
    })))
    const full = [], lazy = [], requests = new Set()
    for (const [index, table] of tables.entries()) {
      const a = await selectBestWidth(async width => table.get(width))
      const b = await selectBestWidth(async width => table.get(width), { prune: true })
      assert.deepEqual(b.best, a.best)
      const settings = { title: String(index), section: index < 4 ? 'basics' : 'next', sharePage: index !== 3 || trial % 3 !== 0 }
      full.push({ ...settings, candidates: a.candidates })
      lazy.push({ ...settings, candidates: b.candidates })
      for (const c of b.candidates) requests.add(`${index}:${c.width}`)
    }
    const movableSections = trial % 2 ? new Set(['basics']) : new Set()
    await refineSharedWidths(full, async (work, width) => tables[Number(work.title)].get(width), { movableSections })
    await refineSharedWidths(lazy, async (work, width) => {
      const key = `${work.title}:${width}`
      assert(!requests.has(key), 'same score and width must never be measured twice')
      requests.add(key)
      return tables[Number(work.title)].get(width)
    }, { movableSections, prune: true })
    const a = optimizeScorebook(full, movableSections), b = optimizeScorebook(lazy, movableSections)
    assert.deepEqual(b.groups, a.groups)
    assert.deepEqual(b.metrics, a.metrics)
    assert.deepEqual(b.entries.map(e => e.title), a.entries.map(e => e.title))
    assert.deepEqual(lazy.map(e => chooseBestWidth(e.candidates)), full.map(e => chooseBestWidth(e.candidates)))
  }
})


test('measurement rejection preserves request counts and cancellation', async () => {
  const result = await selectBestWidth(async width => {
    if (width !== 540 && width !== 545) throw new WidthSearchPruned()
    return candidate(width, 200, 1, { totalCost: scoreNumberedFontCost(width) + .5 })
  }, { prune: true })
  assert.equal(result.best.width, 540)
  assert.equal(result.candidates.length, 2)
  assert(result.searchStats.requests > result.candidates.length)
  const controller = new AbortController()
  await assert.rejects(selectBestWidth(async () => {
    controller.abort(); throw new WidthSearchPruned()
  }, { prune: true, signal: controller.signal }), { name: 'AbortError' })
})


test('numbered additive cost includes paper and scans every 5px interval', async () => {
  const measure = async width => ({ width, pageCount: width === 655 ? 1 : 2, rows: 9, outside: [], overlaps: [],
    totalCost: width === 655 ? .6 : 1 + (width / 540) ** 2 - 1 })
  const exhaustive = await selectBestWidth(measure)
  const pruned = await selectBestWidth(measure, { prune: true })
  assert.equal(exhaustive.best.width, 655)
  assert.equal(exhaustive.best.pageCount, 1)
  assert.equal(pruned.best.width, 655)
  assert.equal(exhaustive.candidates.length, 37)
  assert.ok(pruned.searchStats.skippedWidths.length > 0)
})

test('numbered additive score includes paper cost and retains width tie breaking', () => {
  const candidate = (width, pageCount, totalCost) => ({ width, pageCount, totalCost, outside: [], overlaps: [] })
  assert.equal(chooseBestWidth([candidate(540, 1, .9), candidate(600, 4, .5)]).width, 540)
  assert.equal(chooseBestWidth([candidate(600, 4, .5), candidate(595, 4, .5)]).width, 595)
})

test('numbered pruning uses the normalized font curve and preserves a 560px winner', async () => {
  const fontCost = width => ((width - 540) / 180) ** 2
  const measure = async width => ({ width, pageCount: 1, rows: 8, outside: [], overlaps: [],
    fontSizeCost: fontCost(width), totalCost: fontCost(width) + (width === 540 ? .15 : width === 560 ? .01 : 1) })
  const exhaustive = await selectBestWidth(measure)
  const pruned = await selectBestWidth(measure, { prune: true })
  assert.equal(exhaustive.best.width, 560)
  assert.deepEqual(pruned.best, exhaustive.best)
  assert(pruned.searchStats.skippedWidths.includes(720))
})


test('full search finds an isolated safe fine width when every coarse render fails', async () => {
  for (const prune of [false, true]) {
    const result = await selectBestWidth(async width => {
      if (width !== 615) throw new Error('unrenderable at this width')
      return candidate(width, 100, 1, { totalCost: 1 })
    }, { prune })
    assert.equal(result.best.width, 615)
    assert.equal(result.searchStats.requests + result.searchStats.skippedWidths.length, 37)
  }
})

test('a group can be admitted only at an isolated fine width, even when all coarse widths fail', async () => {
  for (const prune of [false, true]) {
    const entries = ['A', 'B'].map(title => entry(title, widthCandidates.map(width => candidate(width, 900))))
    await refineSharedWidths(entries, async (_entry, width) => candidate(width, width === 615 ? 300 : 900), { prune })
    const result = optimizeScorebook(entries, new Set(['basics']))
    assert.deepEqual(result.groups, [{ start: 0, end: 2, width: 615, pageCount: 1 }])
  }
})

test('shared width jointly trades reading cost against actual page density', () => {
  // 540 has the better engraving score, but wastes much more of the page.
  const entries = ['A', 'B'].map(title => entry(title, [
    candidate(540, 120, 1, { totalCost: 0 }),
    candidate(600, 310, 1, { totalCost: .1 }),
    candidate(640, 900, 1, { totalCost: .5 }),
  ]))
  assert.equal(chooseBestWidth(entries[0].candidates).width, 540)
  for (const movable of [new Set(), new Set(['basics'])]) {
    const result = optimizeScorebook(entries, movable)
    assert.equal(result.groups[0].width, 600)
    assert.equal(result.metrics.readingCost, .1)
  }
  // Sufficient engraving loss outweighs the density benefit in the same objective.
  for (const work of entries) work.candidates.find(c => c.width === 600).totalCost = 5
  assert.equal(packScorebook(entries)[0].width, 540)
})

test('paper use takes priority over density and engraving cost in chapter packing', () => {
  const entries = ['A', 'B'].map(title => entry(title, [
    candidate(540, 400, 1, { totalCost: 0 }),
    candidate(600, 300, 1, { totalCost: 100 }),
    candidate(640, 900, 1, { totalCost: 100 }),
  ]))
  // Only 600px can share; its high cost still cannot justify an extra page.
  const result = optimizeScorebook(entries, new Set(['basics']))
  assert.equal(result.metrics.pages, 1)
  assert.equal(result.groups[0].width, 600)
})

test('solo-only works can move without preventing distant short works from pairing', () => {
  const entries = [entry('A', [candidate(580, 300)]),
    entry('solo', [candidate(580, 900)], { sharePage: false }), entry('B', [candidate(580, 300)])]
  const result = optimizeScorebook(entries, new Set(['basics']))
  assert.equal(result.metrics.pages, 2)
  assert.deepEqual(result.metrics.pageGroups.map(group => group.titles), [['A', 'B'], ['solo']])
  assert.equal(result.metrics.pageGroups.find(group => group.titles.includes('solo')).titles.length, 1)
})

test('all editorial chapters permit reordering', async () => {
  const { readFile } = await import('node:fs/promises')
  const plan = JSON.parse(await readFile(new URL('../config/scorebook/editorial-plan.json', import.meta.url), 'utf8'))
  assert(plan.sections.every(section => section.reorderForSharing === true))
})


test('additional pages can win on total cost and are not capped by the incumbent', async () => {
  const firstExtraPageCost = scorePageCost(2)
  const item = (width, pageCount, totalCost) => ({width,pageCount,totalCost,outside:[],overlaps:[]})
  assert.equal(chooseBestWidth([item(720,1,firstExtraPageCost + .1),item(560,2,0)]).width,560)
  assert.equal(chooseBestWidth([item(720,1,firstExtraPageCost - .1),item(560,2,0)]).width,720)
  const {best}=await selectBestWidth((width) => {
    return width===560 ? item(width,2,0) : item(width,1,firstExtraPageCost + .1)
  },{prune:true})
  assert.equal(best.width,560)
  assert.equal(best.pageCount,2)
})


test('production candidates are exact and never repeat the winner measurement', async () => {
  const { exactScoreWidthPolicy } = await import('@m3n/numbered-notation/layout')
  const widths = []
  const result = await selectBestWidth(async (width, policy) => {
    assert.equal(policy, exactScoreWidthPolicy)
    widths.push(width)
    return { width, pageCount: 1, rows: 4, totalCost: 0, outside: [], overlaps: [] }
  }, { prune: false, candidatePolicy: exactScoreWidthPolicy })
  assert.equal(result.best.width, 540)
  assert.equal(widths.length, 37)
  assert.equal(new Set(widths).size, 37)
})

test('exact search passes combined-score bounds while allowing additional pages', async () => {
  const { exactScoreWidthPolicy } = await import('@m3n/numbered-notation/layout')
  let incumbent
  const result = await selectBestWidth((width, policy) => {
    assert.deepEqual(policy.widthBound, incumbent && {width:incumbent.width,quality:scoreWidthQuality(incumbent)})
    const candidate = {width,pageCount:width===560 ? 2 : 1,totalCost:width===560 ? 0 : 2.1,rows:4,outside:[],overlaps:[]}
    if (!incumbent || scoreWidthQuality(candidate)>scoreWidthQuality(incumbent)
      || scoreWidthQuality(candidate)===scoreWidthQuality(incumbent) && width<incumbent.width) incumbent=candidate
    return candidate
  },{prune:true,candidatePolicy:exactScoreWidthPolicy})
  assert.equal(result.best.width,560)
  assert.equal(result.best.pageCount,2)
  assert.deepEqual(exactScoreWidthPolicy,{})
})


test('prepared exact search retains distant nonmonotonic winners and disposes all horizontal plans', async () => {
  const measure = async width => ({ width, pageCount: width === 715 ? 1 : 2, rows: 10, outside: [], overlaps: [],
    totalCost: 2 * ((width - 540) / 180) ** 2 + (width === 715 ? 0 : 3) })
  const expected = await selectBestWidth(measure)
  const disposed = [], completed = []
  const actual = await selectBestWidth(measure, {
    prune: true, candidatePolicy: exactScoreWidthPolicy,
    prepareCandidate: async width => ({
      lowerBound: () => 2 * ((width - 540) / 180) ** 2,
      complete: async policy => { completed.push([width, policy]); return measure(width) },
      dispose: () => disposed.push(width),
    }),
  })
  assert.deepEqual(actual.best, expected.best)
  assert.equal(disposed.length, 37)
  assert.equal(new Set(disposed).size, 37)
  assert.equal(new Set(completed.map(([width]) => width)).size, completed.length)
  assert.equal(completed[0][1], exactScoreWidthPolicy)
  assert(completed.slice(1).every(([,policy]) => policy.widthBound))
})

test('prepared exact search disposes completed and pending plans on cancellation', async () => {
  const controller = new AbortController(), disposed = []
  await assert.rejects(selectBestWidth(async width => ({width, pageCount: 2, rows: 10, outside: [], overlaps: [], totalCost: 10}), {
    prune: true, candidatePolicy: exactScoreWidthPolicy, signal: controller.signal,
    prepareCandidate: async width => ({ lowerBound: () => 0,
      complete: async () => { controller.abort(); return { width, pageCount: 1, outside: [], overlaps: [], totalCost: 1 } },
      dispose: () => disposed.push(width),
    }),
  }), { name: 'AbortError' })
  assert.equal(disposed.length, 37)
})


test('prepared exact search establishes an incumbent before preparing dominated widths', async () => {
  const events = []
  const result = await selectBestWidth(() => { throw new Error('Unexpected eager measurement') }, {
    prune: true, candidatePolicy: exactScoreWidthPolicy,
    prepareCandidate: async width => {
      events.push(['prepare', width])
      return {
        rowCount: 4,
        lowerBound: () => 0,
        complete: async () => {
          events.push(['complete', width])
          return { width, pageCount: 1, totalCost: 0, outside: [], overlaps: [] }
        },
        dispose: () => events.push(['dispose', width]),
      }
    },
  })
  assert.equal(result.best.width, 540)
  assert.deepEqual(events, [['prepare', 540], ['complete', 540], ['dispose', 540]])
  assert.equal(result.searchStats.preparedWidths, 1)
  assert.equal(result.searchStats.skippedWidths.length, 36)
})



test('prepared exact search refines page bounds only for competitive horizontal plans', async () => {
  const refined = [], completed = []
  const result = await selectBestWidth(() => { throw new Error('Unexpected eager measurement') }, {
    prune: true, candidatePolicy: exactScoreWidthPolicy,
    prepareCandidate: async width => ({
      rowCount: 100,
      horizontalLowerBound: width === 640 ? .5 : 3,
      lowerBound: () => { refined.push(width); return width === 640 ? .6 : 3 },
      complete: async () => {
        completed.push(width)
        return { width, pageCount: 1, totalCost: width === 640 ? .6 : 3, outside: [], overlaps: [] }
      },
    }),
  })
  assert.equal(result.best.width, 640)
  assert.deepEqual(refined, [640])
  assert.deepEqual(completed, [640])
  assert.equal(result.searchStats.refinedWidths, 1)
})


test('a failed page-bound refinement falls back to the exact candidate', async () => {
  const result = await selectBestWidth(() => { throw new Error('Unexpected eager measurement') }, {
    prune: true, candidatePolicy: exactScoreWidthPolicy,
    prepareCandidate: async width => ({
      rowCount: 100, horizontalLowerBound: width === 640 ? .5 : 3,
      lowerBound: () => { throw new Error('Unavailable page bound') },
      complete: async () => ({ width, pageCount: 1, totalCost: width === 640 ? .6 : 3, outside: [], overlaps: [] }),
    }),
  })
  assert.equal(result.best.width, 640)
})

test('short prepared plans reuse the pilot and retain eager exact search order', async () => {
  const measured = [], prepared = [], disposed = [], completed = []
  const value = width => ({ width, pageCount: width === 715 ? 1 : 2, rows: 8, outside: [], overlaps: [],
    totalCost: 2 * ((width - 540) / 180) ** 2 + (width === 715 ? 0 : 3) })
  const expected = await selectBestWidth(async width => { measured.push(width); return value(width) },
    { prune: true, candidatePolicy: exactScoreWidthPolicy })
  const actualWidths = []
  const actual = await selectBestWidth(async width => { actualWidths.push(width); return value(width) }, {
    prune: true, candidatePolicy: exactScoreWidthPolicy,
    prepareCandidate: async width => {
      prepared.push(width)
      return { rowCount: 8, horizontalLowerBound: 0, lowerBound: () => 0,
        complete: async () => { completed.push(width); return value(width) }, dispose: () => disposed.push(width) }
    },
  })
  assert.deepEqual(actual.best, expected.best)
  assert.deepEqual(actual.candidates, expected.candidates)
  assert.deepEqual(actualWidths, measured.filter(width => width !== 540))
  assert.deepEqual(prepared, [540])
  assert.deepEqual(completed, [540])
  assert.deepEqual(disposed, [540])
})

test('completed prepared widths release their plans before the next exact completion', async () => {
  const active = new Set(), disposed = [], completed = []
  await selectBestWidth(() => { throw new Error('Unexpected eager measurement') }, {
    prune: true, candidatePolicy: exactScoreWidthPolicy,
    prepareCandidate: async width => {
      active.add(width)
      return { rowCount: 100, horizontalLowerBound: 0, lowerBound: () => 0,
        complete: async () => {
          assert.equal(active.size, 37 - completed.length)
          for (const prior of completed) assert.equal(active.has(prior), false)
          completed.push(width)
          return { width, pageCount: 1, totalCost: 3, outside: [], overlaps: [] }
        }, dispose: () => { assert.equal(active.delete(width), true); disposed.push(width) } }
    },
  })
  assert.equal(completed.length, 37)
  assert.equal(disposed.length, 37)
  assert.equal(active.size, 0)
})

test('failed optional preparation and initial bounds retain the exact distant winner', async () => {
  for (const failure of ['prepare', 'bound']) {
    const measured = [], disposed = []
    const value = width => ({ width, pageCount: 1, totalCost: width === 570 ? .1 : 3, outside: [], overlaps: [] })
    const result = await selectBestWidth(async width => { measured.push(width); return value(width) }, {
      prune: true, candidatePolicy: exactScoreWidthPolicy,
      prepareCandidate: async width => {
        if (width === 570 && failure === 'prepare') throw new Error('Optional preparation failed')
        return { rowCount: 100, lowerBound: () => {
          if (width === 570) throw new Error('Optional initial bound failed')
          return 0
        }, complete: async () => value(width), dispose: () => disposed.push(width) }
      },
    })
    assert.equal(result.best.width, 570)
    assert.deepEqual(measured, failure === 'prepare' ? [570] : [])
    assert.equal(new Set(disposed).size, disposed.length)
  }
})
