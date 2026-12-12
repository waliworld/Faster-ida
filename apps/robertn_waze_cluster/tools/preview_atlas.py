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
    # A schematic street grid. Cropping the same texture gives a stable
    # reference for the map's center-sampled zoom.
    for x in range(-40, 260, 14):
        line([(x, 0), (x + 42, 105)], 1, 72)
    for y in range(-12, 176, 10):
        line([(0, y), (240, y - 92)], 1, 72)
    line([(1, 98), (44, 78), (59, 61), (59, 25), (52, 0)], 8, 12)
    line([(0, 28), (34, 28), (72, 45), (95, 45), (159, 20), (209, 20), (240, 5)], 2, 166)
    line([(26, 0), (64, 104)], 2, 155)
    line([(0, 89), (56, 69), (102, 69), (141, 83), (178, 83), (240, 61)], 2, 165)
    line([(226, 105), (202, 48), (202, 29), (208, 0)], 2, 174)
    line([(145, 0), (164, 48), (164, 69), (178, 104)], 1.6, 128)
    line([(73, 0), (112, 105)], 1.6, 157)


def route(line):
    line([(132, 103), (117, 66), (117, 57), (123, 51), (155, 38),
          (179, 38), (184, 33), (184, 18), (206, -1)], 4)


def gauge(line):
    def point(a, radius):
        a = math.radians(a)
        return (83 + radius * math.cos(a), 84 + radius * math.sin(a))
    for i in range(31):
        a = 108 + i * 4.8
        line([point(a, 62 if i % 5 == 0 else 69), point(a, 74)], 1.6 if i % 5 == 0 else 1, 236)
    line([point(a, 80) for a in range(107, 255)], 2.8)
    line([point(a, 56) for a in range(118, 244)], 1, 105)


def build():
    for digit in '0123456789%':
        caption(digit, 55)
    for label in ('Map active', 'Connecting', 'Map off', 'Map frozen', 'Unavailable', 'Paused for media',
                  'Hidden by style', 'Waiting for map', 'Layout preview', 'Window size', 'Map zoom',
                  'Style window', 'Cluster', 'Position'):
        caption(label, 26 if label != 'Layout preview' else 36)
    geometry('streets', 240, 104, streets)
    geometry('route', 240, 104, route)
    geometry('left', 72, 168, gauge)
    images['right'] = images['left'].transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    arrow = Image.new('L', (128, 128))
    ImageDraw.Draw(arrow).polygon([(64, 4), (119, 119), (64, 98), (9, 119)], fill=255)
    images['arrow'] = arrow.resize((32, 32), Image.Resampling.LANCZOS)

    width, height = 512, 512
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
