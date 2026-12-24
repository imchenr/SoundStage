"""Generate desktop icons from the geometry and colors in public/mark.svg.
Uses only the Python standard library. Generated files are checked into build/.
"""
import math
import pathlib
import struct
import zlib

ROOT = pathlib.Path(__file__).resolve().parent.parent / "build"
ROOT.mkdir(exist_ok=True)


def png(size):
    rows = bytearray()
    samples = 3 if size <= 256 else 1
    segments = [(6, 18, 22), (13, 10, 30), (20, 5, 35), (27, 13, 27), (34, 17, 23)]
    for y in range(size):
        rows.append(0)
        for x in range(size):
            color = [0, 0, 0, 0]
            for sy in range(samples):
                for sx in range(samples):
                    px = (x + (sx + .5) / samples) * 40 / size
                    py = (y + (sy + .5) / samples) * 40 / size
                    dx = max(10 - px, 0, px - 30)
                    dy = max(10 - py, 0, py - 30)
                    inside = dx * dx + dy * dy <= 100
                    stroke = any((px - bx) ** 2 + (py - min(max(py, by), ey)) ** 2 <= 1.7 ** 2 for bx, by, ey in segments)
                    c = (80, 229, 194, 255) if stroke else ((17, 21, 27, 255) if inside else (0, 0, 0, 0))
                    color = [a + b for a, b in zip(color, c)]
            rows.extend(round(v / (samples * samples)) for v in color)

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xffffffff)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b"")


images = {size: png(size) for size in (16, 32, 48, 64, 128, 256, 512, 1024)}
(ROOT / "icon.png").write_bytes(images[512])
entries = []
body = bytearray()
for size in (16, 32, 48, 256):
    data = images[size]
    entries.append(struct.pack("<BBBBHHII", size % 256, size % 256, 0, 0, 1, 32, len(data), 6 + 4 * 16 + len(body)))
    body.extend(data)
(ROOT / "icon.ico").write_bytes(struct.pack("<HHH", 0, 1, len(entries)) + b"".join(entries) + body)
body = bytearray()
for kind, size in ((b"icp4", 16), (b"icp5", 32), (b"icp6", 64), (b"ic07", 128), (b"ic08", 256), (b"ic09", 512), (b"ic10", 1024)):
    body.extend(kind + struct.pack(">I", len(images[size]) + 8) + images[size])
(ROOT / "icon.icns").write_bytes(b"icns" + struct.pack(">I", len(body) + 8) + body)
print("Generated PNG, ICO and ICNS icons from the existing Soundstage mark.")
