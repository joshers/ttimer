"""Generate the PNG app icons (no dependencies). Run: python3 scripts/make_icons.py"""
import math
import os
import struct
import zlib

OUT = os.path.join(os.path.dirname(__file__), "..", "public", "icons")

BG = (0x15, 0x17, 0x1C)
FACE = (0xFF, 0xFF, 0xFF)
WEDGE = (0xE5, 0x32, 0x2D)
FRACTION = 2 / 3  # wedge size, counter-clockwise from 12 o'clock


def png(path, w, h, rows):
    raw = b"".join(b"\x00" + bytes(r) for r in rows)

    def chunk(t, d):
        c = t + d
        return struct.pack(">I", len(d)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)

    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
    data += chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(data)


def color_at(x, y, size, scale, rounded):
    """Return RGBA at a point in 0..size space. scale shrinks the face for maskable safe zone."""
    c = size / 2
    u = (x - c) / (size / 512)
    v = (y - c) / (size / 512)
    # Rounded-square background
    if rounded:
        r = 112
        ax, ay = abs(u) - (256 - r), abs(v) - (256 - r)
        if ax > 0 and ay > 0 and ax * ax + ay * ay > r * r:
            return None
    d = math.hypot(u, v) / scale
    if d <= 22:
        return BG
    if d <= 170:
        a = math.atan2(u, -v)  # clockwise from top
        ccw = (-a) % (2 * math.pi)
        if ccw <= FRACTION * 2 * math.pi:
            return WEDGE
        return FACE
    if d <= 196:
        return FACE
    return BG


def render(size, scale=1.0, rounded=True, ss=4):
    rows = []
    for py in range(size):
        row = []
        for px in range(size):
            acc = [0, 0, 0, 0]
            for sy in range(ss):
                for sx in range(ss):
                    col = color_at(px + (sx + 0.5) / ss, py + (sy + 0.5) / ss, size, scale, rounded)
                    if col is not None:
                        acc[0] += col[0]; acc[1] += col[1]; acc[2] += col[2]; acc[3] += 255
            n = ss * ss
            alpha = acc[3] / n
            if alpha:
                k = 255 / acc[3]
                row += [round(acc[0] * k), round(acc[1] * k), round(acc[2] * k), round(alpha)]
            else:
                row += [0, 0, 0, 0]
        rows.append(row)
    return rows


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    jobs = [
        ("icon-192.png", 192, 1.0, True),
        ("icon-512.png", 512, 1.0, True),
        ("icon-maskable-512.png", 512, 0.78, False),  # full bleed, face inside safe zone
        ("apple-touch-icon.png", 180, 0.9, False),  # iOS applies its own rounding
    ]
    for name, size, scale, rounded in jobs:
        png(os.path.join(OUT, name), size, size, render(size, scale, rounded))
        print("wrote", name)
