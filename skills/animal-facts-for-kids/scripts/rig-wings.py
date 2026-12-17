#!/usr/bin/env python3
"""Split Ollie's wings off his body so the renderer can flap them.

  python3 -I scripts/rig-wings.py art/elephant      (run after prep-art.py; needs opencv-python-headless)

Reads cut/owl-front.png (+ owl-talk, owl-blink, which prep-art aligned to it) and writes:
  cut/owl-body-front|talk|blink.png  body with the wings removed and the gap painted in
  cut/owl-wing-left|right.png        each wing on its own, same canvas size as the body
  cut/owl-scarf-over.png             scarf bits that lie over the wings (drawn on top)
  cut/owl-rig.json                   shoulder pivots, as fractions of the canvas
All layers share one canvas: draw body, then wings, then scarf-over at the same spot to rebuild the owl.
Wing outlines and the body outline are fractions of the owl-front canvas; if a new owl is
drawn, adjust WING_LEFT / BODY to match it (the right wing is the mirror of the left).
"""
import json, sys
from pathlib import Path
import numpy as np
import cv2
from PIL import Image, ImageDraw
from scipy import ndimage

# Left wing outline (x, y as fractions of width, height). The right wing mirrors it.
WING_LEFT = [(0.139, 0.532), (0.258, 0.538), (0.268, 0.620), (0.261, 0.752), (0.233, 0.827),
             (0.182, 0.876), (0.071, 0.855), (0.005, 0.752), (0.010, 0.658), (0.056, 0.575)]
PIVOT_LEFT = (0.223, 0.564)  # shoulder, under the scarf
# The body hidden under the wings: an ellipse (cx, cy, rx, ry) in fractions.
BODY = (0.499, 0.699, 0.334, 0.297)


def poly(pts, w, h):
    m = Image.new('L', (w, h), 0)
    ImageDraw.Draw(m).polygon([(x * w, y * h) for x, y in pts], fill=255)
    return np.asarray(m) > 0


def main(art):
    cut = Path(art) / 'cut'
    front = np.asarray(Image.open(cut / 'owl-front.png').convert('RGBA')).astype(np.float32)
    h, w = front.shape[:2]
    left = poly(WING_LEFT, w, h)
    right = poly([(1 - x, y) for x, y in WING_LEFT], w, h)
    wings_area = left | right
    # Scarf pixels (teal) stay with the body and are redrawn over the wings.
    hsv = cv2.cvtColor(front[..., :3].astype(np.uint8), cv2.COLOR_RGB2HSV)
    teal = (hsv[..., 0] >= 32) & (hsv[..., 0] <= 110) & (hsv[..., 1] >= 25)
    teal = cv2.dilate(teal.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
    teal &= wings_area
    wing_px = wings_area & ~teal & (front[..., 3] > 0)
    # Paint over the wings (and the scarf bits there) from the surrounding body.
    hole = cv2.dilate((wing_px | teal).astype(np.uint8) * 255, np.ones((5, 5), np.uint8))
    body_ell = np.zeros((h, w), np.uint8)
    cv2.ellipse(body_ell, (round(BODY[0] * w), round(BODY[1] * h)), (round(BODY[2] * w), round(BODY[3] * h)), 0, 0, 360, 255, -1)
    body_alpha = cv2.GaussianBlur(body_ell, (5, 5), 0).astype(np.float32)
    holed = hole > 0

    for face in ('front', 'talk', 'blink'):
        src = cut / f'owl-{face}.png'
        if not src.exists():
            continue
        im = np.asarray(Image.open(src).convert('RGBA')).astype(np.float32)
        bgr = cv2.cvtColor(im[..., :3].astype(np.uint8), cv2.COLOR_RGB2BGR)
        filled = cv2.cvtColor(cv2.inpaint(bgr, hole, 9, cv2.INPAINT_TELEA), cv2.COLOR_BGR2RGB)
        body = im.copy()
        body[holed, :3] = filled[holed]
        body[holed, 3] = body_alpha[holed]
        Image.fromarray(body.clip(0, 255).astype(np.uint8)).save(cut / f'owl-body-{face}.png')

    def layer(mask):
        out = front.copy()
        out[..., 3] *= mask
        return Image.fromarray(out.clip(0, 255).astype(np.uint8))

    def wing(area):
        # The scarf hid part of the wing: fill that part with the nearest wing colour.
        near_scarf = cv2.dilate(teal.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
        bright = front[..., :3].mean(axis=2) > 130  # skip the scarf's dark outline and shadow
        known = area & ~near_scarf & bright & (front[..., 3] > 200)
        _, (iy, ix) = ndimage.distance_transform_edt(~known, return_indices=True)
        out = front.copy()
        gap = area & teal
        out[gap, :3] = cv2.GaussianBlur(front[iy, ix, :3], (9, 9), 0)[gap]
        out[gap, 3] = 255
        out[..., 3] *= area
        return Image.fromarray(out.clip(0, 255).astype(np.uint8))
    wing(left).save(cut / 'owl-wing-left.png')
    wing(right).save(cut / 'owl-wing-right.png')
    layer(teal).save(cut / 'owl-scarf-over.png')
    rig = {'size': [w, h], 'pivotLeft': PIVOT_LEFT, 'pivotRight': [1 - PIVOT_LEFT[0], PIVOT_LEFT[1]]}
    (cut / 'owl-rig.json').write_text(json.dumps(rig, indent=2))
    print(json.dumps(rig))


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'art/elephant')
