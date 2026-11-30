export function staffInkBounds(svg: SVGSVGElement, scope?: SVGElement): { x: number; y: number; width: number; height: number }
export function auditStaffInkCollisions(system: SVGElement): { candidates: number; collisions: Record<string, unknown>[]; labels: number }
export function auditStaffSystemCollisions(svg: SVGSVGElement): { candidates: number; collisions: Record<string, unknown>[]; labels: number }
