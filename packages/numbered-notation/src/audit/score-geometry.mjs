import { inkOverlapPairs } from './ink-overlap-pairs.mjs'
import { createSvgInkMeasurer } from './svg-ink-bounds.mjs'
import { auditNativeInkCollisions } from './native-ink-collisions.mjs'

/** Inspect painted SVG in a mounted browser DOM. */
export function inspectScorePages(pages, timings = {}) {
  const outside = [], overlaps = []
  const ink = createSvgInkMeasurer()
  for (const [index, svg] of pages.entries()) {
    const view = svg.viewBox.baseVal
    const paper = { left: view.x, top: view.y, right: view.x + view.width, bottom: view.y + view.height }
    let started = performance.now()
    for (const node of svg.querySelectorAll('text,path,line,circle,rect,polygon,polyline,ellipse')) {
      if (node.closest('defs')) continue
      const box = ink(node)
      // Allow floating-point coordinate noise only, never visible clipping.
      const tolerance = 1e-4
      if (box.width && box.height && (box.x < paper.left - tolerance || box.x + box.width > paper.right + tolerance || box.y < paper.top - tolerance || box.y + box.height > paper.bottom + tolerance)) {
        outside.push({ page: index + 1, tag: node.tagName, text: node.textContent, markup: node.outerHTML, box: [box.x - paper.left, box.y - paper.top, box.width, box.height] })
      }
    }
    timings.inkBoundsMs = (timings.inkBoundsMs ?? 0) + performance.now() - started
    started = performance.now()
    const nodes = [...svg.querySelectorAll('text[data-m3n-role="lyric"],text[data-m3n-role="lyric-prefix"],g.note text')]
      .filter(node => node.textContent.trim() && (node.closest('g.note') === null || /^[0-7]$/.test(node.textContent)))
    const boxes = nodes.map(node => ink(node))
    const textPairs = inkOverlapPairs(boxes, .5, timings)
    const confirmed = new Map(), detailed = []
    for (const [systemIndex, system] of [...svg.querySelectorAll('g.system')].entries()) {
      const result = auditNativeInkCollisions(system, { onCollision: (left, right) => {
        for (const a of left) for (const b of right) {
          if (!confirmed.has(a)) confirmed.set(a, new Set())
          if (!confirmed.has(b)) confirmed.set(b, new Set())
          confirmed.get(a).add(b); confirmed.get(b).add(a)
        }
      } })
      detailed.push(...result.collisions.map(collision => ({ page: index + 1, system: systemIndex + 1, ...collision })))
    }
    // Keep every coarse-only warning, but report a raster-confirmed pair once,
    // with its richer object identities and painted intersection evidence.
    for (const [i, j] of textPairs) {
      if (!confirmed.get(nodes[i])?.has(nodes[j]))
        overlaps.push({ page: index + 1, a: nodes[i].textContent, b: nodes[j].textContent })
    }
    overlaps.push(...detailed)
    timings.collisionsMs = (timings.collisionsMs ?? 0) + performance.now() - started
    timings.collisionNodes = (timings.collisionNodes ?? 0) + nodes.length
    timings.possiblePairs = (timings.possiblePairs ?? 0) + nodes.length * (nodes.length - 1) / 2
  }
  return { outside, overlaps }
}
