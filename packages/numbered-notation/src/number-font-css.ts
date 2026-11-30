import { displayFontSources } from './display-font-data.js'
import { SCORE_NUMBER_FONT } from './font-family.js'

/** Standalone SVGs reuse the same embedded web face as Canvas measurement. */
export const numberFontCss = `@font-face{font-family: '${SCORE_NUMBER_FONT}';src:url(${displayFontSources['BarlowSemiCondensed-Medium.ttf']}) format('woff2');font-weight:500;font-style:normal;}`
