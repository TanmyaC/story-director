// Audio stage: per-line TTS with word timings (edge-tts), a timeline with child-response
// pauses, synthesized placeholder animal sounds, and a final ffmpeg mix.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const PY_TTS = `
import asyncio, json, os, sys, edge_tts, edge_tts.network
text, voice, rate, out_mp3, out_json = sys.argv[1:6]
# Behind a corporate/cloud HTTPS proxy: route through it and trust its CA.
proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy") or None
if os.environ.get("SSL_CERT_FILE"):
    edge_tts.network.SSL_CTX.load_verify_locations(os.environ["SSL_CERT_FILE"])
async def main():
    comm = edge_tts.Communicate(text, voice, rate=rate, boundary="WordBoundary", proxy=proxy)
    words = []
    with open(out_mp3, "wb") as f:
        async for chunk in comm.stream():
            if chunk["type"] == "audio":
                f.write(chunk["data"])
            elif chunk["type"] == "WordBoundary":
                words.append({"word": chunk.get("text", ""), "start": chunk["offset"] / 1e7, "dur": chunk["duration"] / 1e7})
    json.dump(words, open(out_json, "w"))
asyncio.run(main())
`;

export function probeDuration(file) {
  const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim();
  return Number(out);
}

function estimateWords(text, rate) {
  // ~2.3 words/sec at normal speed, slowed by the requested rate.
  const pct = Number(String(rate).replace('%', '')) || 0;
  const wps = 2.3 * (1 + pct / 100);
  const words = text.split(/\s+/).filter(Boolean);
  let t = 0.1;
  return words.map(w => {
    const dur = Math.max(0.22, w.replace(/[^\p{L}\p{N}]/gu, '').length * 0.075) / (wps / 2.3);
    const item = { word: w.replace(/[^\p{L}\p{N}'-]/gu, ''), start: t, dur };
    t += dur + 0.06 + (/[.!?]$/.test(w) ? 0.35 : /,$/.test(w) ? 0.15 : 0);
    return item;
  });
}

// Show the script's own words (with punctuation) but keep the voice's timings.
const norm = w => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
function alignTokens(text, timed) {
  const tokens = text.split(/\s+/).filter(Boolean);
  let j = 0;
  return tokens.map(tok => {
    const k = timed.findIndex((w, i) => i >= j && norm(w.word) && norm(tok).startsWith(norm(w.word)));
    const hit = k >= 0 ? timed[k] : timed[Math.min(j, timed.length - 1)] || { start: 0, dur: 0.3 };
    if (k >= 0) j = k + 1;
    return { word: tok, start: hit.start, dur: hit.dur };
  });
}

// Returns { file|null, words, duration } for one spoken line.
export function speak(text, { voice, rate, cacheDir, allowEstimate }) {
  fs.mkdirSync(cacheDir, { recursive: true });
  const key = crypto.createHash('sha1').update(`${voice}|${rate}|${text}`).digest('hex').slice(0, 16);
  const mp3 = path.join(cacheDir, `${key}.mp3`);
  const json = path.join(cacheDir, `${key}.json`);
  if (!(fs.existsSync(mp3) && fs.existsSync(json) && fs.statSync(mp3).size > 0)) {
    try {
      execFileSync('python3', ['-c', PY_TTS, text, voice, rate, mp3, json], { stdio: ['ignore', 'ignore', 'pipe'], timeout: 60000 });
    } catch (e) {
      for (const f of [mp3, json]) fs.rmSync(f, { force: true });
      if (!allowEstimate) throw new Error(`TTS failed for "${text}". Is speech.platform.bing.com reachable? Use --preview-silent to render without voice.\n${String(e.stderr || e.message).slice(-400)}`);
      const words = estimateWords(text, rate);
      const last = words[words.length - 1];
      return { file: null, words, duration: last.start + last.dur + 0.2 };
    }
  }
  const words = JSON.parse(fs.readFileSync(json, 'utf8'));
  return { file: mp3, words, duration: probeDuration(mp3) };
}

// Build an absolute timeline from the episode's segments.
// ---------- Chatterbox (expressive, free, local) ----------
// Mood -> emotion intensity (exaggeration) and pacing (cfg: lower = livelier).
const MOODS = {
  excited: { exaggeration: 0.85, cfg: 0.3 },
  happy: { exaggeration: 0.7, cfg: 0.4 },
  curious: { exaggeration: 0.62, cfg: 0.42 },
  whisper: { exaggeration: 0.35, cfg: 0.5 },
  calm: { exaggeration: 0.5, cfg: 0.5 },
  sing: { exaggeration: 0.9, cfg: 0.3 },
  playful: { exaggeration: 0.5, cfg: 0.5 }, // soft and smiley, for "stomp, stomp" style lines
};
const FACT_SCENES = new Set(['big', 'trunk', 'ears', 'skin', 'legs', 'eat', 'baby', 'recap']);
export function moodFor(s) {
  if (s.mood) return s.mood;
  const text = s.say.trim();
  if (s.scene === 'song' && s.line) return 'sing';
  if (/^shh/i.test(text)) return 'whisper';
  if (FACT_SCENES.has(s.scene)) return /\?$/.test(text) ? 'curious' : /!$/.test(text) ? 'happy' : 'calm';
  return /\?$/.test(text) ? 'curious' : /!$/.test(text) ? 'excited' : 'happy';
}
function chatterboxAll(ep, skillRoot, cacheDir) {
  const ref = path.resolve(skillRoot, ep.tts.reference);
  const py = path.join(skillRoot, 'models', 'chatterbox-venv', 'bin', 'python');
  if (!fs.existsSync(py)) throw new Error('Chatterbox is not installed: see SKILL.md (Voice).');
  fs.mkdirSync(cacheDir, { recursive: true });
  const refHash = crypto.createHash('sha1').update(fs.readFileSync(ref)).digest('hex').slice(0, 8);
  const results = new Map(), jobs = [];
  for (const s of ep.segments.filter(x => x.say)) {
    const m = MOODS[moodFor(s)] || MOODS.happy;
    const key = crypto.createHash('sha1').update(`cb|${refHash}|${m.exaggeration}|${m.cfg}|${s.say}${s.seed != null ? `|seed${s.seed}` : ''}`).digest('hex').slice(0, 16);
    const wav = path.join(cacheDir, `${key}.wav`), json = path.join(cacheDir, `${key}.cb.json`);
    results.set(s, { wav, json });
    if (!(fs.existsSync(wav) && fs.existsSync(json)) && !jobs.some(j => j.wav === wav)) jobs.push({ text: s.say, wav, json, ...m, ...(s.seed != null ? { seed: s.seed } : {}) }); // "seed": try another take of a line
  }
  if (jobs.length) {
    const spec = path.join(cacheDir, 'jobs.json');
    fs.writeFileSync(spec, JSON.stringify({ reference: ref, jobs }));
    console.log(`Making ${jobs.length} narration lines with Chatterbox (slow on CPU, cached afterwards)...`);
    execFileSync(py, ['-I', path.join(skillRoot, 'scripts', 'tts-chatterbox.py'), spec], {
      stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, HF_HOME: path.join(skillRoot, 'models', 'hf'), HF_HUB_DISABLE_XET: '1' },
    });
  }
  // Slow the delivery for toddlers without changing pitch or expression (tempo < 1 = slower).
  const tempo = ep.tts.tempo ?? 1;
  const out = new Map();
  for (const [s, r] of results) {
    const info = JSON.parse(fs.readFileSync(r.json, 'utf8'));
    let file = r.wav;
    if (tempo !== 1) {
      file = r.wav.replace(/\.wav$/, `-tempo${tempo}.wav`);
      if (!fs.existsSync(file)) execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', r.wav, '-af', `rubberband=tempo=${tempo}:pitchq=quality:formant=preserved`, file]);
    }
    const k = 1 / tempo;
    out.set(s, { file, words: info.words.map(w => ({ ...w, start: w.start * k, dur: w.dur * k })), duration: info.duration * k });
  }
  return out;
}

export function buildTimeline(ep, { outDir, allowEstimate, skillRoot }) {
  const cacheDir = path.join(outDir, 'tts');
  const lead = 0.6;
  const cb = ep.tts?.engine === 'chatterbox' ? chatterboxAll(ep, skillRoot, cacheDir) : null;
  let t = lead;
  const segs = [];
  let estimated = false;
  for (const [i, s] of ep.segments.entries()) {
    if (s.say) {
      const r = cb ? cb.get(s) : speak(s.say, { voice: ep.voice, rate: ep.rate, cacheDir, allowEstimate });
      if (!r.file) estimated = true;
      const words = alignTokens(s.say, r.words).map(w => ({ ...w, start: w.start + t }));
      const end = t + r.duration;
      segs.push({ ...s, index: i, start: t, speechEnd: end, end: end + (s.pause ?? 0.6), audio: r.file, words });
      t = end + (s.pause ?? 0.6);
    } else if (s.sound) {
      const dur = s.dur ?? 2;
      segs.push({ ...s, index: i, start: t, speechEnd: t, end: t + dur + 0.3, words: [] });
      t += dur + 0.3;
    }
  }
  // Scene spans: consecutive segments with the same scene share one continuous shot.
  const scenes = [];
  for (const s of segs) {
    const last = scenes[scenes.length - 1];
    if (last && last.scene === s.scene) { last.end = s.end; last.segs.push(s); }
    else scenes.push({ scene: s.scene, start: s.start, end: s.end, segs: [s] });
  }
  scenes.forEach((sc, k) => { sc.start = k === 0 ? 0 : scenes[k - 1].end; });
  return { segs, scenes, duration: t + 1.2, estimated };
}

// Placeholder animal calls, synthesized so the template works offline. Replace with a
// real CC0 recording per animal (animal.soundFile) before publishing.
function writeWav(file, samples, rate = 44100) {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + samples.length * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((v, i) => buf.writeInt16LE(Math.max(-1, Math.min(1, v)) * 32767 | 0, 44 + i * 2));
  fs.writeFileSync(file, buf);
}

export function synthAnimalSound(kind, file, dur = 2.2) {
  const rate = 44100, n = Math.floor(dur * rate), out = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate, u = t / dur;
    let f, amp;
    if (kind === 'trumpet') {
      // Brassy rising call with vibrato, like a cartoon elephant trumpet.
      f = 260 + 520 * Math.min(1, u * 1.6) - 120 * Math.max(0, u - 0.75) * 4 + 18 * Math.sin(2 * Math.PI * 7 * t);
      amp = Math.min(1, t / 0.08) * Math.min(1, (dur - t) / 0.35);
    } else {
      f = 220 + 60 * Math.sin(2 * Math.PI * 3 * t);
      amp = Math.min(1, t / 0.05) * Math.min(1, (dur - t) / 0.3);
    }
    phase += 2 * Math.PI * f / rate;
    let v = 0;
    for (let k = 1; k <= 7; k++) v += Math.sin(k * phase) / Math.pow(k, 0.9);
    out[i] = 0.32 * amp * Math.tanh(1.6 * v);
  }
  writeWav(file, out);
  return file;
}

export function mixSoundtrack({ ep, timeline, outDir, skillRoot, audioLib, target }) {
  const inputs = [];
  const filters = [];
  const labels = [];
  let count = 0;
  const add = (file, at, vol = 1) => {
    const idx = count++;
    inputs.push('-i', file);
    const ms = Math.max(0, Math.round(at * 1000));
    filters.push(`[${idx}:a]aresample=44100,aformat=channel_layouts=stereo,volume=${vol},adelay=${ms}|${ms}[a${idx}]`);
    labels.push(`[a${idx}]`);
  };
  // A real recording (animal.soundFile) is trimmed of leading silence, capped at 3 s and levelled.
  let animalSound;
  if (ep.animal.soundFile) {
    animalSound = path.join(outDir, 'animal-real.wav');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path.resolve(skillRoot, ep.animal.soundFile), '-af',
      'silenceremove=start_periods=1:start_threshold=-40dB,atrim=0:3,afade=t=in:d=0.08,afade=t=out:st=2.6:d=0.4,loudnorm=I=-18:TP=-2,aresample=44100', '-ac', '2', animalSound]);
  } else animalSound = synthAnimalSound(ep.animal.sound, path.join(outDir, `animal-${ep.animal.sound}.wav`));
  // animal.soundVolume (default 1) softens a recording that is too strong for toddlers.
  const soundVol = ep.animal.soundVolume ?? 1;
  const boing = path.join(audioLib, 'ez-boings', 'bing_01_0.mp3');
  const pop = path.join(audioLib, 'ez-boings', 'bing_02.mp3');
  for (const s of timeline.segs) {
    if (s.audio) add(s.audio, s.start, 1.0);
    if (s.sound === 'animal') add(animalSound, s.start, 0.9 * soundVol);
  }
  // Gentle cues: a boing on the reveal and soft pops on each counted leg.
  const reveal = timeline.segs.find(s => s.scene === 'reveal');
  if (reveal && fs.existsSync(boing)) add(boing, reveal.start - 0.25, 0.35);
  for (const s of timeline.segs) if (s.count && fs.existsSync(pop)) add(pop, s.start, 0.3);
  // Same placeholder call on the reveal, so the sound is tied to the animal.
  if (reveal) add(animalSound, reveal.speechEnd + 0.05, 0.45 * soundVol);

  const voiceMix = labels.length
    ? `${labels.join('')}amix=inputs=${labels.length}:normalize=0:dropout_transition=0,apad=whole_dur=${timeline.duration}[voice]`
    : `anullsrc=r=44100:cl=stereo,atrim=0:${timeline.duration}[voice]`;
  filters.push(voiceMix);
  let finalLabel = '[voice]';
  const musicFile = ep.music?.file ? path.join(audioLib, 'music', ep.music.file) : null;
  if (musicFile && fs.existsSync(musicFile)) {
    const idx = count++;
    inputs.push('-stream_loop', '-1', '-i', musicFile);
    const vol = ep.music.volume ?? 0.1;
    const fadeOut = Math.max(0, timeline.duration - 2.5);
    // The song gets its own tune: the main music dips out while it plays.
    const song = timeline.scenes.find(sc => sc.scene === 'song');
    const songFile = ep.songMusic?.file ? path.join(audioLib, 'music', ep.songMusic.file) : null;
    const songOn = song && songFile && fs.existsSync(songFile);
    const a = songOn ? song.start - 0.4 : 0, b = songOn ? song.end : 0;
    const dip = songOn ? `,volume='1-0.95*clip((t-${a.toFixed(2)})/1.2,0,1)*clip((${b.toFixed(2)}-t)/1.2,0,1)':eval=frame` : '';
    filters.push(`[${idx}:a]aresample=44100,aformat=channel_layouts=stereo,volume=${vol}${dip},atrim=0:${timeline.duration},afade=t=in:d=1.5,afade=t=out:st=${fadeOut}:d=2.5[music]`);
    // Duck the music under the narration so every word is clear.
    if (songOn) {
      const sidx = count++, len = b - a, ms = Math.round(a * 1000);
      inputs.push('-stream_loop', '-1', '-i', songFile);
      filters.push(`[${sidx}:a]aresample=44100,aformat=channel_layouts=stereo,volume=${ep.songMusic.volume ?? 0.16},atrim=0:${len.toFixed(2)},afade=t=in:d=1,afade=t=out:st=${(len - 1.5).toFixed(2)}:d=1.5,adelay=${ms}|${ms},apad=whole_dur=${timeline.duration}[songm]`);
      filters.push(`[voice]asplit=3[v1][v2][v3]`, `[music][v2]sidechaincompress=threshold=0.03:ratio=6:attack=20:release=400[ducked]`,
        `[songm][v3]sidechaincompress=threshold=0.05:ratio=2.5:attack=20:release=300[songd]`, `[v1][ducked][songd]amix=inputs=3:normalize=0[mix]`);
    } else {
      filters.push(`[voice]asplit=2[v1][v2]`, `[music][v2]sidechaincompress=threshold=0.03:ratio=6:attack=20:release=400[ducked]`, `[v1][ducked]amix=inputs=2:normalize=0[mix]`);
    }
    finalLabel = '[mix]';
  }
  filters.push(`${finalLabel}atrim=0:${timeline.duration},alimiter=limit=0.9,loudnorm=I=-16:TP=-1.5:LRA=11[out]`);
  execFileSync('ffmpeg', ['-y', '-v', 'error', ...inputs, '-filter_complex', filters.join(';'), '-map', '[out]', '-c:a', 'aac', '-b:a', '192k', target], { stdio: ['ignore', 'ignore', 'inherit'] });
  return target;
}
