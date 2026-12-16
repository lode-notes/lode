"""Generate the offline picker catalog from the Unicode files in docs/licenses/unicode-emoji.txt."""

import re
import sys
from pathlib import Path
from xml.etree import ElementTree

source = Path(sys.argv[1])
keywords = {}
for filename in ('en-derived.xml', 'en.xml'):
    for annotation in ElementTree.parse(source / filename).iter('annotation'):
        if 'type' not in annotation.attrib:
            keywords[annotation.attrib['cp']] = annotation.text.split(' | ')

rows = []
emoji_test = (source / 'emoji-test.txt').read_text(encoding='utf-8')
for line in emoji_test.splitlines():
    match = re.match(r'^([\dA-F ]+); (?:fully-qualified|component) +# \S+ E\d+\.\d+ (.+)$', line)
    if not match:
        continue
    codepoints, title = match.groups()
    glyph = ''.join(chr(int(point, 16)) for point in codepoints.split())
    # Tone variants already include their tone in the title. Skip their duplicated keywords.
    terms = []
    if not any('\U0001f3fb' <= point <= '\U0001f3ff' for point in glyph):
        terms = [term for term in keywords.get(glyph.replace('\ufe0f', ''), ()) if term.lower() not in title.lower()]
    rows.append('\t'.join((glyph, title, ' | '.join(terms))).rstrip())

output = Path(__file__).resolve().parents[1] / 'src/lib/emoji-data.tsv'
output.write_text('\n'.join(rows) + '\n', encoding='utf-8', newline='\n')
