/** Account for host-managed Android QQ insets and iOS home-screen status bars. */
export function initializeStandaloneSafeArea() {
  // QQ already reserves the native title/status bars above its Android WebView,
  // which can nevertheless report a nonzero top inset. MQQBrowser alone also
  // identifies the separate QQ Browser app, so require the host QQ token.
  const androidQQ = /Android/i.test(navigator.userAgent) && /\bQQ\/[\d.]+/i.test(navigator.userAgent)
  document.documentElement.toggleAttribute('data-android-qq-webview', androidQQ)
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
