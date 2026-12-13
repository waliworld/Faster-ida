#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
# Artwork contributed by the MGU Styles project.
"""MGU Maps' 140x140 iDrive tile: the same dark plate, dial sweep and stepped
contour as MGU Styles' tile, with a hollow red navigation arrow where MGU
Styles has its P - so the two read as one family in the menu. Deterministic;
needs only Pillow and numpy (no font).

The plate stands SAFE px in from the tile's edge all round, the corners of
the tile clear: the menu draws its highlight behind and round a tile's icon,
and under a plate that fills the tile the selector seems not to land on the
app. The script refuses to write an icon that comes nearer the edge.

    python3 make-mgu-maps-icon.py [out.png]
"""
import math, pathlib, sys
import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

S = 4                      # supersample
T = 140                    # the tile
SAFE = 10                  # px of the tile kept clear all round: where the menu's highlight shows
P = T - 2 * SAFE           # the plate
W = P * S
RED = (255, 38, 61, 255)
art = Image.new('RGBA', (W, W), (0, 0, 0, 0))
d = ImageDraw.Draw(art)

plate = Image.new('L', (W, W), 0)
ImageDraw.Draw(plate).rounded_rectangle([0, 0, W - 1, W - 1], radius=24 * S, fill=255)
art.paste(Image.new('RGBA', (W, W), (7, 11, 17, 255)), (0, 0), plate)

cx, cy, r = W / 2, W * 0.86, W * 0.62
a0, a1 = -178 + 17.2, -178 + 172.0          # MGU Styles' sweep, degrees
def pt(deg, rr):
    return (cx + rr * math.cos(math.radians(deg)), cy + rr * math.sin(math.radians(deg)))

for i in range(0, 41):
    a = a0 + (a1 - a0) * i / 40
    major = i % 5 == 0
    col = RED if i > 34 else (232, 240, 246, 255)
    d.line([pt(a, r), pt(a, r - (12 if major else 7) * S)], fill=col, width=int((3 if major else 2) * S / 2 + S / 2))
prev = None
for i in range(0, 161):
    t = i / 160.0
    f = (t * 8) % 1.0
    up = min(1, max(0, (f - 0.12) / 0.10)); dn = min(1, max(0, (f - 0.68) / 0.12))
    p = pt(a0 + (a1 - a0) * t, r * 0.80 + r * 0.035 * (up - dn))
    if prev:
        d.line([prev, p], fill=RED if t > 0.84 else (164, 178, 189, 255), width=S + 2)
    prev = p

# the navigation arrow: a dart (tip, two wings, a notch at the tail), leaning the 12 degrees the P leans, hollow
ax, ay, h, w = W * 0.52, W * 0.615, W * 0.50, W * 0.40
dart = [(0, -0.50), (0.50, 0.50), (0, 0.24), (-0.50, 0.50)]
lean = math.radians(24)
def place(u, v):
    x, y = u * w, v * h
    return (ax + x * math.cos(lean) - y * math.sin(lean), ay + x * math.sin(lean) + y * math.cos(lean))
# the route the arrow is on: a pale road from the plate's foot up into the arrow's tail (the arrow is drawn over its end)
n = place(0, 0.30)
road = [(n[0] + (W * 0.20 - n[0]) * (1 - t) ** 1.6, W * 0.99 + (n[1] - W * 0.99) * t) for t in [i / 24.0 for i in range(25)]]
d.line(road, fill=(164, 178, 189, 255), width=2 * S, joint='curve')
glyph = Image.new('L', (W, W), 0)
ImageDraw.Draw(glyph).polygon([place(u, v) for u, v in dart], fill=255)
glyph = glyph.filter(ImageFilter.GaussianBlur(S * 0.9)).point(lambda v: 255 if v > 127 else 0)   # the corners eased
inner = glyph.filter(ImageFilter.MinFilter(2 * (4 * S) + 1))
ring = Image.fromarray(np.clip(np.asarray(glyph, 'int16') - np.asarray(inner, 'int16'), 0, 255).astype('uint8'))
art.paste(Image.new('RGBA', (W, W), (7, 11, 17, 255)), (0, 0), glyph)       # the plate shows through the arrow, not the dial
art.paste(Image.new('RGBA', (W, W), RED), (0, 0), ring)

# nothing outside the plate's own outline: its rounded corners stay clear too
art.putalpha(ImageChops.multiply(art.getchannel('A'), plate))

icon = Image.new('RGBA', (T, T), (0, 0, 0, 0))
icon.paste(art.resize((P, P), Image.LANCZOS), (SAFE, SAFE))
a = np.asarray(icon)[..., 3]
ys, xs = np.nonzero(a > 0)
box = (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1)
if box[0] < SAFE or box[1] < SAFE or box[2] > T - SAFE or box[3] > T - SAFE:
    sys.exit('the icon reaches %s: outside the %d px it must keep from the tile\'s edge' % (box, SAFE))
out = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else 'mgu-maps.png')
icon.save(out, optimize=True)
print('wrote', out, 'plate', box, 'the tile\'s edge clear by', SAFE, 'px; %.0f %% of the tile opaque' % (100.0 * (a > 250).mean()))
