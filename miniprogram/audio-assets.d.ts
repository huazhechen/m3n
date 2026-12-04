declare module 'm3n-mini-audio' {
  export const cloud: { env: string; storageRoot: string }
  export const library: { catalogFile: string }
  export const manifest: Record<import('@m3n/score-renderer/native-player').InstrumentTone, {
    file: string; bytes: number; crc32: number
  }>
}
