# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow"]
# ///
"""Contact sheet with file names, for pictures of any size: uv run tools/sheet.py out.jpg <columns> <width of one> a.jpg b.jpg ..."""
import sys
from pathlib import Path
from PIL import Image, ImageDraw

out, cols, w, *files = sys.argv[1:]
cols, w = int(cols), int(w)
h = w * 9 // 16
S = Image.new('RGB', (cols * w, -(-len(files) // cols) * h))
d = ImageDraw.Draw(S)
for i, f in enumerate(files):
    im = Image.open(f).convert('RGB')
    im.thumbnail((w, h))
    x, y = i % cols * w, i // cols * h
    S.paste(im, (x, y))
    d.rectangle((x, y, x + 8 * len(Path(f).stem) + 8, y + 16), fill='black')
    d.text((x + 4, y + 2), Path(f).stem, fill='yellow')
S.save(out, quality=88)
