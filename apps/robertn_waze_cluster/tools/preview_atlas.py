#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Generate the optional layout preview's single-channel texture offline.

Run with Python 3, Pillow and the Open Sans Semibold TrueType file as argv[1].
Only the finished pictures ship. No font library or map data is needed on the MGU.
"""
import json
import math
from pathlib import Path
import sys

from PIL import Image, ImageDraw, ImageFont

images = {}


def caption(name, size):
    font = ImageFont.truetype(sys.argv[1], size)
    w, h = font.getbbox(name)[2:]
    image = Image.new('L', (w + 2, h + 2))
    ImageDraw.Draw(image).text((1, 1), name, font=font, fill=255)
    images[name] = image.crop(image.getbbox())


def geometry(name, w, h, paint):
    image = Image.new('L', (4 * w, 4 * h))
    draw = ImageDraw.Draw(image)

    def stroke(points, width, intensity=255):
        draw.line([(round(x * 4), round(y * 4)) for x, y in points],
                  intensity, round(4 * width), joint='curve')

    paint(stroke)
    images[name] = image.resize((w, h), Image.Resampling.LANCZOS)


def streets(line):
    # Original illustration. Dense downtown blocks give a clear reference
    # for zoom. The same UV crop moves every road, label and route.
    for x in range(-75, 500, 16):
        line([(x, 0), (x + 77, 188)], 1.1, 62)
    for y in range(-60, 380, 12):
        line([(0, y), (432, y - 177)], 1, 54)
    for i in range(4):
        line([(12 + i * 31, 187), (10 + i * 31, 163), (32 + i * 31, 146),
              (65 + i * 31, 146), (81 + i * 31, 187)], 1.5, 90)
    line([(0, 46), (62, 46), (95, 65), (140, 65), (198, 43),
          (254, 43), (304, 24), (405, 24), (432, 15)], 3, 126)
    line([(38, -3), (112, 185)], 2, 110)
    line([(261, -2), (274, 33), (274, 111), (304, 189)], 3, 133)
    line([(2, 130), (58, 130), (130, 100), (200, 100), (268, 72),
          (349, 72), (397, 52), (440, 52)], 3, 144)
    line([(323, 6), (325, 61), (362, 149), (432, 149)], 2, 122)
    line([(70, 0), (81, 26), (117, 44), (167, 44), (189, 99), (150, 192)], 2, 102)
    freeway = [(-2, 176), (77, 145), (146, 145), (174, 133), (249, 133),
               (289, 149), (334, 149), (351, 143), (386, 108), (435, 90)]
    for delta in (0, 5):
        line([(x, y + delta) for x, y in freeway], 2.6, 201)
    line([(245, 70), (242, 156), (261, 164), (269, 156),
          (262, 146), (216, 136)], 1.8, 156)


def route(line):
    line([(224, 195), (224, 157), (211, 123), (211, 102), (215, 94),
          (269, 72), (321, 72), (329, 66), (330, 39), (344, 24), (398, 24), (437, 10)], 5)


def gauge(line):
    def point(a, radius):
        a = math.radians(a)
        return (104 + radius * math.cos(a), 104 + radius * math.sin(a))
    for i in range(49):
        a = 108 + i * 3
        line([point(a, 77 if i % 6 == 0 else 86), point(a, 91)],
             2.2 if i % 6 == 0 else 1, 245 if i % 6 == 0 else 165)
    line([point(a, 98) for a in range(107, 255)], 3)
    line([point(a, 71) for a in range(118, 244)], 1, 115)
    line([point(a, 66) for a in range(122, 238)], 3, 45)


def scenery(line):
    line([(123, -5), (126, 17), (133, 27), (145, 49), (145, 74),
          (135, 86), (92, 104), (76, 126), (70, 152), (48, 188)], 19)
    line([(112, 112), (121, 146), (142, 169), (165, 193)], 7)


def landscape(line):
    for x, y in [(12, 16), (184, 27), (303, 101), (384, 48), (130, 145)]:
        line([(x, y + 18), (x + 33, y + 4)], 24)


def map_corners():
    # Four orientations avoid depending on flipped texture coordinates
    # in the iDrive drawing service. Bake the preview masks only once.
    n = 40
    for level, ratio in enumerate((0, 0.25, 0.5, 1, 2)):
        radius = n / max(1, ratio)
        fade = max(1, radius * ratio)
        corner = Image.new('L', (n, n))
        values = []
        for y in range(n):
            for x in range(n):
                dx, dy = radius - x - 0.5, radius - y - 0.5
                distance = radius - math.hypot(max(dx, 0), max(dy, 0)) - min(max(dx, dy), 0)
                t = min(1, max(0, distance / fade))
                values.append(round(255 * (1 - t * t * (3 - 2 * t))))
        corner.putdata(values)
        horizontal = corner.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
        for name, img in [('tl', corner), ('tr', horizontal),
                          ('bl', corner.transpose(Image.Transpose.FLIP_TOP_BOTTOM)),
                          ('br', horizontal.transpose(Image.Transpose.FLIP_TOP_BOTTOM))]:
            images['corner' + str(level) + name] = img


def build():
    map_corners()
    for name in ('Standard', 'Square', 'Rounded', 'Capsule'):
        caption(name, 21)
    for digit in '0123456789%':
        caption(digit, 55)
    for label in ('Map active', 'Connecting', 'Map off', 'Map frozen', 'Unavailable', 'Paused for media',
                  'Hidden by style', 'Waiting for map', 'Layout preview', 'Window size', 'Map zoom',
                  'Style window', 'Cluster', 'Position'):
        caption(label, 26 if label != 'Layout preview' else 36)
    for word in ('OFF', 'Video', 'km/h', 'rpm', 'Oak St', 'Harbor Dr', 'River Park',
                 '4', '6', '8', '120', '80', '40', '200 m', '14:08', 'MAPS ON CLUSTER'):
        if word not in images:
            caption(word, 40 if word in ('OFF', 'Video') else 21 if word in ('200 m', '14:08') else
                    18 if word == 'MAPS ON CLUSTER' else 13)
    geometry('streets', 432, 188, streets)
    geometry('water', 216, 94, lambda ln: scenery(lambda pts, w: ln([(x/2, y/2) for x,y in pts], w/2)))
    geometry('park', 216, 94, lambda ln: landscape(lambda pts, w: ln([(x/2, y/2) for x,y in pts], w/2)))
    geometry('turn', 36, 34, lambda ln: (ln([(6, 32), (6, 13), (11, 9), (30, 9)], 4),
                                        ln([(22, 1), (31, 9), (22, 18)], 4)))
    geometry('route', 432, 188, route)
    geometry('left', 86, 208, gauge)
    images['right'] = images['left'].transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    arrow = Image.new('L', (128, 128))
    ImageDraw.Draw(arrow).polygon([(64, 4), (119, 119), (64, 98), (9, 119)], fill=255)
    images['play'] = arrow.rotate(-90).resize((32, 32), Image.Resampling.LANCZOS)
    images['arrow'] = arrow.resize((32, 32), Image.Resampling.LANCZOS)

    fade = Image.new('L', (64, 4))
    fade.putdata([round(255 * (1 - i / 63) ** 2 * (1 + 2 * i / 63)) for i in range(64)] * 4)
    images['fadeL'] = fade
    images['fadeR'] = fade.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    images['fadeT'] = fade.transpose(Image.Transpose.TRANSPOSE)
    images['fadeB'] = images['fadeT'].transpose(Image.Transpose.FLIP_TOP_BOTTOM)
    width, height = 512, 1024
    atlas = Image.new('L', (width, height))
    boxes, shelves = {}, []
    for name, image in sorted(images.items(), key=lambda item: -item[1].height):
        w, h = image.size
        shelf = next((s for s in shelves if s[0] + w + 2 <= width), None)
        if not shelf:
            shelf = [2, max((s[2] for s in shelves), default=2), 0]
            shelf[2] = shelf[1] + h + 4
            shelves.append(shelf)
        x, y = shelf[:2]
        assert x + w < width and y + h < height
        boxes[name] = [x, y, w, h]
        atlas.paste(image, (x, y))
        shelf[0] += w + 4
    h = shelves[-1][2]
    target = Path(__file__).resolve().parents[1] / 'package' / 'config' / 'preview.r8'
    header = json.dumps(dict(width=width, height=h, boxes=boxes), separators=(',', ':'))
    target.write_bytes(header.encode('ascii') + b'\n' + atlas.crop((0, 0, width, h)).tobytes())


if __name__ == '__main__':
    build()
