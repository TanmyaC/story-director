#!/usr/bin/env python3
"""Split the elephant's ears off the elephant-ears pose so the renderer can flap them.

  python3 -I scripts/rig-ears.py art/elephant      (run after prep-art.py)

Writes, all on the elephant-ears canvas:
  cut/elephant-ear-left|right.png   each ear on its own
  cut/elephant-ears-front.png       the pose without its ears (head and body, drawn on top)
  cut/elephant-ears-rig.json        the hinge of each ear (where it joins the head), as fractions
The renderer draws the whole pose, then each ear stretched outward from its hinge (so the ear
looks like it flaps forward), then the front layer so the head stays in front of the ears.
Ear outlines are fractions of the canvas: adjust them if the pose is redrawn.
"""
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

W0, H0 = 398, 389  # the canvas the outlines were measured on
# Outer edges reach well past the drawing (transparent there anyway); inner edges follow the head.
EAR_LEFT = [(-15, 139), (-5, 90), (30, 50), (83, 32), (125, 30), (146, 40), (149, 83), (153, 133), (161, 178),
            (168, 219), (160, 252), (117, 256), (65, 238), (20, 205), (-10, 170)]
EAR_RIGHT = [(276, 45), (300, 22), (339, 18), (380, 38), (405, 92), (410, 144), (398, 200), (370, 232), (328, 240),
             (322, 222), (334, 194), (338, 156), (330, 125), (306, 97), (286, 72)]
HINGE_LEFT, HINGE_RIGHT = (152, 140), (300, 130)


def main(art):
    cut = Path(art) / 'cut'
    im = Image.open(cut / 'elephant-ears.png').convert('RGBA')
    w, h = im.size
    sx, sy = w / W0, h / H0
    arr = np.asarray(im).astype(np.float32)

    def mask(pts):
        m = Image.new('L', (w, h), 0)
        ImageDraw.Draw(m).polygon([(x * sx, y * sy) for x, y in pts], fill=255)
        return np.asarray(m).astype(np.float32) / 255

    def save(a, name):
        out = arr.copy()
        out[..., 3] *= a
        Image.fromarray(out.clip(0, 255).astype(np.uint8)).save(cut / name)
    left, right = mask(EAR_LEFT), mask(EAR_RIGHT)
    save(left, 'elephant-ear-left.png')
    save(right, 'elephant-ear-right.png')
    save(1 - np.maximum(left, right), 'elephant-ears-front.png')
    rig = {'hingeLeft': [HINGE_LEFT[0] / W0, HINGE_LEFT[1] / H0], 'hingeRight': [HINGE_RIGHT[0] / W0, HINGE_RIGHT[1] / H0]}
    (cut / 'elephant-ears-rig.json').write_text(json.dumps(rig, indent=2))
    print(json.dumps(rig))


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'art/elephant')
