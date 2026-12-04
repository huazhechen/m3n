"""Build/check the offline two-glyph probe. Does not modify score fonts."""
import io
import sys
from pathlib import Path
from fontTools import subset
from fontTools.pens.recordingPen import RecordingPen
from fontTools.ttLib import TTFont

root = Path(__file__).resolve().parent.parent
source = root / 'packages/numbered-notation/src/font-assets/Bravura.ttf'
target = root / 'miniprogram/fixtures/M3NProbeTiny.ttf'
codes = [0xE050, 0xE0A2]
font = TTFont(source, recalcTimestamp=False)
options = subset.Options()
options.recalc_timestamp = False
options.layout_features = []
sub = subset.Subsetter(options=options)
sub.populate(unicodes=codes)
sub.subset(font)
# The original has a reserved font name. Give this derivative its own family.
for record in font['name'].names:
    value = {1: 'M3NProbeTiny', 2: 'Regular', 3: 'M3NProbeTiny Regular 1.0',
             4: 'M3NProbeTiny Regular', 6: 'M3NProbeTiny-Regular',
             16: 'M3NProbeTiny', 17: 'Regular'}.get(record.nameID)
    if value is not None:
        record.string = value.encode(record.getEncoding())
font['glyf'].padding = 2
output = io.BytesIO()
font.save(output)
data = output.getvalue()
if '--check' in sys.argv:
    assert target.read_bytes() == data, 'Regenerate the diagnostic font'
else:
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)

# Verify actual saved outlines and advances, not just the requested subset.
original = TTFont(source, recalcTimestamp=False)
probe = TTFont(io.BytesIO(data), recalcTimestamp=False)
assert set(probe.getBestCmap()) == set(codes)
assert probe['head'].unitsPerEm == original['head'].unitsPerEm
for code in codes:
    pens = []
    for item in [original, probe]:
        name = item.getBestCmap()[code]
        pen = RecordingPen()
        item.getGlyphSet()[name].draw(pen)
        pens.append((pen.value, item['hmtx'][name]))
    assert pens[0] == pens[1], f'Changed outline/advance: {code:x}'
print(f'Diagnostic font: {len(data)} bytes; two outlines/advances match source')
