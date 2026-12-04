// Uses the same component-scoped Canvas query as wxml2canvas-2d.
Component({
  methods: {
    acquire() {
      return new Promise((resolve, reject) => {
        this.createSelectorQuery().select('#probe-canvas').fields({ node: true }).exec(([result]) => {
          if (result?.node) resolve(result.node)
          else reject(new Error('无法获取组件画布'))
        })
      })
    },
  },
})
