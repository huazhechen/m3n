export function point(radius: number, angle: number) {
  const radians = angle * Math.PI / 180
  return [180 + radius * Math.sin(radians), 180 - radius * Math.cos(radians)]
}

export function sector(inner: number, outer: number, angle: number) {
  const start = point(outer, angle - 15)
  const end = point(outer, angle + 15)
  const innerEnd = point(inner, angle + 15)
  const innerStart = point(inner, angle - 15)
  return `M${start} A${outer},${outer} 0 0 1 ${end} L${innerEnd} A${inner},${inner} 0 0 0 ${innerStart} Z`
}

