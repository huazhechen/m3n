import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ScoreControlIcon, type ScoreControlIconName } from '../src/components/ScoreControlIcon.js'
const output = resolve('miniprogram/dist/icons')
mkdirSync(output, { recursive: true })
for (const name of ['play', 'pause', 'settings', 'piano', 'synth', 'harmonica', 'guitar', 'violin', 'flute', 'staff', 'movableDo', 'paged', 'lyrics', 'sun', 'dynamics', 'measureNumbers', 'immersion', 'exitImmersion', 'metronome', 'reset'] as ScoreControlIconName[]) {
  const svg = renderToStaticMarkup(<ScoreControlIcon name={name} />).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ').replaceAll('currentColor', '#255647')
  writeFileSync(resolve(output, name + '.png'), execFileSync('rsvg-convert', ['-w', '72', '-h', '72'], { input: svg }))
}
