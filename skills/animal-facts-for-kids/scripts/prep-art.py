#!/usr/bin/env python3
"""Turn the hand-made pose images into clean animation cutouts.

  python3 -I scripts/prep-art.py art/elephant

Reads <art>/poses/*.png and <art>/props/*.png (on white), writes <art>/cut/ and <art>/cut-props/ (RGBA, trimmed)
and <art>/cut/manifest.json. Blink/talk variants are aligned to their base pose and
only the eyes/beak are swapped in, so switching frames never makes a character jump.
"""
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage

# Variant -> (base pose, face regions as fractions of the base bbox: x0, y0, x1, y1)
VARIANTS = {
    'owl-blink': ('owl-front', [(0.10, 0.16, 0.90, 0.44)]),
    'owl-talk': ('owl-front', [(0.36, 0.30, 0.64, 0.50)]),
    'elephant-blink': ('elephant-stand', [(0.55, 0.12, 0.92, 0.48)]),
    'lion-blink': ('lion-stand', [(0.60, 0.15, 0.97, 0.52)]),
    'giraffe-blink': ('giraffe-stand', [(0.50, 0.04, 1.0, 0.26)]),
}


# Poses whose small separate pieces are part of the drawing (water drops, stomp sparkle).
KEEP_EXTRAS = {'elephant-spray', 'elephant-stomp', 'lion-roar', 'giraffe-drink'}


def cutout(path):
    rgb = np.asarray(Image.open(path).convert('RGB')).astype(np.float32)
    h, w, _ = rgb.shape
    mn = rgb.min(axis=2)
    sat = rgb.max(axis=2) - mn
    near_white = (mn > 236) & (sat < 18)
    lab, _ = ndimage.label(near_white)
    border = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    bg = np.isin(lab, border[border > 0])
    # Background fenced in by the drawing (e.g. inside a curled tail): large enclosed white patches.
    # Small ones (eye shines, highlights) stay.
    areas = ndimage.sum(near_white, lab, range(1, lab.max() + 1))
    big = [i + 1 for i, a in enumerate(areas) if a > 0.004 * h * w]
    bg |= np.isin(lab, big)
    fg = ~bg
    # Keep the character plus small parts near it (water drops, sparkles); drop
    # slivers of neighbouring images that touch the frame edge.
    comp, n = ndimage.label(fg)
    if n == 0:
        raise SystemExit(f'{path}: no character found')
    sizes = ndimage.sum(fg, comp, range(1, n + 1))
    main = int(np.argmax(sizes)) + 1
    sl = ndimage.find_objects(comp)
    my0, my1, mx0, mx1 = sl[main - 1][0].start, sl[main - 1][0].stop, sl[main - 1][1].start, sl[main - 1][1].stop
    ex, ey = 0.25 * (mx1 - mx0), 0.25 * (my1 - my0)
    keep = np.zeros_like(fg)
    for i, s in enumerate(sl, start=1):
        if sizes[i - 1] < 30:
            continue
        y0, y1, x0, x1 = s[0].start, s[0].stop, s[1].start, s[1].stop
        touches = y0 == 0 or x0 == 0 or y1 == h or x1 == w
        inside = x0 >= mx0 - ex and x1 <= mx1 + ex and y0 >= my0 - ey and y1 <= my1 + ey
        if i == main or (inside and not touches and (Path(path).stem in KEEP_EXTRAS or Path(path).stem.startswith('prop-'))):
            keep |= comp == i
    # Soft edge: pixels near the background get alpha from how far they are from white,
    # then are un-blended from white so no pale fringe remains.
    edge = keep & ~ndimage.binary_erosion(keep, iterations=2)
    alpha = keep.astype(np.float32)
    a_edge = np.clip((255 - mn) / 70.0, 0, 1)
    alpha[edge] = np.maximum(a_edge[edge], 0.0)
    alpha = np.maximum(alpha, ndimage.gaussian_filter(alpha, 0.6) * keep)
    safe = np.maximum(alpha, 1e-3)[..., None]
    col = np.clip((rgb - 255 * (1 - alpha[..., None])) / safe, 0, 255)
    rgba = np.dstack([col, alpha * 255]).astype(np.uint8)
    ys, xs = np.nonzero(alpha > 0.02)
    pad = 6
    box = (max(0, xs.min() - pad), max(0, ys.min() - pad), min(w, xs.max() + 1 + pad), min(h, ys.max() + 1 + pad))
    return Image.fromarray(rgba, 'RGBA').crop(box)


def align(base, var):
    """Find scale + offset that best places `var` over `base` (grayscale L1 on opaque pixels)."""
    b = np.asarray(base.convert('LA')).astype(np.float32)
    best = None
    for s in np.linspace(0.94, 1.06, 13):
        k = s * base.height / var.height  # match heights, then try small scale changes
        v = var.resize((max(1, round(var.width * k)), max(1, round(var.height * k))), Image.LANCZOS)
        va = np.asarray(v.convert('LA')).astype(np.float32)
        for dy in range(-14, 15, 2):
            for dx in range(-14, 15, 2):
                canvas = np.zeros_like(b)
                x0, y0 = dx + (base.width - v.width) // 2, dy + (base.height - v.height)
                xs0, ys0 = max(0, x0), max(0, y0)
                xs1, ys1 = min(base.width, x0 + v.width), min(base.height, y0 + v.height)
                if xs1 <= xs0 or ys1 <= ys0:
                    continue
                canvas[ys0:ys1, xs0:xs1] = va[ys0 - y0:ys1 - y0, xs0 - x0:xs1 - x0]
                m = (b[..., 1] > 200) & (canvas[..., 1] > 200)
                if m.sum() < 0.5 * (b[..., 1] > 200).sum():
                    continue
                err = np.abs(b[..., 0] - canvas[..., 0])[m].mean()
                if best is None or err < best[0]:
                    best = (err, v, x0, y0)
    return best


def swap_regions(base, var, regions):
    err, v, x0, y0 = align(base, var)
    placed = Image.new('RGBA', base.size)
    placed.alpha_composite(v, (max(0, x0), max(0, y0)), (max(0, -x0), max(0, -y0)))
    w, h = base.size
    mask = np.zeros((h, w), np.float32)
    yy, xx = np.mgrid[0:h, 0:w]
    for (fx0, fy0, fx1, fy1) in regions:
        cx, cy = (fx0 + fx1) / 2 * w, (fy0 + fy1) / 2 * h
        rx, ry = (fx1 - fx0) / 2 * w, (fy1 - fy0) / 2 * h
        d = ((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2
        mask = np.maximum(mask, np.clip((1 - d) / 0.35, 0, 1))
    mask *= np.asarray(placed)[..., 3] / 255.0
    out = np.asarray(base).astype(np.float32).copy()
    p = np.asarray(placed).astype(np.float32)
    out[..., :3] = out[..., :3] * (1 - mask[..., None]) + p[..., :3] * mask[..., None]
    return Image.fromarray(out.astype(np.uint8), 'RGBA'), float(err)


def feet(img):
    """X centres (fractions of width) of the feet, from the bottom rows of the cutout."""
    a = np.asarray(img)[..., 3] > 128
    rows = a[int(a.shape[0] * 0.90):]
    cols = rows.any(axis=0)
    lab, n = ndimage.label(cols)
    out = []
    for i in range(1, n + 1):
        xs = np.nonzero(lab == i)[0]
        if len(xs) > 0.03 * a.shape[1]:
            out.append(round(float(xs.mean()) / a.shape[1], 3))
    return out


def main(art):
    art = Path(art)
    out = art / 'cut'
    out.mkdir(exist_ok=True)
    cuts = {p.stem: cutout(p) for p in sorted((art / 'poses').glob('*.png'))}
    manifest = {}
    for name, (base, regions) in VARIANTS.items():
        if name in cuts and base in cuts:
            cuts[name], err = swap_regions(cuts[base], cuts[name], regions)
            manifest.setdefault('aligned', {})[name] = round(err, 2)
    for name, img in cuts.items():
        img.save(out / f'{name}.png')
        manifest.setdefault('poses', {})[name] = {'w': img.width, 'h': img.height}
    if 'elephant-stand' in cuts:
        manifest['feet'] = feet(cuts['elephant-stand'])
    # Props (car, food...) are cut out the same way into cut-props/.
    props = sorted((art / 'props').glob('*.png')) if (art / 'props').exists() else []
    if props:
        (art / 'cut-props').mkdir(exist_ok=True)
        for p in props:
            img = cutout(p)
            img.save(art / 'cut-props' / p.name)
            manifest.setdefault('props', {})[p.stem] = {'w': img.width, 'h': img.height}
    (out / 'manifest.json').write_text(json.dumps(manifest, indent=2))
    print(json.dumps(manifest, indent=2))


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'art/elephant')
