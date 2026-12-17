#!/usr/bin/env python3
"""Generates obsidian-and-gold Wraeclast compass PNG & ICO icons for Tauri v2 (stdlib only)."""
import math
import os
import struct
import zlib

OUT_DIR = os.path.join(os.path.dirname(__file__), "..", "apps", "desktop", "src-tauri", "icons")
os.makedirs(OUT_DIR, exist_ok=True)


def render_rgba(size: int) -> bytes:
    buf = bytearray(size * size * 4)
    cx = (size - 1) / 2.0
    cy = (size - 1) / 2.0
    r_outer = size * 0.46
    r_ring = size * 0.38
    r_inner = size * 0.14

    for y in range(size):
        for x in range(size):
            dx = x - cx
            dy = y - cy
            dist = math.hypot(dx, dy)
            idx = (y * size + x) * 4

            if dist > r_outer:
                buf[idx : idx + 4] = b"\x00\x00\x00\x00"
                continue

            # Obsidian base
            r, g, b, a = 12, 12, 18, 255

            # Outer antique-gold rim
            if dist >= r_ring:
                t = (dist - r_ring) / max(1e-6, (r_outer - r_ring))
                r = int(175 + 65 * (1 - abs(t - 0.5) * 2))
                g = int(132 + 58 * (1 - abs(t - 0.5) * 2))
                b = int(52 + 30 * (1 - abs(t - 0.5) * 2))
            else:
                # Subtle radial glow inside
                glow = max(0.0, 1.0 - dist / r_ring)
                r = int(14 + 28 * glow)
                g = int(14 + 22 * glow)
                b = int(22 + 14 * glow)

                # Four-point gold compass star
                ax = abs(dx)
                ay = abs(dy)
                star = (ax / (size * 0.34)) ** 0.55 + (ay / (size * 0.34)) ** 0.55
                if star < 1.0:
                    r, g, b = 232, 185, 92

                # Crimson Vaal core jewel
                if dist < r_inner:
                    core = 1.0 - dist / r_inner
                    r = int(185 + 65 * core)
                    g = int(32 + 38 * core)
                    b = int(42 + 25 * core)

            buf[idx] = max(0, min(255, r))
            buf[idx + 1] = max(0, min(255, g))
            buf[idx + 2] = max(0, min(255, b))
            buf[idx + 3] = a
    return bytes(buf)


def encode_png(size: int, rgba: bytes) -> bytes:
    def chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    raw = bytearray()
    stride = size * 4
    for y in range(size):
        raw.append(0)
        raw.extend(rgba[y * stride : (y + 1) * stride])

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(bytes(raw), 9))
        + chunk(b"IEND", b"")
    )


def write_ico(path: str, png_entries: list[tuple[int, bytes]]) -> None:
    count = len(png_entries)
    header = struct.pack("<HHH", 0, 1, count)
    dir_entries = bytearray()
    offset = 6 + 16 * count
    blobs = bytearray()
    for size, png_data in png_entries:
        w = 0 if size >= 256 else size
        h = 0 if size >= 256 else size
        dir_entries.extend(
            struct.pack("<BBBBHHII", w, h, 0, 0, 1, 32, len(png_data), offset)
        )
        blobs.extend(png_data)
        offset += len(png_data)
    with open(path, "wb") as f:
        f.write(header + dir_entries + blobs)


png32 = encode_png(32, render_rgba(32))
png128 = encode_png(128, render_rgba(128))
png256 = encode_png(256, render_rgba(256))

with open(os.path.join(OUT_DIR, "32x32.png"), "wb") as f:
    f.write(png32)
with open(os.path.join(OUT_DIR, "128x128.png"), "wb") as f:
    f.write(png128)
write_ico(os.path.join(OUT_DIR, "icon.ico"), [(32, png32), (128, png128), (256, png256)])
print("Generated Tauri icons in", OUT_DIR)
