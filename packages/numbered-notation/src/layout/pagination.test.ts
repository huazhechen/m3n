import { parseM3NDocument } from '@m3n/notation';
import { describe,expect,it } from 'vitest';
import { nativeLanePieces } from '../native-lanes.js';
import { layoutNativeScore, repaginateNativeLayout } from '../native-layout.js';
import { nativeSystemCore } from '../native-core.js';
import { paginateScoreBlocks, prepareScorePagination, fitSharedScorePage } from './pagination.js';
import { scoreVerticalSpacing } from './policy.js';
import type { ScoreInk, ScorePageBlock } from './geometry.js';
const options = { pageHeight: 400, margin: 20, gap: 10 };
it('applies section clearance after each retained collision constraint', () => {
    const blocks: ScorePageBlock[] = Array.from({ length: 8 }, (_, i) => ({
        height: i ? 10 : 30, core: { top: 0, bottom: 0 }, gapBefore: i === 1 ? 40 : 0,
        ink: [{ left: 0, right: 100, top: 0, bottom: i ? 10 : 30 }],
    }));
    const vertical = scoreVerticalSpacing();
    const settings = { pageHeight: 1000, margin: 16, gap: vertical.minimum, vertical };
    expect(prepareScorePagination(blocks, { immutableBlocks: true })(settings))
        .toEqual(prepareScorePagination(blocks)(settings));
});
it('keeps compiled collision constraints identical to the complete sweep', () => {
    let seed = 73519;
    const random = () => { seed = seed * 48271 % 2147483647; return seed / 2147483647; };
    for (let sample = 0; sample < 60; sample++) {
        const blocks: ScorePageBlock[] = [{ height: 20, atRowGap: gap => ({ height: 20 + gap / 3,
            ink: [{ left: 0, right: 100, top: 0, bottom: 20 + gap / 3 }] }) }];
        for (let i = 0; i < 8 + sample % 16; i++) {
            const top = -4 - random() * 12, bottom = 4 + random() * 12;
            const left = random() * 70;
            const ink = [{ left: 0, right: 100, top, bottom },
                { left, right: left + 10, top: top - random() * 65, bottom: bottom + random() * 65 }];
            blocks.push({ height: Math.max(...ink.map(piece => piece.bottom)) - Math.min(...ink.map(piece => piece.top)),
                core: { top, bottom }, ink, resolvedInk: true, lyricLayers: i % 3,
                pageTurnBefore: i % 5 ? undefined : .1, gapBefore: i % 4 ? 0 : 7,
                boundaryInk: i % 3 ? undefined : [{ left: 0, right: 30, top, bottom }],
                edgeInk: i % 4 ? undefined : [{ left: 50, right: 70, top, bottom, gap: 25 }] });
        }
        const sources = blocks.map((block, i) => i % 3 ? () => block : block);
        const vertical = scoreVerticalSpacing();
        const settings = { pageHeight: 320 + sample % 3 * 120, margin: 16, gap: vertical.minimum, vertical,
            headerGap: 8, headerGapRatio: sample % 2 ? undefined : 2 / 3 };
        const complete = prepareScorePagination(sources)(settings);
        const compiled = prepareScorePagination(sources, { immutableBlocks: true })(settings);
        expect(compiled).toEqual(complete);
    }
});
it('preserves minimum-gap dominance through unequal lyric stretching', () => {
    const blocks: ScorePageBlock[] = Array.from({ length: 12 }, (_, i) => ({
        height: 37, core: { top: 0, bottom: 10 }, lyricLayers: i % 3 === 0 ? 8 : i % 3,
        ink: [{ left: 0, right: 100, top: -9, bottom: 28 }], resolvedInk: true,
        gapBefore: i % 4 === 0 ? 3 : 0,
    }));
    const vertical = scoreVerticalSpacing();
    const complete = prepareScorePagination(blocks);
    const compiled = prepareScorePagination(blocks, { immutableBlocks: true });
    for (const pageHeight of [190, 340, 420, 560, 1000]) {
        const settings = { pageHeight, margin: 10, gap: vertical.minimum, vertical };
        expect(compiled(settings)).toEqual(complete(settings));
    }
});
describe('native measured-block pagination', () => {
    it('keeps the header and all pages at natural gaps, leaving unused space below', () => {
        const result = paginateScoreBlocks([{ height: 60 }, { height: 100 }, { height: 100 }, { height: 200 }], options);
        expect(result.heights).toEqual([400, 400]);
        expect(result.positions.map(position => position.page)).toEqual([0, 0, 0, 1]);
        expect(result.positions[1]!.top).toBe(90);
        expect(result.positions[2]!.top).toBe(200);
        expect(result.positions[3]!.top).toBe(20);
    });
    it('retains fixed gaps when a later block moves to another page', () => {
        const result = paginateScoreBlocks([{ height: 100 }, { height: 100 }, { height: 200 }], options);
        expect(result.positions.map(position => position.top)).toEqual([20, 130, 20]);
    });
    it('omits a section gap at the start of a page', () => {
        const result = paginateScoreBlocks([{ height: 280 }, { height: 100, gapBefore: 30 }], options);
        expect(result.positions[1]).toEqual({ page: 1, top: 20 });
    });
    it('uses natural height in continuous mode and rejects an unplaceable block', () => {
        expect(paginateScoreBlocks([{ height: 60 }, { height: 100 }], { ...options, pageHeight: Infinity }).heights).toEqual([210]);
        expect(() => paginateScoreBlocks([{ height: 361 }], options)).toThrow('单个谱行');
    });
});
it('fits paged core gaps while keeping core defaults at the 0.5em minimum', () => {
    const document = parseM3NDocument('{4/4}\nN: ' + Array.from({ length: 30 }, () => '1 2 3 4 |').join(' '));
    const options = { width: 320, paged: true };
    const natural = layoutNativeScore(document, options);
    const continuous = layoutNativeScore(document, { ...options, paged: false });
    expect(natural.pages.length).toBeGreaterThan(1);
    const step = (layout: ReturnType<typeof layoutNativeScore>) => {
        const [first, second] = layout.systems;
        const before = nativeLanePieces(first!, layout.measurer, true).get(first!.lanes[0]!.id)!;
        const after = nativeLanePieces(second!, layout.measurer, true).get(second!.lanes[0]!.id)!;
        return second!.lanes[0]!.y + Math.min(...after.map(r => r.top)) - first!.lanes[0]!.y - Math.max(...before.map(r => r.bottom));
    };
    expect(step(natural)).toBeGreaterThanOrEqual(natural.pages[0]!.coreGap! - 1e-6);
    for (const page of natural.pages) {
        expect(page.coreGap).toBeGreaterThanOrEqual(12);
        expect(page.coreGap).toBeLessThanOrEqual(36 + 1e-6);
    }
    expect(continuous.pages[0]!.coreGap).toBeCloseTo(12);
    expect(step(continuous)).toBeCloseTo(16.8);
    for (const width of [320, 600, 800, 1000]) {
        const paged = layoutNativeScore(document, { width, paged: true });
        const continuous = layoutNativeScore(document, { width, paged: false });
        expect(paged.systems).toHaveLength(continuous.systems.length);
        paged.systems.forEach((system, index) => {
            const counterpart = continuous.systems[index]!;
            expect(system.bottom - system.top).toBeCloseTo(counterpart.bottom - counterpart.top);
            const previous = paged.systems[index - 1];
            if (previous?.page === system.page)
                expect(system.lanes[0]!.y - previous.lanes[0]!.y).toBeGreaterThanOrEqual(28 - 1e-6);
        });
    }
});
it('uses 24px core clearance and 12px ornament clearance without combining remote extremes', () => {
    const block = (left: number, top: number, bottom: number) => ({ height: bottom - top, baseline: 0, core: { top: -2, bottom: 2 }, ink: [{ left, right: left + 10, top, bottom }] });
    const overlapping = paginateScoreBlocks([block(0, -8, 20), block(0, -18, 4)], { ...options, elastic: true, gap: 24 });
    expect(overlapping.positions[1]!.top - overlapping.positions[0]!.top).toBe(50);
    const remote = paginateScoreBlocks([block(0, -20, 40), block(100, -40, 2)], { ...options, elastic: true, gap: 24 });
    expect(remote.positions[1]!.top - remote.positions[0]!.top).toBe(28);
});
it('reserves the entire core even without horizontal overlap and resets at page starts', () => {
    const blocks = [
        { height: 35, baseline: 2, core: { top: 0, bottom: 35 }, ink: [{ left: 0, right: 10, top: 0, bottom: 35 }] },
        { height: 4, baseline: 2, core: { top: 0, bottom: 4 }, ink: [{ left: 100, right: 110, top: 0, bottom: 4 }] },
    ];
    const continuous = paginateScoreBlocks(blocks, { pageHeight: Infinity, margin: 10, gap: 24, elastic: true });
    expect(continuous.positions[1]!.top - continuous.positions[0]!.top).toBe(59);
    const paged = paginateScoreBlocks(blocks, { pageHeight: 70, margin: 10, gap: 24, elastic: true });
    expect(paged.positions).toEqual([{ page: 0, top: 10 }, { page: 1, top: 10 }]);
});

it('uses the same row parameter after lyric and non-lyric rows, including repagination', () => {
    const music = '{4/4}\nN: 1 2 3 4 | {br} 1 2 3 4 | {br} 1 2 3 4 |||';
    const layout = layoutNativeScore(parseM3NDocument(music + '\nL: 春风花开 _ _ _ _ 山间流水'), { width: 600, paged: false, minimumNoteGap: 9 });
    const gaps = () => layout.systems.slice(1).map((system, index) =>
        nativeSystemCore(system, layout.measurer)!.top - nativeSystemCore(layout.systems[index]!, layout.measurer)!.bottom);
    expect(layout.systems).toHaveLength(3);
    const continuousGaps = gaps();
    expect(layout.pages[0]!.coreGap).toBe(12);
    expect(continuousGaps[0]).toBeGreaterThan(12);
    expect(continuousGaps[1]).toBeGreaterThanOrEqual(12);
    repaginateNativeLayout(layout, true);
    // A roomy page can still stretch both gaps to the configured ceiling.
    expect(layout.pages[0]!.coreGap).toBe(36);
    gaps().forEach(gap => expect(gap).toBeGreaterThanOrEqual(36 - 1e-6));
    repaginateNativeLayout(layout, false);
    gaps().forEach((gap, index) => expect(gap).toBeCloseTo(continuousGaps[index]!));
});



it('fits lyric gaps between 0.75em and the unchanged maximum while preserving collision clearance', () => {
    const block = { height: 20, baseline: 0, core: { top: 0, bottom: 20 }, coreGapScale: 2 / 3,
        ink: [{ left: 0, right: 10, top: 0, bottom: 20 }] };
    const result = paginateScoreBlocks([block, block, block], { pageHeight: 110, margin: 0, gap: 28.8, maxGap: 31.68, elastic: true });
    expect(result.positions.map(position => position.page)).toEqual([0, 0, 0]);
    expect(result.positions[1]!.top - result.positions[0]!.top - 20).toBeCloseTo(25);
    expect(result.positions[2]!.top + 20).toBeCloseTo(110);
    const ornament = { ...block, core: { top: 0, bottom: 0 }, ink: [{ left: 0, right: 10, top: 0, bottom: 40 }] };
    const collision = paginateScoreBlocks([ornament, block], { pageHeight: Infinity, margin: 0, gap: 28.8, elastic: true });
    expect(collision.positions[1]!.top - collision.positions[0]!.top).toBeCloseTo(49.6);
    const ordinary = paginateScoreBlocks([{ ...ornament, coreGapScale: 1 }, block], { pageHeight: Infinity, margin: 0, gap: 28.8, elastic: true });
    expect(ordinary.positions[1]!.top - ordinary.positions[0]!.top).toBeCloseTo(54.4);
});

it('reuses immutable ink constraints without retaining page membership or fitted gaps', () => {
    const blocks = Array.from({ length: 8 }, (_, index) => ({ height: 48, baseline: 20,
        core: { top: 8, bottom: 30 }, coreGapScale: index % 2 ? .6 : 1,
        gapBefore: index % 3 ? 0 : 9,
        ink: [{ left: 0, right: 40, top: 0, bottom: 48 }, { left: 45, right: 60, top: 12, bottom: 55 }],
        boundaryInk: [{ left: 80, right: 90, top: -4, bottom: 5 }],
    }))
    const paginate = prepareScorePagination(blocks)
    for (const pageHeight of [Infinity, 300, 900, 300, Infinity]) for (const gap of [16, 24]) {
        const options = { pageHeight, margin: 12, gap, maxGap: gap * 1.1, elastic: true }
        expect(paginate(options)).toEqual(paginateScoreBlocks(blocks, options))
        expect(prepareScorePagination(blocks,{immutableBlocks:true})(options)).toEqual(paginate(options))
        // The same cached blocks can have different local indices in a new plan.
        expect(prepareScorePagination(blocks.slice(2),{immutableBlocks:true})(options))
          .toEqual(prepareScorePagination(blocks.slice(2))(options))
    }
    expect(() => paginate({ pageHeight: 40, margin: 12, gap: 16 })).toThrow('单个谱行')
})

it('keeps inline-section core clearance at 1.5em through lyric tightening and page fitting', () => {
    const block = { height: 20, baseline: 0, core: { top: 0, bottom: 20 }, coreGapScale: 2 / 3,
        ink: [{ left: 0, right: 20, top: 0, bottom: 20 }] };
    const paginate = prepareScorePagination([block, { ...block, coreGapBefore: 36 }]);
    for (const pageHeight of [Infinity, 400]) {
        const result = paginate({ pageHeight, margin: 0, gap: 28.8, maxGap: 31.68 });
        expect(result.positions[1]!.top - result.positions[0]!.top - 20).toBeCloseTo(36);
    }
    // A section beginning on a new page gets no inter-system clearance.
    expect(paginate({ pageHeight: 60, margin: 0, gap: 28.8 }).positions[1]).toEqual({ page: 1, top: 0 });
});
it('uses half the section core clearance for protruding decoration collisions', () => {
    const upper = { height: 50, baseline: 0, core: { top: 0, bottom: 20 },
        ink: [{ left: 0, right: 20, top: 0, bottom: 50 }] };
    const lower = { height: 20, baseline: 0, core: { top: 0, bottom: 20 }, coreGapBefore: 36,
        ink: [{ left: 0, right: 20, top: 0, bottom: 20 }] };
    const result = prepareScorePagination([upper, lower])({ pageHeight: Infinity, margin: 0, gap: 28.8 });
    expect(result.positions[1]!.top - result.positions[0]!.top - 50).toBeCloseTo(18);
});

it('matches exhaustive primitive collisions even when a remote row reaches past its neighbours', () => {
    let seed = 4721;
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    for (let trial = 0; trial < 80; trial++) {
        const blocks = Array.from({ length: 12 }, () => ({
            height: 200, baseline: 0, core: { top: -5, bottom: 5 },
            ink: Array.from({ length: 8 }, () => {
                const left = random() * 300, top = -10 - random() * 100;
                return { left, right: left + 2 + random() * 30, top, bottom: 10 + random() * 100 };
            }),
        }));
        const baselines: number[] = [];
        for (const [index, block] of blocks.entries()) {
            let baseline = 10 - Math.min(0, ...block.ink.map(piece => piece.top));
            if (index) baseline = Math.max(baseline, baselines[index - 1]! + 10 + 24);
            for (let before = 0; before < index; before++)
                for (const above of blocks[before]!.ink) for (const below of block.ink)
                    if (above.left < below.right && above.right > below.left)
                        baseline = Math.max(baseline, baselines[before]! + above.bottom - below.top + 24 * .5);
            baselines.push(baseline);
        }
        const actual = prepareScorePagination(blocks, { })({ pageHeight: Infinity, margin: 10, gap: 24 });
        expect(actual.positions.map(position => position.top)).toEqual(baselines);
    }
});


it('shares exact fixed attachment clearance with remote-row checks and baseline normalization', () => {
    const upper = { height: 100, baseline: 10, core: { top: 10, bottom: 20 },
        ink: [{ left: 0, right: 20, top: 10, bottom: 20 }],
        boundaryInk: [{ left: 100, right: 120, top: 10, bottom: 110 }],
        edgeInk: [{ left: 100, right: 120, top: 10, bottom: 110, gap: 7 }] };
    const middle = { height: 10, core: { top: 0, bottom: 10 },
        ink: [{ left: 30, right: 50, top: 0, bottom: 10 }] };
    const lower = { height: 10, core: { top: 0, bottom: 10 },
        ink: [{ left: 100, right: 120, top: 0, bottom: 10 }] };
    const result = prepareScorePagination([upper, middle, lower])({ pageHeight: Infinity, margin: 0, gap: 20 });
    expect(result.positions.map(position => position.top)).toEqual([-10, 30, 107]);
    // The fixed 7px clearance is independent of the 0.5 * core-gap rule.
    expect(prepareScorePagination([upper, lower])({ pageHeight: Infinity, margin: 0, gap: 40 }).positions[1]!.top).toBe(107);
});

it('preserves exhaustive remote collisions with fixed clearances on both rows', () => {
    let seed = 88131;
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    const piece = () => {
        const left = Math.floor(random() * 100), top = -Math.floor(random() * 80);
        return { left, right: left + 1 + Math.floor(random() * 30), top, bottom: Math.floor(random() * 100) };
    };
    for (let trial = 0; trial < 80; trial++) {
        const blocks: ScorePageBlock[] = Array.from({ length: 12 }, () => ({
            height: 200, baseline: Math.floor(random() * 20), core: { top: -5, bottom: 5 },
            ink: Array.from({ length: 6 }, piece), boundaryInk: [piece()],
            edgeInk: Array.from({ length: 3 }, () => ({ ...piece(), gap: Math.floor(random() * 80) })),
        }));
        const normalized = blocks.map(block => {
            const shift = <T extends ScoreInk>(p: T): T => ({ ...p, top: p.top - block.baseline!, bottom: p.bottom - block.baseline! });
            const ink = block.ink!.map(shift), boundary = block.boundaryInk!.map(shift), edge = block.edgeInk!.map(shift);
            return { ink, boundary, edge, top: Math.min(0, ...[...ink, ...boundary, ...edge].map(p => p.top)) };
        });
        const baselines: number[] = [];
        const separation = (upper: readonly ScoreInk[], lower: readonly ScoreInk[]) => {
            let result = -Infinity;
            for (const a of upper) for (const b of lower)
                if (a.left < b.right && a.right > b.left) result = Math.max(result, a.bottom - b.top);
            return result;
        };
        for (const [index, block] of normalized.entries()) {
            let baseline = 10 - block.top;
            if (index) baseline = Math.max(baseline, baselines[index - 1]! + 5 - blocks[index - 1]!.baseline! + 5 + blocks[index]!.baseline! + 24);
            for (let before = 0; before < index; before++) {
                const upper = normalized[before]!;
                const collision = separation(upper.ink, block.ink);
                const edge = Math.max(separation([...upper.ink, ...upper.boundary], block.edge.map(p => ({ ...p, top: p.top - p.gap }))),
                    separation(upper.edge.map(p => ({ ...p, bottom: p.bottom + p.gap })), block.ink));
                baseline = Math.max(baseline, baselines[before]! + Math.max(collision + 12, edge));
            }
            baselines.push(baseline);
        }
        const result = prepareScorePagination(blocks, { immutableBlocks: true })({ pageHeight: Infinity, margin: 10, gap: 24 });
        result.positions.forEach((position, index) => expect(position.top + blocks[index]!.baseline!).toBeCloseTo(baselines[index]!, 9));
    }
});


it('fits dynamic header geometry and its outside gap using the same N', () => {
  const header = (n: number) => ({height:10+n,ink:[{left:0,right:100,top:0,bottom:10+n}]})
  const row = {height:20,core:{top:0,bottom:20},ink:[{left:0,right:100,top:0,bottom:20}]}
  const result = prepareScorePagination([{...header(18),atRowGap:header},row])({pageHeight:80,margin:0,gap:18,vertical:{minimum:18,comfortable:27,maximum:36},headerGapRatio:2/3})
  // 10+N header, 2N/3 outside clearance and a 20px music row exactly fill 80px.
  expect(result.heights).toHaveLength(1)
  expect(result.coreGaps[0]).toBeCloseTo(30,5)
  expect(result.positions[1]!.top+20).toBeCloseTo(80,5)
})

it('treats a header taller than the page at high N as an infeasible probe', () => {
  const header=(n:number)=>({height:3*n,ink:[{left:0,right:10,top:0,bottom:3*n}]})
  const result=prepareScorePagination([{...header(18),atRowGap:header}])({pageHeight:75,margin:0,gap:18,vertical:{minimum:18,comfortable:27,maximum:36},headerGapRatio:2/3})
  expect(result.heights).toHaveLength(1)
  expect(result.coreGaps[0]).toBeCloseTo(25,5)
})

it.each([24,26])('fits a shared page with one N across every member at music size %s', music => {
  const spacing={minimum:music*.75,comfortable:music*1.125,maximum:music*1.5}
  const heights=[(n:number)=>40+2*n,(n:number)=>70+n]
  const result=fitSharedScorePage(heights,220,spacing)
  expect(result.coreGap).toBeCloseTo(110/4.2,5)
  expect(result.scoreGap).toBeCloseTo(result.coreGap*1.2)
  expect(heights.reduce((sum,height)=>sum+height(result.coreGap),result.scoreGap)).toBeLessThanOrEqual(220)
  expect(heights.reduce((sum,height)=>sum+height(result.coreGap+.001),(result.coreGap+.001)*1.2)).toBeGreaterThan(220)
})

it('resolves lazy rows once and stops at an exact minimum-prefix page ceiling', () => {
  const row = (): ScorePageBlock => ({ height: 30, core: { top: 0, bottom: 30 }, ink: [{ left: 0, right: 100, top: 0, bottom: 30 }] })
  const made: number[] = []
  const sources = Array.from({ length: 8 }, (_, index) => () => { made.push(index); return row() })
  const fit = { pageHeight: 100, margin: 0, gap: 20, vertical: { minimum: 20, comfortable: 30, maximum: 40 } }
  expect(() => prepareScorePagination(sources)( { ...fit, pageCeiling: 1 })).toThrow('页数上限')
  expect(made).toEqual([0, 1, 2])
  made.length = 0
  const lazy = prepareScorePagination(sources, { immutableBlocks: true })
  const eager = prepareScorePagination(Array.from({ length: 8 }, row), { immutableBlocks: true })
  for (const pageHeight of [100, 175, 800]) {
    expect(lazy({ ...fit, pageHeight })).toEqual(eager({ ...fit, pageHeight }))
    expect(made).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
  }
})

it('keeps dynamic headers and exact coordinates identical with lazy musical rows', () => {
  const header = { height: 12, atRowGap: (n: number) => ({ height: n / 3, ink: [{ left: -Infinity, right: Infinity, top: -2, bottom: n / 3 }] }) }
  const rows = Array.from({ length: 13 }, (_, i): ScorePageBlock => ({
    height: 40, baseline: 11.1234, core: { top: -2.1234, bottom: 17.9876 }, gapBefore: i % 3 ? 0 : 7.123,
    ink: [{ left: i % 2 * 12, right: 25, top: -8.234, bottom: 30.345 }],
    boundaryInk: [{ left: 25, right: 28, top: -10.123, bottom: 7.234 }],
    edgeInk: [{ left: 0, right: 4, top: -9.123, bottom: 31.234, gap: 2.345 }],
  }))
  const eager = prepareScorePagination([header, ...rows], { immutableBlocks: true })
  const lazy = prepareScorePagination([header, ...rows.map(row => () => row)], { immutableBlocks: true })
  for (const pageHeight of [125, 200, 350, Infinity]) {
    const options = { pageHeight, margin: 4.123, gap: 12.456, headerGapRatio: 2 / 3,
      vertical: { minimum: 12.456, comfortable: 18.234, maximum: 24.789 } }
    expect(lazy(options)).toEqual(eager(options))
  }
})

it.each(['numbered', 'staff'] as const)('scores shared N independently of required ink clearance for %s', notation => {
  const vertical = scoreVerticalSpacing(notation), n = vertical.minimum
  const row = (bottom: number): ScorePageBlock => ({ resolvedInk: true,
    height: bottom, baseline: 7, core: {top: 7, bottom: 17},
    ink: [{left: 0, right: 20, top: 7, bottom: 7 + bottom}],
  })
  // First gap is enlarged by ink avoidance, second stays at N. The page
  // fits exactly at minimum N. Both pairs share its configured crowding cost,
  // even though mandatory ink avoidance enlarges the first actual gap.
  const result = prepareScorePagination([row(40), row(10), row(10)])({
    pageHeight: 60 + 1.5 * n, margin: 0, gap: n, vertical,
  })
  expect(result.heights).toHaveLength(1)
  expect(result.coreGaps[0]).toBeCloseTo(n, 5)
  expect(result.positions[1]!.top - result.positions[0]!.top - 10).toBeGreaterThan(vertical.comfortable)
  expect(result.positions[2]!.top - result.positions[1]!.top - 10).toBeCloseTo(n, 5)
  const expandedGap = 30 + .5 * n
  expect(result.positions[1]!.top - result.positions[0]!.top - 10).toBeCloseTo(expandedGap, 5)
  expect(result.verticalCost).toBeGreaterThan(0)
})

it('does not score N when headers and page breaks leave no adjacent musical rows', () => {
  const vertical = scoreVerticalSpacing('staff')
  const row: ScorePageBlock = {height: 40, core: {top: 0, bottom: 10}, ink: [{left: 0, right: 20, top: 0, bottom: 40}]}
  const header: ScorePageBlock = {height: 5, ink: [{left: 0, right: 20, top: 0, bottom: 5}]}
  const result = prepareScorePagination([header, row, row])({pageHeight: 60, margin: 0, gap: 15, vertical})
  expect(result.heights).toHaveLength(2)
  expect(result.verticalCost).toBe(0)
})


it.each([5, 7, 9, 13])('publishes complete coordinates after page-count-only probes for %s synthetic rows', count => {
  const row = () => ({height:10,core:{top:0,bottom:10},ink:[{left:0,right:100,top:0,bottom:10}]})
  const expectedGap = count === 5 || count === 9 ? 12.5 : 5
  const perPage = expectedGap === 5 ? 7 : 5
  const result = prepareScorePagination(Array.from({length:count}, row))({
    pageHeight:100,margin:0,gap:5,vertical:{minimum:5,comfortable:12.5,maximum:20},
  })
  expect(result.heights).toEqual(Array(Math.ceil(count / perPage)).fill(100))
  expect(result.coreGaps).toEqual(Array(result.heights.length).fill(expectedGap))
  expect(result.positions).toEqual(Array.from({length:count}, (_, index) => ({
    page:Math.floor(index / perPage),top:(index % perPage) * (10 + expectedGap),
  })))
})

it('retains the original fitting grid for immutable rows with changing page membership', () => {
  let seed = 8723, probes = 0, originalProbes = 0, optimizedProbes = 0
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32 }
  for (let sample = 0; sample < 36; sample++) {
    const header: ScorePageBlock = {height: 6, atRowGap: n => {
      probes++
      return {height: 6 + n / 3,
        ink: [{left: -Infinity, right: Infinity, top: 0, bottom: Math.round((6 + n / 3) * 1000) / 1000}]}
    }}
    const rows: ScorePageBlock[] = Array.from({length: 8 + sample % 13}, (_, index) => {
      const axis = random() * 7, top = -random() * 9, bottom = 12 + random() * 15
      return {height: bottom - top, baseline: axis, core: {top: axis - 2, bottom: axis + 8},
        gapBefore: index % 4 === 0 ? 3 : 0,
        ink: [{left: index % 2 * 30, right: 80, top: axis + top, bottom: axis + bottom}],
        edgeInk: [{left: 0, right: 10, top: axis - 5, bottom: axis - 2, gap: 4}]}
    })
    const sources = [header, ...rows]
    const reference = prepareScorePagination(sources)
    const cached = prepareScorePagination(sources, {immutableBlocks: true})
    for (const pageHeight of [120, 190, 320, 190]) {
      const options = {pageHeight, margin: 4.123, gap: 5, headerGapRatio: 2 / 3,
        vertical: {minimum: 5, comfortable: 12.5, maximum: 20}}
      const before = probes
      const expected = reference(options)
      const middle = probes
      expect(cached(options)).toEqual(expected)
      originalProbes += middle - before
      optimizedProbes += probes - middle
    }
  }
  expect(optimizedProbes).toBeLessThan(originalProbes)
})

it('matches fresh single-gap solves after reusing static records with dynamic headers', () => {
  const sources: ScorePageBlock[] = [{ height: 8, atRowGap: n => ({ height: n / 2,
    ink: [{ left: -Infinity, right: Infinity, top: -3, bottom: n / 2 }] }) },
  ...Array.from({ length: 17 }, (_, index) => ({ height: 27, baseline: index % 3,
    core: { top: -2, bottom: 9 }, gapBefore: index % 5 === 0 ? 3 : 0,
    ink: [{ left: index % 2 * 25, right: 90, top: -7, bottom: 20 + index % 4 }] }))]
  const vertical = { minimum: 5, comfortable: 12.5, maximum: 20 }
  for (const pageHeight of [130, 210, 130]) {
    const options = { pageHeight, margin: 4.123, gap: 5, headerGapRatio: 2 / 3 }
    const atGap = (n: number) => prepareScorePagination(sources)({ ...options,
      vertical: { minimum: n, comfortable: n, maximum: n } })
    const pages = atGap(vertical.minimum).heights.length
    let low = vertical.minimum, high = vertical.maximum
    if (atGap(high).heights.length === pages) low = high
    else for (let iteration = 0; iteration < 24; iteration++) {
      const middle = (low + high) / 2
      if (atGap(middle).heights.length <= pages) low = middle
      else high = middle
    }
    const expected = atGap(low)
    const actual = prepareScorePagination(sources, { immutableBlocks: true })({ ...options, vertical })
    expect(actual.positions).toEqual(expected.positions)
    expect(actual.heights).toEqual(expected.heights)
    expect(actual.coreGaps).toEqual(Array(pages).fill(low))
  }
})

it('falls back to the original fitting grid when an additional probe is unavailable', () => {
  const originalGaps = new Set<number>()
  const headerAt = (n: number): ScorePageBlock => ({height: n, ink: [{left: 0, right: 100, top: 0, bottom: n}]})
  const row: ScorePageBlock = {height: 10, core: {top: 0, bottom: 10}, ink: [{left: 0, right: 100, top: 0, bottom: 10}]}
  const rows = Array.from({length: 8}, () => row)
  const options = {pageHeight: 200, margin: 0, gap: 5, headerGapRatio: 2 / 3,
    vertical: {minimum: 5, comfortable: 12.5, maximum: 20}}
  const expected = prepareScorePagination([{...headerAt(5), atRowGap: n => {
    originalGaps.add(n)
    return headerAt(n)
  }}, ...rows])(options)
  let failedProbes = 0
  const actual = prepareScorePagination([{...headerAt(5), atRowGap: n => {
    if (!originalGaps.has(n)) { failedProbes++; throw new Error('Additional probe unavailable') }
    return headerAt(n)
  }}, ...rows], {immutableBlocks: true})(options)
  expect(failedProbes).toBe(1)
  expect(actual).toEqual(expected)
})


describe('non-final page whitespace cost', () => {
  it.each([false, true])('charges unused space only before the final page and excludes fixed margins, elastic=%s', elastic => {
    const block = (height: number): ScorePageBlock => ({ height, core: { top: 0, bottom: height },
      ink: [{ left: 0, right: 10, top: 0, bottom: height }] })
    const options = { pageHeight: 200, margin: 20, gap: 10, elastic,
      ...(elastic ? { vertical: { minimum: 10, comfortable: 10, maximum: 10 } } : {}) }
    expect(paginateScoreBlocks([block(160)], options).bottomWhitespaceCost).toBe(0)
    expect(paginateScoreBlocks([block(0)], options).bottomWhitespaceCost).toBe(0)
    const twoPages = paginateScoreBlocks([block(80), block(80)], options)
    expect(twoPages.heights).toHaveLength(2)
    expect(twoPages.bottomWhitespaceCost).toBeCloseTo(1 / 2)
    const threePages = paginateScoreBlocks([block(80), block(80), block(80)], options)
    expect(threePages.bottomWhitespaceCost).toBeCloseTo(1)
    const continuous = paginateScoreBlocks([block(80)], { ...options, pageHeight: Infinity })
    expect(continuous.bottomWhitespaceCost).toBe(0)
  })

  it('uses the lowest actual ink across all rows, including a tall earlier row', () => {
    const blocks: ScorePageBlock[] = [
      { height: 100, core: { top: 0, bottom: 10 }, ink: [{ left: 0, right: 10, top: 0, bottom: 100 }] },
      { height: 1, core: { top: 0, bottom: 1 }, ink: [{ left: 100, right: 110, top: 0, bottom: 1 }] },
    ]
    const result = paginateScoreBlocks(blocks, { pageHeight: 300, margin: 0, gap: 10, elastic: true,
      vertical: { minimum: 10, comfortable: 10, maximum: 10 } })
    expect(result.positions[1]!.top).toBeLessThan(100)
    expect(result.bottomWhitespaceCost).toBe(0)
  })
})

it('reuses immutable header probes without mixing different gaps or distant collisions', () => {
  const vertical = scoreVerticalSpacing()
  let calls = 0
  const header = { height: 10, atRowGap(gap: number) {
    calls++
    return { height: 10 + gap, ink: [{ left: 0, right: 10, top: 0, bottom: 10 + gap }] }
  } }
  const blocks = [header, ...Array.from({ length: 10 }, (_, i) => ({
    height: 10, core: { top: 0, bottom: 10 }, lyricLayers: i % 3,
    ink: [{ left: i % 3 * 20, right: i % 3 * 20 + 10, top: 0, bottom: i === 0 ? 160 : 10 }],
  }))]
  const options = { pageHeight: 420, margin: 10, vertical, gap: vertical.minimum, headerGapRatio: 2 / 3 }
  const expected = prepareScorePagination(blocks)(options)
  calls = 0
  expect(prepareScorePagination(blocks, { immutableBlocks: true })(options)).toEqual(expected)
  const first = calls
  expect(first).toBeGreaterThan(1)
  expect(prepareScorePagination(blocks, { immutableBlocks: true })(options)).toEqual(expected)
  expect(calls).toBe(first)
  expect(expected.positions[4]!.top - expected.positions[1]!.top).toBeGreaterThan(160)
})

it('scores single-page compression from adjacent ink geometry', () => {
  const rows = Array.from({ length: 4 }, (_, i) => ({ height: 10, resolvedInk:true, core: { top: 0, bottom: 10 },
    lyricLayers: i % 2, ink: [{ left: 0, right: 10, top: 0, bottom: 10 }] }))
  const fit = prepareScorePagination(rows, { immutableBlocks: true })
  const options = { pageHeight: 81, margin: 0, gap: 12, vertical: scoreVerticalSpacing() }
  const exact = fit(options)
  expect(exact.verticalCost).toBeGreaterThan(0)
  expect(fit(options)).toEqual(exact)
})

it('preserves every binary fit decision for alternative page turns', () => {
  const blocks: ScorePageBlock[] = Array.from({ length: 19 }, (_, i) => ({
    height: 23, pageTurnBefore: i % 4 ? 0.5 : 0, core: { top: 0, bottom: 16 },
    ink: [{ left: 0, right: 100, top: -i % 3, bottom: 18 + i % 5 }],
  }))
  const reference = prepareScorePagination(blocks)
  const optimized = prepareScorePagination(blocks, { immutableBlocks: true })
  for (const pageHeight of [151, 177.4, 213, 262.5, 315]) {
    const policy = { pageHeight, margin: 5, gap: 5, vertical: { minimum: 5, comfortable: 13, maximum: 21 } }
    expect(optimized(policy)).toEqual(reference(policy))
  }
})
