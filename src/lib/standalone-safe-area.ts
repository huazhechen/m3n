/** Some iOS home-screen windows report a zero inset beneath the status bar. */
export function initializeStandaloneSafeArea() {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
  if (!ios) return

  const standalone = window.matchMedia('(display-mode: standalone)')
  const update = () => {
    const legacyStandalone = (navigator as Navigator & { standalone?: boolean }).standalone
    document.documentElement.toggleAttribute('data-ios-standalone', standalone.matches || legacyStandalone === true)
  }
  update()
  if (standalone.addEventListener) standalone.addEventListener('change', update)
  else standalone.addListener(update)
}
