App({
  globalData: { fontDiagnosticColdStart: false, fontDiagnosticPending: false },
  onLaunch(options = {}) {
    let requested = false
    try {
      requested = wx.getStorageSync('m3n:font-diagnostic-next-launch') === true
      if (requested) wx.removeStorageSync('m3n:font-diagnostic-next-launch')
    } catch {}
    // A direct diagnostic launch must not register either font before the isolated experiment.
    this.globalData.fontDiagnosticColdStart = requested || options.path === 'pages/reader/font-diagnostic/index'
    this.globalData.fontDiagnosticPending = requested && options.path !== 'pages/reader/font-diagnostic/index'
    if (this.globalData.fontDiagnosticColdStart) return
    // Keep the home page usable if font initialization fails. The reader retries.
    try { require('./shared/fonts').registerMiniFonts().catch(() => {}) } catch {}
  },
})
