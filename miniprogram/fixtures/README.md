`M3NProbeTiny.ttf` is a renamed, two-glyph derivative of the bundled Bravura,
under the SIL Open Font License in `public/licenses/bravura/LICENSE.txt`
(also included in the mini-program's `licenses/bravura.txt`). It contains only
U+E050 and U+E0A2 plus the required missing glyph. It is diagnostic data only.

Generate with `.tmp/font-subset-env/bin/python tools/prepare-font-diagnostic.py`;
append `--check` to verify reproducibility and preservation of outlines/advances.
