/** Use an explicit weight for native Canvas, including the regular 400 face. */
export function miniCanvasFont(family: string, size: number, weight: number | string = 400, style = 'normal') {
  const names = family.split(',').map(name => {
    const trimmed = name.trim()
    return /^(serif|sans-serif|monospace|cursive|fantasy|system-ui)$/.test(trimmed) ? trimmed : '"' + trimmed + '"'
  }).join(', ')
  return (style === 'normal' ? '' : style + ' ') + (weight === 'normal' ? 400 : weight) + ' ' + size + 'px ' + names
}
