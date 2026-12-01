// @vitest-environment jsdom
import { parseM3NDocument } from '@m3n/notation';
import { describe,expect,it } from 'vitest';
import { NumberedNotationScore } from './index.js';
const source = '{key=C}{2/4}{order=A,B,A@Db}\n===A\nN: 1 2 ||\nL1: 春天\nL2: 花开\n===B\nN: 3 4 ||';
describe('numbered keyed section visits', () => {
    it.each([320, 800])('centers two key rows together at normal key size at %spx', width => {
        const document = parseM3NDocument(source), before = structuredClone(document);
        const svg = NumberedNotationScore.create(document).render({ width, paged: false }).join('');
        const root = new DOMParser().parseFromString(svg, 'text/html');
        for (const prefix of ['1. 1=', '2. 1=']) {
            const text = [...root.querySelectorAll('text')].find(node => node.textContent === prefix)!;
            expect(text.getAttribute('font-size')).toBe('16');
            expect(text.getAttribute('font-family')).toBe('Barlow Semi Condensed');
        }
        expect(root.querySelectorAll('g.note')).toHaveLength(4);
        expect(document).toEqual(before);
    });
});
