const url = 'https://score.cheesefans.com/score-catalog.json'
let pending
// Check the real wx.request path independently of font loading and packaged scores.
exports.checkConnection = function () {
  if (pending) return pending
  const started = Date.now()
  pending = new Promise(resolve => {
    let done = false
    let task
    const finish = result => {
      if (done) return
      done = true
      clearTimeout(timer)
      const report = { url, elapsedMs: Date.now() - started, ...result }
      console.info('[score-request]', JSON.stringify(report))
      resolve(report)
    }
    const timer = setTimeout(() => { finish({ ok: false, error: 'request超时（10000ms）' }); task?.abort() }, 10000)
    try {
      task = wx.request({ url, method: 'GET', dataType: 'json', timeout: 10000,
        success: ({ statusCode, data }) => {
          const valid = data && typeof data === 'object' && Array.isArray(data.scores)
          finish({ ok: statusCode === 200 && valid, statusCode, validCatalog: !!valid,
            ...(statusCode !== 200 ? { error: 'HTTP ' + statusCode } : !valid ? { error: '响应不是曲库JSON' } : {}) })
        },
        fail: result => finish({ ok: false, error: result.errMsg || 'request失败' }),
      })
    } catch (error) { finish({ ok: false, error: error.message || String(error) }) }
  }).finally(() => { pending = undefined })
  return pending
}
