Page({
  data: { status: '准备诊断…', report: '', restartMessage: '' },
  onLoad() { this.lines = []; this.closed = false },
  append(line) {
    if (this.closed) return
    this.lines.push(line)
    this.setData({ report: this.lines.join('\n') })
    console.info('[font-diagnostic] ' + line)
  },
  async onReady() {
    const build = require('../../../shared/build-info')
    let coldStart = false
    try {
      const app = getApp()
      coldStart = app.globalData.fontDiagnosticColdStart === true
      app.globalData.fontDiagnosticColdStart = false
    } catch {}
    this.append('字体诊断 v5（直接本地字体能力）；构建 ' + build.hash)
    this.append(coldStart ? '启动：独立冷启动，App 未提前注册字体' : '启动：当前会话，可能已有字体缓存；可选择“下次启动独立诊断”作对照')
    this.append('仅探测 canvas.loadFont / wx.loadFont；存在才读写包内子集并试绘，不调用 loadFontFace')
    try {
      this.setData({ status: '正在诊断，请等待完成…' })
      await require('../font-diagnostics').runFontDiagnostics(kind => {
        if (kind === 'component') {
          const component = this.selectComponent('#font-probe')
          if (!component) return Promise.reject(new Error('无法获取测试组件'))
          return component.acquire()
        }
        return new Promise((resolve, reject) => {
          this.createSelectorQuery().select('#font-diagnostic').fields({ node: true }).exec(([display]) => {
            if (display?.node) resolve(display.node)
            else reject(new Error('无法获取页面画布'))
          })
        })
      }, {
        log: line => this.append(line), cancelled: () => this.closed,
      })
      if (!this.closed) { this.append('诊断完成；请复制上方完整报告'); this.setData({ status: '诊断完成，可复制完整报告' }) }
    } catch (error) {
      if (!this.closed) { this.append('诊断中止：' + (error.stack || error.message || String(error))); this.setData({ status: '诊断中止，仍可复制已有报告' }) }
    }
  },
  copyReport() { if (this.data.report) wx.setClipboardData({ data: this.data.report }) },
  armColdStart() {
    try {
      wx.setStorageSync('m3n:font-diagnostic-next-launch', true)
      this.setData({ restartMessage: '已设置。请彻底结束微信进程后重开微信，再打开小程序；下次会自动进入独立诊断，仅生效一次。' })
    } catch { this.setData({ restartMessage: '未能保存，请重试。' }) }
  },
  onUnload() { this.closed = true },
})
