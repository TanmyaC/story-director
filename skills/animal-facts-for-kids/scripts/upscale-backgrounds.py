#!/usr/bin/env python3
"""Sharpen small background paintings with Real-ESRGAN (free, runs on CPU).

  models/chatterbox-venv/bin/python -I scripts/upscale-backgrounds.py art/elephant

Reads <art>/backgrounds/*.png, writes <art>/backgrounds-hd/*.jpg at 2560x1440.
The renderer uses backgrounds-hd/ when it exists. Originals are never changed.
A little of the plain (Lanczos) resize is mixed back in so the watercolor paper
texture survives instead of looking plastic.
"""
import sys, time
from pathlib import Path
import numpy as np
import torch
from PIL import Image
from spandrel import ModelLoader

SKILL = Path(__file__).resolve().parent.parent
TARGET = (2560, 1440)
TILE, PAD = 256, 16
TEXTURE_MIX = 0.25  # share of the plain resize kept for paper texture


def upscale(model, img):
    x = torch.from_numpy(np.asarray(img).astype(np.float32) / 255).permute(2, 0, 1)[None]
    _, _, h, w = x.shape
    s = model.scale
    out = torch.zeros(1, 3, h * s, w * s)
    with torch.inference_mode():
        for y in range(0, h, TILE):
            for x0 in range(0, w, TILE):
                ya, yb = max(0, y - PAD), min(h, y + TILE + PAD)
                xa, xb = max(0, x0 - PAD), min(w, x0 + TILE + PAD)
                r = model(x[:, :, ya:yb, xa:xb]).clamp(0, 1)
                ty, tx = (y - ya) * s, (x0 - xa) * s
                th, tw = (min(h, y + TILE) - y) * s, (min(w, x0 + TILE) - x0) * s
                out[:, :, y * s:y * s + th, x0 * s:x0 * s + tw] = r[:, :, ty:ty + th, tx:tx + tw]
    arr = (out[0].permute(1, 2, 0).numpy() * 255).round().astype(np.uint8)
    return Image.fromarray(arr)


def main(art):
    art = Path(art)
    src, dst = art / 'backgrounds', art / 'backgrounds-hd'
    dst.mkdir(exist_ok=True)
    torch.set_num_threads(max(1, torch.get_num_threads()))
    model = ModelLoader().load_from_file(str(SKILL / 'models/upscale/RealESRGAN_x4plus.pth')).eval()
    for p in sorted(src.glob('*.png')):
        t0 = time.time()
        img = Image.open(p).convert('RGB')
        big = upscale(model.model, img).resize(TARGET, Image.LANCZOS)
        plain = img.resize(TARGET, Image.LANCZOS)
        Image.blend(big, plain, TEXTURE_MIX).save(dst / (p.stem + '.jpg'), quality=92, subsampling=0)
        print(f'  {p.name}: {img.width}x{img.height} -> {TARGET[0]}x{TARGET[1]} in {time.time() - t0:.0f}s', flush=True)


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'art/elephant')
