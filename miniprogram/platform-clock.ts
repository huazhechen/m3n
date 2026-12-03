declare const wx: { getPerformance?: () => { now?: () => number } }
const clock = typeof wx === 'undefined' ? undefined : wx.getPerformance?.()
export const performance = { now: () => clock?.now?.() ?? Date.now() }
