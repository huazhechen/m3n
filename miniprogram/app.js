App({
  globalData: { connection: null },
  onLaunch() {
    this.globalData.connection = require('./network-check').checkConnection()
    // Keep the home page usable if font initialization fails. The reader retries.
    try { require('./shared/fonts').registerMiniFonts().catch(() => {}) } catch {}
  },
})
