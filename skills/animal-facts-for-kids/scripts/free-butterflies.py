#!/usr/bin/env python3
"""Lift painted butterflies out of a background so the renderer can make them fly.

  python3 -I scripts/free-butterflies.py art/elephant      (needs opencv-python-headless)

For each background in BUTTERFLIES it reads backgrounds-hd/<bg>.jpg (or backgrounds/<bg>.png),
cuts each butterfly out to cut-props/butterfly-<bg>-<n>.png, paints the sky back where it was,
and writes backgrounds-hd/<bg>-clean.jpg plus cut-props/butterflies.json (positions as fractions
of the background). Spots in ERASE are only painted over (blurry bits not worth animating).
Positions are fractions of the background; adjust them for new paintings.
"""
import json, sys
from pathlib import Path
import numpy as np
import cv2
from PIL import Image

BUTTERFLIES = {'bg-meadow': [(0.100, 0.239, 0.040), (0.832, 0.199, 0.040)]}
ERASE = {'bg-meadow': [(0.140, 0.305, 0.021, 0.010)]}  # x, y, radius across, radius down (fractions of width)


def main(art):
    art = Path(art)
    (art / 'cut-props').mkdir(exist_ok=True)
    info = {}
    for bg, spots in BUTTERFLIES.items():
        hd = art / 'backgrounds-hd' / f'{bg}.jpg'
        src = hd if hd.exists() else art / 'backgrounds' / f'{bg}.png'
        rgb = np.asarray(Image.open(src).convert('RGB'))
        h, w = rgb.shape[:2]
        hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV)
        # Butterfly = warm saturated colour or dark outline/antennae; sky and clouds are blue/white.
        warm = (hsv[..., 0] <= 40) & (hsv[..., 1] >= 70)
        dark = hsv[..., 2] < 160
        hole = np.zeros((h, w), np.uint8)
        info[bg] = []
        for fx, fy, rx, ry in ERASE.get(bg, []):
            cv2.ellipse(hole, (round(fx * w), round(fy * h)), (round(rx * w), round(ry * w)), 0, 0, 360, 255, -1)
        for n, (fx, fy, fr) in enumerate(spots):
            cx, cy, r = round(fx * w), round(fy * h), round(fr * w)
            box = np.zeros((h, w), bool)
            box[max(0, cy - r):cy + r, max(0, cx - r):cx + r] = True
            m = ((warm | dark) & box).astype(np.uint8) * 255
            m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
            # Keep the wings (biggest blob) plus antennae close to it, and fill holes.
            cnts, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            m = np.zeros_like(m)
            if cnts:
                body = max(cnts, key=cv2.contourArea)
                bx, by, bw, bh = cv2.boundingRect(body)
                near = lambda c: (lambda x, y, cw, ch: x >= bx - bw * 0.2 and x + cw <= bx + bw * 1.2 and y >= by - bh * 0.3 and y + ch <= by + bh)(*cv2.boundingRect(c))
                cnts = [c for c in cnts if c is body or near(c)]
                cv2.drawContours(m, cnts, -1, 255, -1)
            # Paint over the whole outline (the painting has a pale halo around each butterfly).
            hull = np.zeros_like(m)
            cv2.drawContours(hull, [cv2.convexHull(np.vstack(cnts))], -1, 255, -1)
            hole |= cv2.dilate(hull, np.ones((25, 25), np.uint8))
            ys, xs = np.nonzero(m)
            x0, x1, y0, y1 = xs.min() - 3, xs.max() + 4, ys.min() - 3, ys.max() + 4
            alpha = cv2.GaussianBlur(cv2.erode(m, np.ones((3, 3), np.uint8)), (3, 3), 0)
            sprite = np.dstack([rgb, alpha])[y0:y1, x0:x1]
            name = f'butterfly-{bg}-{n + 1}'
            Image.fromarray(sprite).save(art / 'cut-props' / f'{name}.png')
            info[bg].append({'name': name, 'x': (x0 + x1) / 2 / w, 'y': (y0 + y1) / 2 / h, 'w': (x1 - x0) / w})
        clean = cv2.inpaint(cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR), hole, 25, cv2.INPAINT_TELEA)
        clean = np.where(hole[..., None] > 0, cv2.GaussianBlur(clean, (0, 0), 6), clean)
        (art / 'backgrounds-hd').mkdir(exist_ok=True)
        cv2.imwrite(str(art / 'backgrounds-hd' / f'{bg}-clean.jpg'), clean, [cv2.IMWRITE_JPEG_QUALITY, 92])
    (art / 'cut-props' / 'butterflies.json').write_text(json.dumps(info, indent=2))
    print(json.dumps(info, indent=2))


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'art/elephant')
