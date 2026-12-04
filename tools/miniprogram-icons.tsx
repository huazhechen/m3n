import { NAV_ACTIONS } from '../src/lib/nav-icons'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ScoreControlIcon, type ScoreControlIconName } from '../src/components/ScoreControlIcon.js'
const output = resolve('miniprogram/dist/icons')
mkdirSync(output, { recursive: true })
for (const name of ['play', 'pause', 'settings', 'piano', 'synth', 'harmonica', 'guitar', 'violin', 'flute', 'staff', 'movableDo', 'paged', 'lyrics', 'sun', 'dynamics', 'measureNumbers', 'immersion', 'exitImmersion', 'metronome', 'reset'] as ScoreControlIconName[]) {
  const svg = renderToStaticMarkup(<ScoreControlIcon name={name} />).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ').replaceAll('currentColor', '#315b5d')
  writeFileSync(resolve(output, name + '.png'), execFileSync('rsvg-convert', ['-w', '72', '-h', '72'], { input: svg }))
  writeFileSync(resolve(output, name + '-white.png'), execFileSync('rsvg-convert', ['-w', '72', '-h', '72'], { input: svg.replaceAll('#315b5d', '#ffffff') }))
}

for (const [name, icon] of Object.entries(NAV_ACTIONS)) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#285b5c" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${icon.path}"/></svg>`
  writeFileSync(resolve(output, 'nav-' + name + '.png'), execFileSync('rsvg-convert', ['-w', '72', '-h', '72'], { input: svg }))
}
for (const selected of [false, true]) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${selected ? '#285b5c' : 'none'}" stroke="#285b5c" stroke-width="1.7" stroke-linejoin="round"><path d="m12 3 2.78 5.63L21 9.54l-4.5 4.39 1.06 6.2L12 17.2l-5.56 2.93 1.06-6.2L3 9.54l6.22-.91Z"/></svg>`
  writeFileSync(resolve(output, selected ? 'favorite-on.png' : 'favorite-off.png'), execFileSync('rsvg-convert', ['-w', '72', '-h', '72'], { input: svg }))
}
