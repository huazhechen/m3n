"""Convert only synthetic fixture text from the offline source to TrueType."""
import json
import subprocess
import sys
from pathlib import Path
from fontTools.ttLib import TTFont

source, characters_file, output = sys.argv[1:]
subprocess.run([sys.executable, str(Path(__file__).with_name('subset-builtin-pdf-font.py')),
                source, characters_file, output], check=True)
with TTFont(output) as font:
    print(json.dumps({'characters': ''.join(chr(code) for code in sorted(font.getBestCmap()))}))
