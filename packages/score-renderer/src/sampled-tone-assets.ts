import piano from '../vendor/soundfonts/FluidR3-piano-q8.sf3?url'
import harmonica from '../vendor/soundfonts/FluidR3-harmonica-q8.sf3?url'
import guitar from '../vendor/soundfonts/FluidR3-guitar-q8.sf3?url'
import violin from '../vendor/soundfonts/FluidR3-violin-q8.sf3?url'
import flute from '../vendor/soundfonts/FluidR3-flute-q8.sf3?url'
import electricPiano from '../vendor/soundfonts/FluidR3-electric-piano-q8.sf3?url'
import vibraphone from '../vendor/soundfonts/FluidR3-vibraphone-q8.sf3?url'
import nylonGuitar from '../vendor/soundfonts/FluidR3-nylon-guitar-q8.sf3?url'

// Importing these URLs does not download samples. Fetch only the selected tone.
export const SAMPLED_TONE_URLS = {
  piano, 'soft-piano': piano, 'soft-piano-long': piano, harmonica, guitar, violin, flute,
  'electric-piano': electricPiano, vibraphone, 'nylon-guitar': nylonGuitar,
}
