import { expect, type Page } from '@playwright/test'

/** Check actual downloaded pixels at text positions, not just PNG headers. */
export async function capturePngTextRegions(page: Page, labels: string[]) {
  return page.locator('.score-paper svg').first().evaluate((svg, labels) => {
    const root = svg as SVGSVGElement, inverse = root.getCTM()!.inverse()
    return {
      width: root.viewBox.baseVal.width,
      regions: labels.map(label => {
        const text = [...root.querySelectorAll('text')].find(node => node.textContent?.includes(label))
        if (!text) throw new Error('Missing screen text: ' + label)
        const box = text.getBBox(), matrix = inverse.multiply(text.getCTM()!)
        const corners = [[box.x, box.y], [box.x + box.width, box.y], [box.x, box.y + box.height], [box.x + box.width, box.y + box.height]]
          .map(([x, y]) => new DOMPoint(x, y).matrixTransform(matrix))
        return { label, x: Math.min(...corners.map(p => p.x)), y: Math.min(...corners.map(p => p.y)),
          width: Math.max(...corners.map(p => p.x)) - Math.min(...corners.map(p => p.x)),
          height: Math.max(...corners.map(p => p.y)) - Math.min(...corners.map(p => p.y)) }
      }),
    }
  }, labels)
}
export async function assertPngTextPixels(page: Page, bytes: Buffer, expected: Awaited<ReturnType<typeof capturePngTextRegions>>) {
  const counts = await page.evaluate(async ({ base64, expected }) => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + base64
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width; canvas.height = image.height
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    const scale = image.width / (expected.width * 1.12), margin = expected.width * .06
    return expected.regions.map(region => {
      const pixels = context.getImageData(Math.floor((region.x + margin) * scale), Math.floor((region.y + margin) * scale),
        Math.max(1, Math.ceil(region.width * scale)), Math.max(1, Math.ceil(region.height * scale))).data
      let ink = 0
      for (let index = 0; index < pixels.length; index += 4)
        if (pixels[index] < 160 && pixels[index + 1] < 160 && pixels[index + 2] < 160 && pixels[index + 3] > 0) ink++
      return { label: region.label, ink }
    })
  }, { base64: bytes.toString('base64'), expected })
  for (const { label, ink } of counts) expect(ink, label + ' must be visible in downloaded PNG').toBeGreaterThan(20)
}
