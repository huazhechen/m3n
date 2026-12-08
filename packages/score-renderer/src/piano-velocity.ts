import { DEFAULT_PLAYBACK_VELOCITY } from '@m3n/notation'
import { GeneratorTypes, SoundBankLoader } from 'spessasynth_core'
/** Map the score's default to the piano velocity, preserving both ends of the range. */
export function preparePianoVelocity(data: ArrayBuffer): ArrayBuffer {
  const anchor = 72
  const strikes = Array.from({ length: 127 }, (_, index) => {
    const velocity = index + 1
    const offset = velocity - DEFAULT_PLAYBACK_VELOCITY
    return Math.round(offset <= 0
      ? 1 + index * (anchor - 1) / (DEFAULT_PLAYBACK_VELOCITY - 1)
      : anchor + offset * (127 - anchor) / (127 - DEFAULT_PLAYBACK_VELOCITY))
  })
  const bank = SoundBankLoader.fromArrayBuffer(data)
  for (const instrument of bank.instruments) {
    const defaultCutoff = instrument.globalZone.getGenerator(GeneratorTypes.initialFilterFc, 13500)
    for (const zone of instrument.zones.splice(0)) {
      const cutoff = zone.getGenerator(GeneratorTypes.initialFilterFc, defaultCutoff)
      for (const [index, strike] of strikes.entries()) {
        if (strike < zone.velRange.min || strike > zone.velRange.max) continue
        const strikeZone = instrument.createZone(zone.sample)
        strikeZone.copyFrom(zone)
        strikeZone.velRange = { min: index + 1, max: index + 1 }
        strikeZone.setGenerator(GeneratorTypes.velocity, strike)
        // FluidR3 has one sampled layer. Lower the cutoff on softer strikes.
        const cutoffReduction = 95 * Math.max(0, DEFAULT_PLAYBACK_VELOCITY - strike)
        strikeZone.setGenerator(GeneratorTypes.initialFilterFc, cutoff - cutoffReduction)
      }
    }
  }
  bank.flush()
  return bank.writeSF2()
}
