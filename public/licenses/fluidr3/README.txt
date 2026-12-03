FluidR3 GM samples by Frank Wen (2000–2002), distributed under the MIT license.

Source SF2:
https://github.com/urish/cinto/blob/99e01e36cbede930215e01930f66d2b76ee97622/media/FluidR3%20GM.sf2
License reference:
https://sources.debian.org/data/main/f/fluid-soundfont/3.1-5/debian/copyright

This project extracts GM Programs 0, 22, 25, 40 and 73, compresses each original
sample with Ogg Vorbis quality 8, and maps each standalone preset to Program 0.
Original sample rates, stereo/pan layout, key/velocity zones, envelopes and loops
are retained. No recordings are taken from the modified FluidR3Mono bank.

Rebuild: npm run download:fluidr3, then node --import tsx tools/prepare-fluidr3-playback.mts.

Metronome hits are rendered from the original Standard drum kit: MIDI key 75
(Claves) for strong beats and key 76 (High Wood Block) for weak beats.
They are bundled as mono 24 kHz PCM16 without reverb or chorus, with calibrated
peaks and a 5 ms tail fade. No soundfont download is needed to start a metronome.
Rebuild: node --import tsx tools/prepare-metronome-samples.mts
