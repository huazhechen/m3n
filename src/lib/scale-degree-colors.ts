export const SCALE_DEGREE_COLORS = {
  1: '#111827',
  2: '#2A922A',
  3: '#838321',
  4: '#078D8D',
  5: '#F91F1F',
  6: '#4D4DCB',
  7: '#DE12DE',
} as const

export function scaleDegreeColorVariables() {
  return Object.fromEntries(Object.entries(SCALE_DEGREE_COLORS).map(([degree, color]) => [`--score-degree-${degree}`, color])) as Record<`--score-degree-${keyof typeof SCALE_DEGREE_COLORS}`, string>
}

function linearChannel(hex: string) {
  const channel = Number.parseInt(hex, 16) / 255
  return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4
}

export function whiteContrastRatio(color: string) {
  const luminance = .2126 * linearChannel(color.slice(1, 3))
    + .7152 * linearChannel(color.slice(3, 5))
    + .0722 * linearChannel(color.slice(5, 7))
  return 1.05 / (luminance + .05)
}
