export { inspectScorePages } from './score-geometry.mjs'
export type InkBox = { x: number; y: number; width: number; height: number }
export function inkOverlapPairs(boxes: InkBox[], tolerance?: number, stats?: Record<string, number>): [number, number][]
export function createSvgInkMeasurer(referenceSvg?: SVGSVGElement): (node: SVGElement) => InkBox
export function auditNativeInkCollisions(system: SVGElement, options?: { groupSelector?: string; onCollision?: (left: SVGElement[], right: SVGElement[]) => void }): { candidates: number; collisions: Record<string, unknown>[]; labels: number }
