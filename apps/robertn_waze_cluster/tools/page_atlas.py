#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Bakes the full-screen page's atlas for every language.

  python3 tools/page_atlas.py [--font <code>=<file> ...] [--only <code>]

Writes package/config/page/shapes.bin and one <code>.bin per language ("en"
is English). Each is an ASCII JSON line {"width", "height", "scale",
"boxes": {key: [x, y, w, h]}}, a newline, then the zlib-deflated 8-bit
coverage of a width x height atlas. The page (src/mgu_page.js) draws a word
as one quad, so a language needs no shaping or layout on the head unit, and
right-to-left and joined scripts come out as Pillow (with libraqm) sets them.

  shapes.bin
    s:<name>  the cluster sketch's shapes, copied from
              package/config/preview.r8 (tools/preview_atlas.py made them):
              gauges, corner and edge masks, the turn card's parts. The page
              never loads preview.r8 itself.
    i:<name>  the page's icons, drawn here.
  <code>.bin
    <style>:<English>  each word of tools/page_words.json in that text
              style, translated by locales/<code>.json, at "scale" device
              pixels per logical pixel (1.2: the 1600-wide page on the
              1920-wide screen, so a word is drawn texel for pixel).
    value:<c> the figures 0-9 and %.

The renderer keeps every app's atlases in one shared texture until it
restarts, so each is 1024 wide and at most 512 rows; the two together take
fewer rows than preview.r8 (979). A language whose words do not fit is baked
smaller, a step at a time.

Fonts: Inter SemiBold for Latin, Greek and Cyrillic; DejaVu Sans Bold for
Arabic and Hebrew; Loma Bold for Thai; IPA P Gothic for Japanese; WenQuanYi
Zen Hei for Korean and Chinese. These are what this tool was last run with;
--font swaps one (--font ja=/path/NotoSansJP-Bold.otf). A word with a
character its font lacks stops the run.
"""
import json
import os
import sys
import zlib

from PIL import Image, ImageDraw, ImageFont, features
from fontTools.ttLib import TTFont, TTCollection

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(HERE, 'package', 'config', 'page')
SCALE = 1.2
WIDTH, MAX_HEIGHT, PAD = 1024, 512, 2

FONTS = {
    '': '/usr/share/fonts/opentype/inter/Inter-SemiBold.otf',
    'ar': '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    'he': '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    'th': '/usr/share/fonts/opentype/tlwg/Loma-Bold.otf',
    'ja': '/usr/share/fonts/opentype/ipafont-gothic/ipagp.ttf',
    'ko': '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc',
    'zh-CN': '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc',
    'zh-TW': '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc',
}
RTL = {'ar', 'he'}
SHAPES = (['left', 'right', 'turn', 'play', 'arrow', 'fadeL', 'fadeR', 'fadeT', 'fadeB', '0', '2', '4', '6',
           '40', '80', '120', 'km/h', 'rpm', '200 m', '14:08'] +
          ['corner%d%s' % (n, c) for n in range(5) for c in ('tl', 'tr', 'bl', 'br')])


def shapes():
    """The sketch's shapes out of preview.r8, as {name: Image}."""
    with open(os.path.join(HERE, 'package', 'config', 'preview.r8'), 'rb') as f:
        data = f.read()
    split = data.index(b'\n')
    head = json.loads(data[:split].decode('ascii'))
    sheet = Image.frombytes('L', (head['width'], head['height']), data[split + 1:])
    out = {}
    for name in SHAPES:
        x, y, w, h = head['boxes'][name]
        out['s:' + name] = sheet.crop((x, y, x + w, y + h))
    return out


def icon(size, paint):
    """A white-on-black icon of size logical px, drawn four times larger and reduced."""
    px = round(size * SCALE)
    big = Image.new('L', (px * 4, px * 4), 0)
    d = ImageDraw.Draw(big)
    paint(d, px * 4)
    return big.resize((px, px), Image.LANCZOS)


def stroke(d, n, points, width):
    pts = [(x * n, y * n) for x, y in points]
    w = max(1, round(width * n))
    d.line(pts, fill=255, width=w, joint='curve')
    for x, y in (pts[0], pts[-1]):
        d.ellipse((x - w / 2, y - w / 2, x + w / 2, y + w / 2), fill=255)


def icons():
    def back(d, n):
        stroke(d, n, [(0.62, 0.2), (0.32, 0.5), (0.62, 0.8)], 0.12)

    def check(d, n):
        stroke(d, n, [(0.2, 0.52), (0.42, 0.74), (0.8, 0.28)], 0.13)

    def phone(d, n):   # a phone with the map's arrow on it
        d.rounded_rectangle((0.24 * n, 0.06 * n, 0.76 * n, 0.94 * n), radius=0.11 * n, outline=255, width=round(0.07 * n))
        d.polygon([(0.5 * n, 0.27 * n), (0.66 * n, 0.68 * n), (0.5 * n, 0.58 * n), (0.34 * n, 0.68 * n)], fill=255)

    def full(d, n):    # the whole panel: four corners
        for sx, sy in ((0, 0), (1, 0), (0, 1), (1, 1)):
            x0, y0 = (0.12 if sx == 0 else 0.88), (0.2 if sy == 0 else 0.8)
            dx, dy = (0.24 if sx == 0 else -0.24), (0.2 if sy == 0 else -0.2)
            stroke(d, n, [(x0 + dx, y0), (x0, y0), (x0, y0 + dy)], 0.08)
        d.rounded_rectangle((0.33 * n, 0.39 * n, 0.67 * n, 0.61 * n), radius=0.04 * n, fill=255)

    def video(d, n):
        d.rounded_rectangle((0.08 * n, 0.2 * n, 0.92 * n, 0.8 * n), radius=0.12 * n, outline=255, width=round(0.07 * n))
        d.polygon([(0.41 * n, 0.35 * n), (0.66 * n, 0.5 * n), (0.41 * n, 0.65 * n)], fill=255)

    def off(d, n):     # a power sign
        w = round(0.08 * n)
        d.arc((0.16 * n, 0.2 * n, 0.84 * n, 0.88 * n), start=-60, end=240, fill=255, width=w)
        stroke(d, n, [(0.5, 0.1), (0.5, 0.5)], 0.08)

    def hud(d, n):     # a windscreen with a mark on it
        d.polygon([(0.2 * n, 0.26 * n), (0.8 * n, 0.26 * n), (0.94 * n, 0.74 * n), (0.06 * n, 0.74 * n)], outline=255,
                  width=round(0.07 * n))
        d.polygon([(0.5 * n, 0.38 * n), (0.6 * n, 0.62 * n), (0.5 * n, 0.56 * n), (0.4 * n, 0.62 * n)], fill=255)

    return {'i:back': icon(24, back), 'i:check': icon(24, check), 'i:map': icon(44, phone), 'i:full': icon(44, full),
            'i:video': icon(44, video), 'i:off': icon(44, off), 'i:hud': icon(32, hud)}


class Face:
    """A font file, with the characters it has."""

    def __init__(self, path):
        self.path = path
        self.index = 0
        if path.lower().endswith('.ttc'):
            self.cmap = set(TTCollection(path, lazy=True).fonts[0].getBestCmap())
        else:
            self.cmap = set(TTFont(path, lazy=True).getBestCmap())
        self.sizes = {}

    def at(self, px):
        if px not in self.sizes:
            self.sizes[px] = ImageFont.truetype(self.path, px, index=self.index, layout_engine=ImageFont.Layout.RAQM)
        return self.sizes[px]

    def lacks(self, text):
        return sorted({c for c in text if not c.isspace() and ord(c) not in self.cmap})


def runs(face, text):
    """text in stretches of one font: the language's, or the Latin one for a character it lacks."""
    out = []
    for c in text:
        use = face if c.isspace() or ord(c) in face.cmap else FACES['']
        if out and (out[-1][0] is use or c.isspace()):
            out[-1][1] += c
        else:
            out.append([use, c])
    return out


def bake(face, text, px, rtl, lang, wrap):
    """text as one sprite: the font's whole line box high (so words of a style share a centre), ink wide."""
    kw = {'direction': 'rtl' if rtl else 'ltr', 'language': lang}

    def length(line):
        return sum(f.at(px).getlength(part, **kw) for f, part in runs(face, line))

    lines = [text]
    if wrap and length(text) > wrap:
        lines, words = [], text.split(' ')
        line = words[0]
        for word in words[1:]:
            if length(line + ' ' + word) <= wrap:
                line += ' ' + word
            else:
                lines.append(line)
                line = word
        lines.append(line)
    ascent, descent = face.at(px).getmetrics()
    high = ascent + descent
    width = max(int(length(line)) + 2 for line in lines) + 8
    im = Image.new('L', (width, high * len(lines)), 0)
    d = ImageDraw.Draw(im)
    for i, line in enumerate(lines):
        parts = runs(face, line)
        if rtl and len(parts) > 1:
            raise SystemExit('%r mixes fonts in a right-to-left line' % line)
        x = width - 4 if rtl else 4
        for f, part in parts:
            d.text((x, i * high + ascent), part, font=f.at(px), fill=255, anchor='rs' if rtl else 'ls', **kw)
            x += f.at(px).getlength(part, **kw)
    box = im.getbbox()
    if not box:
        raise SystemExit('nothing drawn for %r' % text)
    # sixteen levels of coverage: half the file, the same word on the screen
    im = im.point(lambda v: (v + 8) // 17 * 17)
    return im.crop((box[0], 0, box[2], im.height))


def trim(sprites):
    """Crops the words of one style to the rows any of them inks (one line high ones only)."""
    single = [im for im in sprites.values() if im is not None]
    high = min(im.height for im in single)
    rows = [im for im in single if im.height == high]
    top = min(im.getbbox()[1] for im in rows)
    bottom = max(im.getbbox()[3] for im in rows)
    return {k: (im.crop((0, top, im.width, bottom)) if im.height == high else im) for k, im in sprites.items()}


def pack(sprites):
    """Shelves, tallest first; None when they need more than MAX_HEIGHT rows."""
    order = sorted(sprites.items(), key=lambda kv: (-kv[1].height, -kv[1].width, kv[0]))
    boxes, x, y, shelf = {}, PAD, PAD, 0
    for key, im in order:
        if im.width + 2 * PAD > WIDTH:
            raise SystemExit('%r is %d px wide' % (key, im.width))
        if x + im.width + PAD > WIDTH:
            x, y, shelf = PAD, y + shelf + PAD, 0
        boxes[key] = [x, y, im.width, im.height]
        x += im.width + PAD
        shelf = max(shelf, im.height)
    height = y + shelf + PAD
    if height > MAX_HEIGHT:
        return None
    sheet = Image.new('L', (WIDTH, height), 0)
    for key, im in sprites.items():
        sheet.paste(im, tuple(boxes[key][:2]))
    return boxes, sheet


def translate(words, key, derived):
    source = derived.get(key)
    if source is None:
        return words.get(key, key)
    text = words.get(source, source).replace('{0}', '').strip()
    return text.rstrip(':：').strip()


def build(code, words, spec, face):
    rtl = code in RTL
    for fit in (1.0, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7):
        sprites = {}
        for style, keys in spec['words'].items():
            px = round(spec['styles'][style] * SCALE * fit)
            wrap = spec.get('wrap', {}).get(style)
            mine = {}
            for key in keys:
                text = translate(words, key, spec['derived'])
                missing = [c for c in face.lacks(text) if ord(c) not in FACES[''].cmap]
                if missing:
                    raise SystemExit('%s: %r needs %s, which %s lacks' % (code, text, ' '.join(missing), face.path))
                mine['%s:%s' % (style, key)] = bake(face, text, px, rtl, code.split('-')[0],
                                                    wrap and round(wrap * SCALE * fit))
            sprites.update(trim(mine))
        for style, chars in spec['glyphs'].items():
            px = round(spec['styles'][style] * SCALE)
            latin = FACES['']
            sprites.update(trim({'%s:%s' % (style, c): bake(latin, c, px, False, 'en', None) for c in chars}))
        packed = pack(sprites)
        if packed:
            return packed, fit
    raise SystemExit('%s: does not fit %d rows' % (code, MAX_HEIGHT))


def write(name, boxes, sheet):
    head = json.dumps({'width': sheet.width, 'height': sheet.height, 'scale': SCALE, 'boxes': boxes},
                      ensure_ascii=True, separators=(',', ':'), sort_keys=True)
    body = zlib.compress(sheet.tobytes(), 9)
    with open(os.path.join(OUT, name + '.bin'), 'wb') as f:
        f.write(head.encode('ascii') + b'\n' + body)
    return len(head) + 1 + len(body)


FACES = {}


def main(argv):
    if not features.check('raqm'):
        raise SystemExit('Pillow without libraqm: Arabic, Hebrew and Thai would not be set properly')
    fonts, only = dict(FONTS), None
    args = list(argv)
    while args:
        a = args.pop(0)
        if a == '--font':
            code, _, path = args.pop(0).partition('=')
            fonts[code] = path
        elif a == '--only':
            only = args.pop(0)
        else:
            raise SystemExit(__doc__)
    with open(os.path.join(HERE, 'tools', 'page_words.json'), encoding='utf-8') as f:
        spec = json.load(f)
    FACES[''] = Face(fonts[''])
    os.makedirs(OUT, exist_ok=True)
    if not only:
        fixed = shapes()
        fixed.update(icons())
        boxes, sheet = pack(fixed)
        print('%-6s %4d rows  %6d bytes' % ('shapes', sheet.height, write('shapes', boxes, sheet)))
    codes = ['en'] + sorted(n[:-5] for n in os.listdir(os.path.join(HERE, 'locales')) if n.endswith('.json'))
    for code in codes:
        if only and code != only:
            continue
        words = {}
        if code != 'en':
            with open(os.path.join(HERE, 'locales', code + '.json'), encoding='utf-8') as f:
                words = json.load(f)['words']
        path = fonts.get(code, fonts[''])
        face = FACES.setdefault(path, Face(path))
        (boxes, sheet), fit = build(code, words, spec, face)
        print('%-6s %4d rows  %6d bytes%s' % (code, sheet.height, write(code, boxes, sheet),
                                              '' if fit == 1 else '  (words at %d %%)' % round(fit * 100)))


if __name__ == '__main__':
    main(sys.argv[1:])
