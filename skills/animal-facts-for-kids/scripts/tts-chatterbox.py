#!/usr/bin/env python3
"""Expressive narration with Chatterbox (free, open source, runs on CPU).

  models/chatterbox-venv/bin/python -I scripts/tts-chatterbox.py jobs.json

jobs.json: {"reference": "<voice sample>", "jobs": [{"text", "wav", "json", "exaggeration", "cfg"}]}
For each job writes a WAV and a JSON with the duration, where speech starts/ends, and
estimated word timings (Chatterbox gives no word boundaries, so words are spread over the
voiced part of the clip by length, with extra time after punctuation).
"""
import json, os, re, sys, time
os.environ.setdefault('HF_HUB_DISABLE_XET', '1')
import numpy as np
import torch, torchaudio as ta
from chatterbox.tts import ChatterboxTTS


def voiced_span(wav, sr):
    """Start/end of speech from a short-window energy envelope."""
    x = wav.squeeze().numpy()
    win = int(sr * 0.02)
    n = len(x) // win
    if n == 0:
        return 0.0, len(x) / sr
    e = np.sqrt((x[:n * win].reshape(n, win) ** 2).mean(axis=1))
    on = np.nonzero(e > max(0.01, e.max() * 0.06))[0]
    if len(on) == 0:
        return 0.0, len(x) / sr
    return on[0] * win / sr, (on[-1] + 1) * win / sr


def word_times(text, start, end):
    tokens = text.split()
    weights = [max(1, len(re.sub(r'[^\w]', '', t))) + (3 if re.search(r'[.!?]$', t) else 1.5 if t.endswith(',') else 0) for t in tokens]
    total, t, out = sum(weights), start, []
    for tok, w in zip(tokens, weights):
        dur = (end - start) * w / total
        clean = re.sub(r'[^\w\'-]', '', tok)
        speak = dur * (0.7 if re.search(r'[.!?,]$', tok) else 0.88)  # leave the pause after punctuation silent
        out.append({'word': clean, 'start': round(t, 3), 'dur': round(speak, 3)})
        t += dur
    return out


def main(path):
    spec = json.load(open(path))
    jobs = spec['jobs']
    if not jobs:
        return
    t0 = time.time()
    model = ChatterboxTTS.from_pretrained(device='cpu')
    print(f'  voice model loaded in {time.time() - t0:.0f}s; {len(jobs)} lines to make', flush=True)
    for i, j in enumerate(jobs, 1):
        torch.manual_seed(j.get('seed', 1234))  # same text + settings -> same take
        wav = model.generate(j['text'], audio_prompt_path=spec['reference'], exaggeration=j['exaggeration'], cfg_weight=j['cfg'])
        ta.save(j['wav'], wav, model.sr)
        dur = wav.shape[1] / model.sr
        s, e = voiced_span(wav, model.sr)
        json.dump({'duration': dur, 'speechStart': s, 'speechEnd': e, 'words': word_times(j['text'], s, e)}, open(j['json'], 'w'))
        print(f'  [{i}/{len(jobs)}] {dur:4.1f}s  {j["text"][:60]}', flush=True)
    print(f'  narration done in {time.time() - t0:.0f}s', flush=True)


if __name__ == '__main__':
    main(sys.argv[1])
