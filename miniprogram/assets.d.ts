declare module 'm3n-font:*.ttf' {
  const url: string
  export const metadata: { bytes: number; fnv1a: string }
  export default url
}
