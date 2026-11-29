// @vitest-environment jsdom
import { parseM3NDocument } from '@m3n/notation';
import { describe, expect, it } from 'vitest';
import { layoutNativeScore } from './native-layout.js';
import { nativeStyle } from './native-style.js';
const variants = [{ width: 320, paged: false }, { width: 1000, paged: true }];
describe('tuplet expressions remain outside rhythm brackets in the native renderer', () => {
    it.each(variants)('orders tuplet dynamics at width $width, paged=$paged', options => {
        const source = "{4/4}\nN: {p}[123:2] {mf}[456:2] | {f}[567:2] 1 2 |||";
        const document = parseM3NDocument(source);
        const native = layoutNativeScore(document, {...options, minimumNoteGap:8});
        let checked = 0;
        for (const system of native.systems)
            for (const relation of system.relations.filter(r => r.kind === 'tuplet')) {
                const glyph = relation.first;
                for (const mark of glyph.markLayout?.filter(m => /^(p{1,3}|f{1,3}|mp|mf)$/.test(m.name)) ?? []) {
                    checked++;
                    expect(mark.top + mark.height).toBeLessThanOrEqual(system.relationLayout!.get(relation)!.ink.top - (nativeStyle.music / 12) + .001);
                }
            }
        expect(checked).toBeGreaterThan(0);
    });
});
