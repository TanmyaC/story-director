#!/usr/bin/env python3
"""Split a tail off a pose so the renderer can swish it without moving the face.

  python3 -I scripts/rig-tail.py art/lion      (run after prep-art.py)

For each pose in TAILS writes cut/<pose>-tailpart.png (the tail), cut/<pose>-body.png (the rest)
and cut/<pose>-tail-rig.json (where the tail joins the body). Both layers share the pose's canvas:
the renderer draws the tail first, turned around the join, then the body over it.
Outlines are fractions of the pose canvas: adjust them if the picture is redrawn.
"""
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

TAILS = {
    'lion-tail': {
        'outline': [(0.0, 0.06), (0.39, 0.06), (0.39, 0.33), (0.13, 0.34), (0.10, 0.40), (0.12, 0.44),
                    (0.165, 0.46), (0.17, 0.535), (0.05, 0.54), (0.0, 0.52)],
        'pivot': (0.16, 0.50),
    },
}


def main(art):
    cut = Path(art) / 'cut'
    for pose, spec in TAILS.items():
        im = Image.open(cut / f'{pose}.png').convert('RGBA')
        w, h = im.size
        m = Image.new('L', (w, h), 0)
        ImageDraw.Draw(m).polygon([(x * w, y * h) for x, y in spec['outline']], fill=255)
        tail = np.asarray(m).astype(np.float32) / 255
        arr = np.asarray(im).astype(np.float32)
        for name, keep in [('tailpart', tail), ('body', 1 - tail)]:
            out = arr.copy(); out[..., 3] *= keep
            Image.fromarray(out.astype(np.uint8)).save(cut / f'{pose}-{name}.png')
        (cut / f'{pose}-tail-rig.json').write_text(json.dumps({'pivot': spec['pivot']}))
        print(pose, 'ok')


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'art/lion')
