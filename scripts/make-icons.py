"""Generate PWA icons (speedometer gauge) as pure-Python PNGs — no dependencies.

Usage: python scripts/make-icons.py   (writes icons/ at the repo root)
"""
import math
import os
import struct
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'icons')

BG = (19, 19, 22)         # #131316
ACCENT = (10, 132, 255)   # #0a84ff (iOS blue, matches the UI)
WHITE = (242, 242, 247)   # #f2f2f7


def write_png(path, size, pixels):
    def chunk(typ, data):
        c = typ + data
        return struct.pack('>I', len(data)) + c + struct.pack('>I', zlib.crc32(c) & 0xffffffff)

    raw = bytearray()
    row = size * 3
    for y in range(size):
        raw.append(0)  # filter: none
        raw += pixels[y * row:(y + 1) * row]
    ihdr = struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0)  # 8-bit RGB
    data = (b'\x89PNG\r\n\x1a\n'
            + chunk(b'IHDR', ihdr)
            + chunk(b'IDAT', zlib.compress(bytes(raw), 9))
            + chunk(b'IEND', b''))
    with open(path, 'wb') as f:
        f.write(data)


def draw(size):
    px = bytearray(size * size * 3)
    c = size / 2
    R = size * 0.46
    ang = math.radians(-40)                      # needle points up-right
    nx = c + 0.62 * R * math.cos(ang)
    ny = c + 0.62 * R * math.sin(ang)
    dx, dy = nx - c, ny - c
    L2 = dx * dx + dy * dy

    def seg_dist(x, y):
        t = max(0.0, min(1.0, ((x - c) * dx + (y - c) * dy) / L2))
        return math.hypot(x - (c + t * dx), y - (c + t * dy))

    for y in range(size):
        for x in range(size):
            i = (y * size + x) * 3
            r = math.hypot(x - c + 0.5, y - c + 0.5)
            col = BG
            if 0.72 * R <= r <= 0.90 * R:
                col = ACCENT                     # gauge ring
            if r <= 0.10 * R or seg_dist(x, y) <= 0.045 * R:
                col = WHITE                      # hub + needle
            px[i], px[i + 1], px[i + 2] = col
    return px


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for size in (192, 512):
        write_png(os.path.join(OUT, 'icon-%d.png' % size), size, draw(size))
        print('wrote icons/icon-%d.png' % size)