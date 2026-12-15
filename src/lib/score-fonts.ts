import cjkUrl from '@m3n/numbered-notation/NotoSansSC-Regular.woff2'

/** A single loading notification covers the embedded faces and shared subset. */
export async function prepareScoreFonts(onLoading?: () => void) {
  const fonts = await import('@m3n/numbered-notation/fonts')
  const notify = onLoading && (() => { onLoading?.(); onLoading = undefined })
  const embedded = notify ? fonts.prepareNumberedNotationFonts(notify) : fonts.prepareNumberedNotationFonts()
  if (typeof document === 'undefined' || typeof FontFace === 'undefined') {
    await embedded
    return
  }
  await Promise.all([embedded, fonts.prepareReadingFonts(cjkUrl, notify)])
}
