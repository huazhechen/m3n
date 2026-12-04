App({
  onLaunch() {
    // Keep the home page usable if font initialization fails. The reader retries.
    try { require('./shared/fonts').registerMiniFonts().catch(() => {}) } catch {}
  },
})
