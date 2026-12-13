#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Bakes the full-screen page's atlas for every language.

  python3 tools/page_atlas.py [--font <code>=<file> ...] [--only <code>]
  python3 tools/page_atlas.py --guide-only  # reuse the other baked labels

Writes package/config/page/shapes.bin and one <code>.bin per language ("en"
is English). Each is an ASCII JSON line {"width", "height", "scale",
"boxes": {key: [x, y, w, h]}}, a newline, then the zlib-deflated 8-bit
coverage of a width x height atlas. The page (src/mgu_page.js) draws a word
as one quad, so a language needs no shaping or layout on the head unit, and
right-to-left and joined scripts come out as Pillow (with libraqm) sets them.

  shapes.bin
    s:<name>  the preview's shapes, drawn here: what rounds and softens a
              map's corners and edges, a soft light, the map's arrow, a turn
              sign, a play sign and the turn card's sample figures.
    i:<name>  the page's icons, drawn here.
  <code>.bin
    <style>:<English>  each word of tools/page_words.json in that text
              style, translated by locales/<code>.json, at "scale" device
              pixels per logical pixel (1.2: the 1600-wide page on the
              1920-wide screen, so a word is drawn texel for pixel).
    value:<c> the figures 0-9 and %.

The renderer keeps every app's atlases in one shared texture until it
restarts, so each is 1024 wide and at most 512 rows. A language whose words
do not fit is baked smaller, a step at a time.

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
CORNER, LEVELS = 96, (0, 0.25, 0.5, 1)


def ease(t):
    """How much of the map shows t of the way in from a soft edge (0..1)."""
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def picture(w, h, level):
    """An 8-bit picture from level(x, y) -> 0..1, the pixel's middle given."""
    im = Image.new('L', (w, h), 0)
    im.putdata([round(255 * max(0.0, min(1.0, level(x + 0.5, y + 0.5)))) for y in range(h) for x in range(w)])
    return im


def shapes(face):
    """The preview's shapes, drawn here as {name: Image}: what covers a map's
    corner and edges to round and soften them, a soft light, the map's arrow,
    a turn sign, a play sign and the turn card's sample figures."""
    out = {}
    # A corner of the map's window, CORNER px each way: what hides the map
    # outside a corner of radius r whose edge fades in over f. level is f / r:
    # the page picks the nearest (src/mgu_page.js preview).
    for n, level in enumerate(LEVELS):
        r, f = CORNER, level * CORNER

        def hidden(x, y, r=r, f=f):
            d = r - ((r - x) ** 2 + (r - y) ** 2) ** 0.5 if x < r and y < r else min(x, y)
            return 1 - (ease(d / f) if f > 0 else d + 0.5)

        tl = picture(CORNER, CORNER, hidden)
        out['s:corner%dtl' % n] = tl
        out['s:corner%dtr' % n] = tl.transpose(Image.FLIP_LEFT_RIGHT)
        out['s:corner%dbl' % n] = tl.transpose(Image.FLIP_TOP_BOTTOM)
        out['s:corner%dbr' % n] = tl.transpose(Image.ROTATE_180)
    # the same fade along an edge, stretched to the edge's length
    left = picture(64, 4, lambda x, y: 1 - ease(x / 64))
    out['s:fadeL'] = left
    out['s:fadeR'] = left.transpose(Image.FLIP_LEFT_RIGHT)
    out['s:fadeT'] = left.transpose(Image.ROTATE_270)
    out['s:fadeB'] = left.transpose(Image.ROTATE_90)
    # a soft round light, stretched under the map
    out['s:glow'] = picture(128, 128, lambda x, y: ease(1 - (((x - 64) ** 2 + (y - 64) ** 2) ** 0.5) / 64) ** 1.5)

    def arrow(d, n):   # the map's arrow
        d.polygon([(0.5 * n, 0.1 * n), (0.86 * n, 0.88 * n), (0.5 * n, 0.68 * n), (0.14 * n, 0.88 * n)], fill=255)

    def play(d, n):
        d.polygon([(0.3 * n, 0.16 * n), (0.84 * n, 0.5 * n), (0.3 * n, 0.84 * n)], fill=255)

    def turn(d, n):    # up, then round to the right, with a head
        stroke(d, n, [(0.28, 0.9), (0.28, 0.56), (0.31, 0.44), (0.4, 0.37), (0.52, 0.35), (0.76, 0.35)], 0.12)
        stroke(d, n, [(0.6, 0.16), (0.8, 0.35), (0.6, 0.54)], 0.12)

    out['s:arrow'] = icon(40, arrow)
    out['s:play'] = icon(40, play)
    out['s:turn'] = icon(40, turn)
    out['s:times'] = icon(12, times)
    # the turn card's sample figures, in the page's own face
    font = face.at(round(30 * SCALE))
    for text in ('200 m', '14:08', 'Beem-Net'):
        box = font.getbbox(text)
        im = Image.new('L', (box[2] - box[0] + 2, box[3] - box[1] + 2), 0)
        ImageDraw.Draw(im).text((1 - box[0], 1 - box[1]), text, font=font, fill=255)
        out['s:' + text] = im
    # Beem-Net's own menu path. The picture stays in its foreground player.
    for k, text in {
        'classic': 'iDrive',
        'legacy': 'Close the original Maps on cluster',
        'media1': 'Open Beem-Net in Park',
        'media2': 'Media & streaming  ›  Cluster',
        'media3': 'Video in the MGU Maps layout',
        'media4': 'Play a YouTube video in full screen'
    }.items():
        line = bake(face, text, 26, False, 'en', None)
        out['s:' + k] = line.crop(line.getbbox())
    return out


def icon(size, paint):
    """A white-on-black icon of size logical px, drawn four times larger and reduced."""
    px = round(size * SCALE)
    big = Image.new('L', (px * 4, px * 4), 0)
    d = ImageDraw.Draw(big)
    paint(d, px * 4)
    return big.resize((px, px), Image.LANCZOS)


def times(d, n):
    for a, b in ((0.16, 0.84), (0.84, 0.16)):
        stroke(d, n, [(a, 0.16), (b, 0.84)], 0.2)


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

    def up(d, n):
        stroke(d, n, [(0.14, 0.48), (0.50, 0.12), (0.86, 0.48)], 0.10)
        stroke(d, n, [(0.50, 0.16), (0.50, 0.92)], 0.10)

    arrow = icon(26, up)
    return {'i:up': arrow, 'i:left': arrow.rotate(90), 'i:down': arrow.rotate(180), 'i:right': arrow.rotate(270),
            'i:back': icon(24, back), 'i:check': icon(24, check), 'i:map': icon(44, phone), 'i:full': icon(44, full),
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


def pack_shapes(sprites):
    """Fill gaps between the preview's square masks and wide captions.
    Track the height of each column including a clear filtering margin.
    Language sheets use shelves since their text has uniform heights.
    """
    top = [PAD] * WIDTH
    edges = {PAD, WIDTH}
    boxes = {}
    # Place wide labels first, then squares by descending size, then thin strips.
    def order(k):
        w, h = sprites[k].size
        return h - w, -h, k

    for key in sorted(sprites, key=order):
        w, h = sprites[key].size
        span = w + PAD
        candidates = edges | {x - span for x in edges}
        y, x = min((max(top[x:x+span]), x) for x in candidates if PAD <= x <= WIDTH - span)
        boxes[key] = [x, y, w, h]
        top[x:x+span] = [y + h + PAD] * span
        edges.update((x, x + span))
    if max(top) > MAX_HEIGHT:
        raise SystemExit('preview shapes exceed the page atlas')
    sheet = Image.new('L', (WIDTH, max(top)), 0)
    for key, im in sprites.items():
        sheet.paste(im, tuple(boxes[key][:2]))
    return boxes, sheet


def pack(sprites):
    """Shelves, tallest first; None when they need more than MAX_HEIGHT rows."""
    order = sorted(sprites.items(), key=lambda kv: (-kv[1].height, -kv[1].width, kv[0]))
    boxes, shelves, height = {}, [], PAD
    for key, im in order:
        if im.width + 2 * PAD > WIDTH:
            raise SystemExit('%r is %d px wide' % (key, im.width))
        # Reuse earlier gaps before starting another shelf.
        for index, (x, y) in enumerate(shelves):
            if x + im.width + PAD <= WIDTH:
                break
        else:
            x, y, index = PAD, height, len(shelves)
            shelves.append((x, y))
            height += im.height + PAD
        boxes[key] = [x, y, im.width, im.height]
        shelves[index] = (x + im.width + PAD, y)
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


def guide(code, face):
    """One quad per line. Keep help separate from the native settings strings."""
    with open(os.path.join(HERE, 'tools', 'page_guide.json'), encoding='utf-8') as f:
        table = json.load(f)
    items = table[code]
    if isinstance(items, str):
        items = table[items]
    assert len(items) == len(table['keys'])
    result = {}
    for key, text in zip(table['keys'], items):
        assert not (set(map(ord, face.lacks(text))) - FACES[''].cmap), (code, text)
        px = 27 if key in ('quality', 'fit') else 23
        im = bake(face, text, px, code in RTL, code.split('-')[0], None)
        result['guide:' + key] = im.crop(im.getbbox())
    return result


def update_guide(code, face):
    """Preserve all existing glyphs, even on a build host with different fonts."""
    with open(os.path.join(OUT, code + '.bin'), 'rb') as f:
        head = json.loads(f.readline())
        page = Image.frombytes('L', (head['width'], head['height']), zlib.decompress(f.read()))
    sprites = {k: page.crop((x, y, x+w, y+h)) for k, (x, y, w, h) in head['boxes'].items()
               if not k.startswith('guide:')}
    sprites.update(guide(code, face))
    packed = pack(sprites)
    if not packed:
        raise SystemExit(code + ': guide exceeds the page atlas')
    return packed, 1.0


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
        sprites.update(guide(code, face))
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
    guide_only = '--guide-only' in args
    if guide_only:
        args.remove('--guide-only')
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
    if not only and not guide_only:
        fixed = shapes(FACES[''])
        fixed.update(icons())
        boxes, sheet = pack_shapes(fixed)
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
        (boxes, sheet), fit = update_guide(code, face) if guide_only else build(code, words, spec, face)
        print('%-6s %4d rows  %6d bytes%s' % (code, sheet.height, write(code, boxes, sheet),
                                              '' if fit == 1 else '  (words at %d %%)' % round(fit * 100)))


if __name__ == '__main__':
    main(sys.argv[1:])
