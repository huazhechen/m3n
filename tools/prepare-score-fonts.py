"""Generate shared TTF resources for the library, works and homepage examples."""
import base64
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path
from fontTools import subset
from fontTools.ttLib import TTFont

root = Path(__file__).resolve().parent.parent
assets = root / 'packages/numbered-notation/src/font-assets'
assets.mkdir(exist_ok=True)
source = root / 'tools/fonts/NotoSansCJKsc-Regular.otf'
cache = root / '.tmp/score-fonts'
cache.mkdir(parents=True, exist_ok=True)
# This offline conversion is an intermediate, never a browser fallback asset.
full = cache / 'source.ttf'
fingerprint_file = cache / 'source.sha256'
source_hash = hashlib.sha256(source.read_bytes() + (root / 'tools/subset-builtin-pdf-font.py').read_bytes()).hexdigest()
if not full.exists() or not fingerprint_file.exists() or fingerprint_file.read_text() != source_hash:
    with TTFont(source, recalcTimestamp=False) as font:
        characters = ''.join(chr(c) for c in font.getBestCmap())
    text_file = cache / 'source-characters.txt'
    text_file.write_text(characters, encoding='utf-8')
    subprocess.run([sys.executable, str(root / 'tools/subset-builtin-pdf-font.py'), str(source), str(text_file), str(full)], check=True)
    fingerprint_file.write_text(source_hash)

labels = '演唱作词作曲编音域：→演奏顺序：目录–https://score.cheesefans.com/' + ''.join(chr(c) for c in range(32, 127))
paths = {scope: sorted((root / 'src' / folder).rglob('*.m3n'))
         for scope, folder in [('library', 'scores'), ('works', 'works'), ('examples', 'examples')]}
plan_path = root / 'config/scorebook/editorial-plan.json'
plan = json.loads(plan_path.read_text())
manifest = []
for scope, sources in paths.items():
    text = labels + ''.join(path.read_text() for path in sources)
    if scope == 'library':
        text += plan['title'] + ''.join(section['title'] for section in plan['sections'])
        text += ''.join(entry['title'] for entry in plan['entries'])
    with TTFont(full, recalcTimestamp=False) as font:
        codes = sorted({ord(c) for c in text if ord(c) in font.getBestCmap()})
        options = subset.Options()
        options.layout_features = []
        options.recalc_timestamp = False
        sub = subset.Subsetter(options=options)
        sub.populate(unicodes=codes)
        sub.subset(font)
        font['glyf'].padding = 4
        target = assets / f'NotoSansSC-{scope}.ttf'
        font.save(target)
    manifest.append(dict(file=target.name, scope=scope, characters=''.join(chr(c) for c in codes), bytes=target.stat().st_size))

# Extract the existing unmodified Medium face used by music numerals.
data = (root / 'packages/numbered-notation/src/font-data.ts').read_text()
(assets / 'BarlowSemiCondensed-Medium.ttf').write_bytes(base64.b64decode(re.search(r'base64,([A-Za-z0-9+/=]+)', data)[1]))
latin = []
file = 'BarlowSemiCondensed-Medium.ttf'
f = TTFont(assets / file, recalcTimestamp=False)
web_file = file.replace('.ttf', '.woff2')
f.flavor = 'woff2'
f.save(assets / web_file)
latin.append(dict(file=file, web_file=web_file, weight=500, style='normal', characters=''.join(chr(c) for c in TTFont(assets / file).getBestCmap())))
bravura = TTFont(assets / 'Bravura.woff2', recalcTimestamp=False)
# fontkit can read WOFF2 outlines, but its TrueType subset writer loses the
# transformed glyf data. Export the equivalent uncompressed face for PDF;
# browser faces embed the original WOFF2 in the rendering library.
bravura.flavor = None
# Its short-loca subset writer also assumes even glyph offsets. Preserve the
# outlines while padding each source glyph to avoid truncating odd offsets.
bravura['glyf'].padding = 2
bravura.save(assets / 'Bravura.ttf')
# Only fixed symbols present in the bundled face are used by the painter.
from fontTools.pens.boundsPen import BoundsPen
symbol_codes = {
    'dynamicPiano': 0xE520, 'dynamicPP': 0xE52B, 'dynamicPPP': 0xE52A,
    'dynamicForte': 0xE522, 'dynamicFF': 0xE52F, 'dynamicFFF': 0xE530,
    'dynamicMP': 0xE52C, 'dynamicMF': 0xE52D, 'dynamicSforzato': 0xE539,
    'fermataAbove': 0xE4C0, 'articAccentAbove': 0xE4A0, 'breathMarkComma': 0xE4CE,
    'ornamentTrill': 0xE566, 'ornamentShortTrill': 0xE56C,
    'articTenutoAbove': 0xE4A4, 'articStaccatissimoAboveSmall': 0xF47B,
    'articStaccatissimoAbove': 0xE4A6,
    'segno': 0xE047, 'coda': 0xE048, 'wiggleArpeggiatoUp': 0xEAA9,
    'bracketTop': 0xE003, 'bracketBottom': 0xE004,
    'augmentationDot': 0xE1E7, 'repeatDot': 0xE044,
}
symbols = {}
glyph_set, units = bravura.getGlyphSet(), bravura['head'].unitsPerEm
for name, code in symbol_codes.items():
    glyph_name = bravura.getBestCmap()[code]
    pen = BoundsPen(glyph_set)
    glyph_set[glyph_name].draw(pen)
    left, bottom, right, top = pen.bounds
    symbols[name] = dict(character=chr(code), left=left / units, width=(right-left) / units,
                         ascent=top / units, descent=-bottom / units,
                         advance=bravura['hmtx'][glyph_name][0] / units)
(root / 'packages/numbered-notation/src/bravura-symbols.json').write_text(json.dumps(symbols, ensure_ascii=False, indent=2) + '\n')

resources = root / 'packages/numbered-notation/src/font-resources.ts'
lines = ['// Generated by tools/prepare-score-fonts.py. Do not edit.']
font_groups = [('LATIN_FONTS', latin), ('CJK_FONTS', manifest), ('BRAVURA_FONTS', [dict(file='Bravura.ttf', web_file='Bravura.woff2', characters=''.join(chr(c) for c in bravura.getBestCmap()))])]
for name, entries in font_groups:
    lines.append(f'export const {name} = [')
    for entry in entries:
        item = json.dumps({key: value for key, value in entry.items() if key != 'web_file'}, ensure_ascii=True)
        urls = ', url: new URL(' + json.dumps('./font-assets/' + entry['file']) + ', import.meta.url).href'
        lines.append('  { ' + item[1:-1] + urls + ' },')
    lines.append('] as const')
resources.write_text('\n'.join(lines) + '\n')
display_sources = {entry['file']: 'data:font/woff2;base64,' + base64.b64encode((assets / entry['web_file']).read_bytes()).decode('ascii')
                   for _, entries in font_groups for entry in entries if entry.get('web_file')}
(root / 'packages/numbered-notation/src/display-font-data.ts').write_text(
    '// Generated by tools/prepare-score-fonts.py. Do not edit.\n'
    + 'export const displayFontSources: Readonly<Record<string, string>> = '
    + json.dumps(display_sources) + '\n')

active = {item['file'] for item in manifest}
for path in assets.glob('NotoSansSC-*'):
    if path.suffix in ['.ttf', '.woff2', '.woff'] and path.name not in active:
        path.unlink()
for path in assets.glob('BarlowSemiCondensed-*.ttf'):
    if path.name != file: path.unlink()
for path in assets.glob('BarlowSemiCondensed-*.woff2'):
    if path.name != web_file: path.unlink()

input_paths = [path for group in paths.values() for path in group]
input_paths += [plan_path, Path(__file__), source, root / 'tools/subset-builtin-pdf-font.py',
                assets / 'Bravura.woff2', root / 'packages/numbered-notation/src/font-data.ts']
inputs = {p.relative_to(root).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(input_paths)}
fonts = []
for _, entries in font_groups:
    for entry in entries:
        path = assets / entry['file']
        fonts.append(dict(file=entry['file'], characters=entry['characters'], weight=entry.get('weight', 400),
                          style='normal', **({'scope': entry['scope']} if 'scope' in entry else {}),
                          bytes=path.stat().st_size, sha256=hashlib.sha256(path.read_bytes()).hexdigest()))
(assets / 'manifest.json').write_text(json.dumps(dict(version=2, inputs=inputs, fonts=fonts), ensure_ascii=True, indent=2) + '\n')
print(json.dumps({'fonts': {font['file']: font['bytes'] for font in fonts}}, indent=2))
