#!/usr/bin/env node
// Storybook renderer: hand-made art (cutouts from prep-art.py + painted backgrounds),
// animated with pose swaps, blinks, beak-sync, breathing, hops, camera drift and dissolves.
//   node scripts/render-storybook.mjs episodes/elephant.json [--seconds N] [--720p] [--stills] [--at t1,t2] [--preview-silent]
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import * as D from './lib/draw.mjs';
import { buildTimeline, mixSoundtrack } from './lib/audio.mjs';

const { W, H, clamp, ease, lerp, outBack } = D;
const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UPSTREAM = path.resolve(SKILL, '../directing-stickman-videos/assets');
const AUDIO_LIB = path.join(UPSTREAM, 'b-audio-library/audio');

const args = process.argv.slice(2);
const flag = n => args.includes(n);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const epPath = args.find(a => a.endsWith('.json'));
if (!epPath) { console.error('Usage: render-storybook.mjs <episode.json> [--seconds N] [--720p] [--stills] [--at t1,t2] [--preview-silent]'); process.exit(1); }
const ep = JSON.parse(fs.readFileSync(epPath, 'utf8'));
const artDir = path.join(SKILL, ep.art || `art/${ep.id}`);
const outDir = path.join(SKILL, 'out', ep.id);
fs.mkdirSync(outDir, { recursive: true });

GlobalFonts.registerFromPath(path.join(UPSTREAM, 'fonts', 'Nunito.ttf'), 'Nunito');
const extraFonts = path.join(SKILL, 'assets', 'fonts');
if (fs.existsSync(extraFonts)) for (const f of fs.readdirSync(extraFonts)) if (f.endsWith('.ttf')) GlobalFonts.registerFromPath(path.join(extraFonts, f), 'Nunito');

const timeline = buildTimeline(ep, { outDir, allowEstimate: flag('--preview-silent'), skillRoot: SKILL });
if (timeline.estimated) console.warn('! Voice not available: timings are estimated and the preview has no narration.');
if (flag('--times')) { for (const s of timeline.segs) console.log(s.start.toFixed(1), s.scene, (s.say || '[sound]').slice(0, 50)); process.exit(0); }
const fps = 30;
const scale = flag('--720p') ? 1 : 1.5;
const duration = Math.min(timeline.duration, Number(opt('--seconds', Infinity)));

// ---------- Art ----------
const IMG = {};
// Art comes from the episode's folder; `shared_art` (e.g. "art/elephant") lends Ollie, the backgrounds
// and the butterflies, so a new animal only needs its own character pictures.
async function loadFolder(dir, shared) {
  const has = d => fs.existsSync(path.join(dir, d));
  const lend = f => !shared || /^owl-/.test(f) || /^butterfl/.test(f);
  if (has('cut')) for (const f of fs.readdirSync(path.join(dir, 'cut'))) if (f.endsWith('.png') && lend(f)) IMG[f.slice(0, -4)] = await loadImage(path.join(dir, 'cut', f));
  // Prefer the sharpened backgrounds from upscale-backgrounds.py when present.
  if (has('backgrounds')) for (const f of fs.readdirSync(path.join(dir, 'backgrounds'))) {
    if (!f.endsWith('.png')) continue;
    const hd = path.join(dir, 'backgrounds-hd', f.replace(/\.png$/, '.jpg'));
    const clean = hd.replace(/\.jpg$/, '-clean.jpg'); // butterflies lifted out by free-butterflies.py
    IMG[f.slice(0, -4)] = await loadImage(fs.existsSync(clean) ? clean : fs.existsSync(hd) ? hd : path.join(dir, 'backgrounds', f));
  }
  const bf = path.join(dir, 'cut-props', 'butterflies.json');
  if (fs.existsSync(bf)) BUTTERFLIES = { ...BUTTERFLIES, ...JSON.parse(fs.readFileSync(bf, 'utf8')) };
  const ears = path.join(dir, 'cut', 'elephant-ears-rig.json');
  if (!shared && fs.existsSync(ears)) EAR_RIG = JSON.parse(fs.readFileSync(ears, 'utf8'));
  if (has('cut-props')) for (const f of fs.readdirSync(path.join(dir, 'cut-props'))) if (f.endsWith('.png') && lend(f)) IMG[f.slice(0, -4)] = await loadImage(path.join(dir, 'cut-props', f));
  const rig = path.join(dir, 'cut', 'owl-rig.json');
  if (fs.existsSync(rig)) OWL_RIG = JSON.parse(fs.readFileSync(rig, 'utf8'));
}
let BRAND = null, TAIL_RIGS = {};
async function loadArt() {
  // Channel branding (assets/brand/ollie-hoo-logo.png): corner badge and end card.
  const logo = path.join(SKILL, 'assets', 'brand', 'ollie-hoo-logo.png');
  if (fs.existsSync(logo)) BRAND = { img: await loadImage(logo), name: ep.channel || 'Ollie Hoo' };
  for (const f of fs.existsSync(path.join(artDir, 'cut')) ? fs.readdirSync(path.join(artDir, 'cut')) : [])
    if (f.endsWith('-tail-rig.json')) TAIL_RIGS[f.replace('-tail-rig.json', '')] = JSON.parse(fs.readFileSync(path.join(artDir, 'cut', f), 'utf8'));
  if (ep.shared_art) await loadFolder(path.join(SKILL, ep.shared_art), true);
  await loadFolder(artDir, false);
  if (OWL_RIG && !IMG['owl-wing-left']) OWL_RIG = null;
  // Dark silhouette of the animal for the mystery scene.
  const s = IMG[`${ep.animal.kind}-stand`];
  if (s) {
    const c = createCanvas(s.width, s.height), x = c.getContext('2d');
    x.drawImage(s, 0, 0); x.globalCompositeOperation = 'source-in'; x.fillStyle = '#2E3A4A'; x.fillRect(0, 0, s.width, s.height);
    IMG[`${ep.animal.kind}-silhouette`] = c;
  }
}
let BUTTERFLIES = {}, EAR_RIG = null;
let OWL_RIG = null; // wing pivots from scripts/rig-wings.py; null = owl drawn as one picture

// ---------- Timing helpers ----------
const sceneIndexAt = t => { const i = timeline.scenes.findIndex(s => t < s.end); return i < 0 ? timeline.scenes.length - 1 : i; };
const segAt = (sc, t) => sc.segs.filter(s => s.start <= t + 0.001).pop() || sc.segs[0];
const segWhere = (sc, re) => sc.segs.find(s => re.test(s.say || ''));
function wordAt(t) {
  for (const s of timeline.segs) {
    if (t < s.start - 0.05 || t > s.speechEnd + 0.05) continue;
    for (const w of s.words) if (t >= w.start && t <= w.start + w.dur) return w;
  }
  return null;
}
// Beak open on a syllable rhythm while a word is being spoken.
const beakOpen = t => { const w = wordAt(t); return !!w && ((t - w.start) % 0.2) < 0.12; };
// Seconds since the narrator last said a word matching `re` (or -1), e.g. the elephant stomps on each "stomp".
const WORD_TIMES = new Map();
function sinceWord(re, t, win = 0.45) {
  if (!WORD_TIMES.has(re.source)) WORD_TIMES.set(re.source, timeline.segs.flatMap(s => (s.words || []).filter(w => re.test(w.word)).map(w => w.start)));
  let best = -1;
  for (const st of WORD_TIMES.get(re.source)) if (t >= st - 0.05 && t - st < win) best = t - st;
  return best;
}
const sinceStomp = (t, win) => sinceWord(/stomp/i, t, win);
// Which pictures each animal uses in the scenes all episodes share.
const ANIMAL_POSES = {
  elephant: { stand: 'elephant-stand', blink: 'elephant-blink', hero: 'elephant-trunk-up', outro: 'elephant-trunk-up',
    recap: ['elephant-stand', 'elephant-trunk-up', 'elephant-ears', 'elephant-stomp'] },
  lion: { stand: 'lion-stand', blink: 'lion-blink', hero: 'lion-roar', outro: 'lion-front',
    recap: ['lion-roar', 'lion-front', 'lion-walk', 'lion-cub'] },
  giraffe: { stand: 'giraffe-stand', blink: 'giraffe-blink', hero: 'giraffe-front', outro: 'giraffe-stand',
    recap: ['giraffe-reach', 'giraffe-tongue', 'giraffe-front', 'giraffe-calf'], heroH: 470, outroH: 460, silhouetteH: 470 },
};
const A = ANIMAL_POSES[ep.animal.kind] || ANIMAL_POSES.elephant;
// "owl_side": "right" swaps sides in the scenes Ollie shares with the animal (mystery, reveal, outro),
// so the animal stands on the left facing Ollie. mx() mirrors an x position when that is set.
const OWL_RIGHT = ep.owl_side === 'right';
const mx = x => OWL_RIGHT ? 1280 - x : x;
// Natural blinks: ~every 3-5 s, 0.14 s long, offset per character.
const blinking = (t, seed) => { const p = 3.2 + (seed % 3) * 0.7; return ((t + seed * 1.37) % p) < 0.14; };

// ---------- Drawing helpers ----------
// Draw a cutout with its feet at (x, y), `h` design-px tall.
function sprite(ctx, name, x, y, h, o = {}) {
  const img = IMG[name]; if (!img) return null;
  const k = h / img.height, w = img.width * k;
  const breathe = o.breathe === false ? 0 : Math.sin((o.t ?? 0) * 2 * Math.PI / 2.8 + (o.seed || 0)) * 0.012;
  ctx.save();
  ctx.globalAlpha *= o.alpha ?? 1;
  ctx.translate(x, y);
  if (o.rot) ctx.rotate(o.rot);
  ctx.scale((o.flip ? -1 : 1) * (o.sx ?? 1) * (1 - breathe * 0.5), (o.sy ?? 1) * (1 + breathe));
  ctx.drawImage(img, -w / 2, -h, w, h);
  ctx.restore();
  return { x, y, w, h };
}
// Soft ground shadow so characters sit in the painting.
function shadow(ctx, x, y, w, lift = 0) {
  ctx.save(); ctx.globalAlpha *= 0.22 * (1 - clamp(lift / 120) * 0.6);
  ctx.fillStyle = '#3B4A2A'; ctx.beginPath(); ctx.ellipse(x, y - 4, w * 0.42 * (1 - clamp(lift / 200) * 0.3), 14, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
}
// Character with shadow, hop and blink handling.
function character(ctx, t, { pose, x, y, h, seed = 0, hop = 0, alpha = 1, sx = 1, sy = 1, rot = 0, blinkPose, flip = false }) {
  const lift = Math.max(0, hop);
  const p = blinkPose && blinking(t, seed) ? blinkPose : pose;
  const img = IMG[p];
  if (img) shadow(ctx, x, y, img.width * h / img.height, lift);
  return sprite(ctx, p, x, y - lift, h, { t, seed, alpha, sx, sy, rot, flip });
}
// How far Ollie's wings are lifted (degrees): a gentle idle sway, little gestures while he
// talks, and a quick burst of flaps at the start of an excited line ("...!").
function wingAngle(t) {
  let a = 5 + 4 * Math.sin(t * 1.6);
  if (wordAt(t)) a += 16 * Math.abs(Math.sin(t * Math.PI * 1.4));
  const s = timeline.segs.find(s => t >= s.start && t < s.start + 1.2);
  if (s && /!/.test(s.say || '') && !s.sound) a = Math.max(a, 45 * Math.abs(Math.sin((t - s.start) * Math.PI * 3)) * (1 - (t - s.start) / 1.2));
  return a;
}
// Gentle gestures, started by the word Ollie is saying. `side`: which wing (as seen on screen).
// He waves and points with the wing on the animal's side (the right wing, or the left one when owl_side is right).
const NEAR = OWL_RIGHT ? 'left' : 'right';
const GESTURES = [
  { re: /^(hello|friends|bye)$/, kind: 'wave', side: NEAR, dur: 1.6 },
  { re: new RegExp(`^${ep.animal.name.toLowerCase()}$`), scene: 'reveal', kind: 'point', side: NEAR, dur: 1.5 },
  { re: /^(yay|great)$/, kind: 'cheer', side: 'both', dur: 1.2 },
  { re: /^thank$/, kind: 'open', side: 'both', dur: 1.6 },
  { re: /^who$/, scene: 'outro', kind: 'shrug', side: 'both', dur: 1.4 },
];
let GESTURE_EVENTS = null;
function gestureAt(t) {
  GESTURE_EVENTS ??= timeline.segs.flatMap(sg => (sg.words || []).flatMap(w => {
    const word = w.word.toLowerCase().replace(/[^a-z]/g, '');
    const g = GESTURES.find(g => g.re.test(word) && (!g.scene || g.scene === sg.scene));
    return g ? [{ ...g, start: w.start }] : [];
  })).filter((e, i, all) => !all.slice(0, i).some(p => p.kind === e.kind && e.start - p.start < p.dur)); // one gesture at a time
  return GESTURE_EVENTS.find(e => t >= e.start && t < e.start + e.dur) || null;
}
// Wing angle for one side: the idle/talking movement, blended into the gesture when there is one.
function gestureWing(t, side, base) {
  const g = gestureAt(t);
  if (!g || (g.side !== 'both' && g.side !== side)) return base;
  const dt = t - g.start, env = ease(clamp(dt / 0.25)) * ease(clamp((g.dur - dt) / 0.3));
  const target = g.kind === 'wave' ? 97 + 18 * Math.sin(dt * Math.PI * 2 * 2.2)
    : g.kind === 'point' ? 86 + 3 * Math.sin(dt * 5)
    : g.kind === 'cheer' ? 55 + 12 * Math.abs(Math.sin(dt * Math.PI * 3))
    : g.kind === 'open' ? 42 + 4 * Math.sin(dt * 4)
    : 30 + 6 * Math.sin(Math.min(dt, 0.6) * Math.PI / 0.6); // shrug
  return lerp(base, target, env);
}
// Ollie built from body + two wings (scripts/rig-wings.py), so the wings can move.
function owlRigged(ctx, t, face, x, y, h, { lift = 0, alpha = 1, wing = 0, gestures = true }) {
  const body = IMG[`owl-body-${face.replace('owl-', '')}`] || IMG['owl-body-front'];
  const k = h / body.height, w = body.width * k;
  shadow(ctx, x, y, w, lift);
  const breathe = Math.sin(t * 2 * Math.PI / 2.8 + 1) * 0.012;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(x, y - lift);
  ctx.scale(1 - breathe * 0.5, 1 + breathe);
  ctx.translate(-w / 2, -h);
  ctx.drawImage(body, 0, 0, w, h);
  for (const [side, sign, dt] of [['Left', 1, 0], ['Right', -1, 0.04]]) {
    const [px, py] = OWL_RIG[`pivot${side}`];
    const base = typeof wing === 'function' ? wing(t - dt) : wing;
    const a = (gestures ? gestureWing(t, side.toLowerCase(), base) : base) * Math.PI / 180;
    ctx.save(); ctx.translate(px * w, py * h); ctx.rotate(sign * a); ctx.translate(-px * w, -py * h);
    ctx.drawImage(IMG[`owl-wing-${side.toLowerCase()}`], 0, 0, w, h);
    ctx.restore();
  }
  ctx.drawImage(IMG['owl-scarf-over'], 0, 0, w, h);
  ctx.restore();
  return { x, y, w, h };
}
function owl(ctx, t, x, y, h, { pose = 'owl-front', hop = 0, alpha = 1, wing = wingAngle } = {}) {
  let p = pose;
  if (pose === 'owl-front') p = beakOpen(t) ? 'owl-talk' : blinking(t, 1) ? 'owl-blink' : 'owl-front';
  hop += Math.abs(Math.sin(t * 2.2)) * 3;
  if (OWL_RIG && pose === 'owl-front') return owlRigged(ctx, t, p, x, y, h, { lift: Math.max(0, hop), alpha, wing });
  return character(ctx, t, { pose: p, x, y, h, seed: 1, hop, alpha, flip: OWL_RIGHT && /listen|wave|point/.test(p) });
}
// Elephant-ears pose with ears that flap: each ear stretches out from where it meets the head
// (scripts/rig-ears.py). `spread` 1 = as drawn, 1.25 = ears wide open.
function earsPose(ctx, t, { x, y, h, spread = 1, hop = 0, alpha = 1 }) {
  if (!EAR_RIG) return character(ctx, t, { pose: 'elephant-ears', x, y, h, seed: 2, hop, alpha, sx: spread * 0.25 + 0.75 });
  const base = IMG['elephant-ears'], k = h / base.height, w = base.width * k, lift = Math.max(0, hop);
  shadow(ctx, x, y, w, lift);
  const breathe = Math.sin(t * 2 * Math.PI / 2.8 + 2) * 0.012;
  ctx.save(); ctx.globalAlpha *= alpha;
  ctx.translate(x, y - lift); ctx.scale(1 - breathe * 0.5, 1 + breathe); ctx.translate(-w / 2, -h);
  ctx.drawImage(base, 0, 0, w, h);
  for (const side of ['Left', 'Right']) {
    const [hx, hy] = EAR_RIG[`hinge${side}`];
    ctx.save(); ctx.translate(hx * w, hy * h); ctx.scale(spread, 1 + (spread - 1) * 0.12); ctx.translate(-hx * w, -hy * h);
    ctx.drawImage(IMG[`elephant-ear-${side.toLowerCase()}`], 0, 0, w, h); ctx.restore();
  }
  ctx.drawImage(IMG['elephant-ears-front'], 0, 0, w, h);
  ctx.restore();
  return { x, y, w, h };
}
const flapSpread = (t, rate = 1.6, amp = 0.22) => 1 + amp * Math.abs(Math.sin(t * Math.PI * rate));
// Pose sequence with soft crossfades: keys = [[time, pose], ...] (absolute times).
function posed(ctx, t, keys, opts, fade = 0.22) {
  let i = 0; while (i + 1 < keys.length && t >= keys[i + 1][0]) i++;
  const [t0, cur] = keys[i];
  const prev = i > 0 ? keys[i - 1][1] : null;
  const u = prev ? clamp((t - t0) / fade) : 1;
  if (prev && u < 1) character(ctx, t, { ...opts, pose: prev, blinkPose: null, alpha: (opts.alpha ?? 1) * (1 - u) });
  return character(ctx, t, { ...opts, pose: cur, blinkPose: cur === A.stand ? A.blink : null, alpha: (opts.alpha ?? 1) * u });
}
// Painted background, cover-fit, with slow drift. `depth` < 1 moves less than the characters.
function background(ctx, name, t, lt, cam) {
  const img = IMG[name] || IMG['bg-savanna'];
  const k = Math.max(W / img.width, H / img.height) * 1.06;
  const w = img.width * k, h = img.height * k;
  ctx.save();
  ctx.translate(W / 2, H / 2);
  const z = 1 + (cam.z - 1) * 0.55; ctx.scale(z, z);
  ctx.translate(-(cam.x - W / 2) * 0.45 - Math.sin(lt * 0.15) * 8, -(cam.y - H / 2) * 0.45);
  ctx.drawImage(img, -w / 2, -h / 2, w, h);
  // Butterflies lifted out of the painting flutter around where they were painted.
  const list = BUTTERFLIES[name] || [];
  const flock = list.length ? [...list, { ...list[0], x: 0.56, y: 0.42, extra: true }] : [];
  flock.forEach((b, i) => {
    const bimg = IMG[b.name]; if (!bimg) return;
    const ph = i * 2.1;
    const bx = -w / 2 + (b.x + 0.06 * Math.sin(t * 0.45 + ph) + 0.025 * Math.sin(t * 1.3 + ph)) * w;
    const by = -h / 2 + (b.y + 0.035 * Math.sin(t * 0.8 + ph * 1.7) + 0.008 * Math.sin(t * 7 + ph)) * h;
    const bw = b.w * w * (b.extra ? 0.8 : 1), bh = bw * bimg.height / bimg.width;
    const dir = Math.cos(t * 0.45 + ph) >= 0 ? 1 : -1; // face the way it is drifting
    ctx.save(); ctx.translate(bx, by); ctx.rotate(0.15 * Math.sin(t * 1.1 + ph));
    ctx.scale(dir * (0.3 + 0.7 * Math.abs(Math.cos(t * 9 + ph))), 1);
    ctx.drawImage(bimg, -bw / 2, -bh / 2, bw, bh); ctx.restore();
  });
  ctx.restore();
}
function sparkles(ctx, x, y, t, n = 8, r = 90) {
  ctx.save();
  for (let i = 0; i < n; i++) {
    const u = (t * 0.6 + i / n) % 1, a = i / n * Math.PI * 2 + t * 0.4;
    ctx.globalAlpha = Math.sin(u * Math.PI) * 0.9;
    ctx.fillStyle = '#FFF4B0'; ctx.beginPath(); ctx.arc(x + Math.cos(a) * r * (0.6 + u), y + Math.sin(a) * r * 0.6 * (0.6 + u), 5 + 3 * Math.sin(u * Math.PI), 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}
function dust(ctx, x, y, since) {
  if (since < 0 || since > 0.6) return;
  ctx.save(); ctx.globalAlpha = 0.5 * (1 - since / 0.6); ctx.fillStyle = '#E9D8B0';
  for (const d of [-1, 1]) for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(x + d * (20 + since * 120 + i * 14), y - 6 - i * 6, 10 + since * 14, 0, Math.PI * 2); ctx.fill(); }
  ctx.restore();
}

// ---------- Scenes ----------
// Counting scenes: while counting, the camera moves in close on the legs so all four are easy to see.
function countCam(t, lt, sc, cam) {
  const first = sc.segs.find(s => s.count === 1), last = sc.segs.find(s => s.count === 4);
  if (!first || !last) return {};
  const inK = ease(clamp((t - first.start + 0.6) / 0.9)), outK = ease(clamp((t - last.speechEnd - 0.5) / 0.9));
  const k = inK * (1 - outK);
  return { z: lerp(cam.z, 1.55, k), x: lerp(cam.x, 640, k), y: lerp(cam.y, 470, k) };
}
// A numbered bubble pops up for each leg or paw as it is counted.
function countBubbles(ctx, t, sc, seg, X) {
  const n = seg.count || 0;
  for (let i = 0; i < n && i < 4; i++) {
    const s0 = sc.segs.find(s => s.count === i + 1);
    const since = t - s0.start, current = seg === s0;
    const k = outBack(clamp(since / 0.4));
    const bx = X + (i - 1.5) * 130, by = 590;
    const pulse = current ? 1 + 0.08 * Math.sin(since * 9) : 1;
    ctx.save(); ctx.translate(bx, by); ctx.scale(k * pulse, k * pulse);
    ctx.beginPath(); ctx.arc(0, 0, 36, 0, Math.PI * 2); ctx.fillStyle = current ? '#FF6B1A' : '#FF8A3D'; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = '#FFFFFF'; ctx.stroke();
    ctx.font = '900 46px Nunito'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#FFF'; ctx.fillText(String(i + 1), 0, 2);
    ctx.restore();
  }
}
// A pose whose tail swings on its own (scripts/rig-tail.py): tail drawn behind, turned at the join.
function tailPose(ctx, t, name, { x, y, h, angle = 0, seed = 2 }) {
  const rig = TAIL_RIGS[name], body = IMG[`${name}-body`];
  if (!rig || !body) return character(ctx, t, { pose: name, x, y, h, seed, rot: angle * Math.PI / 180 * 0.15 });
  const k = h / body.height, w = body.width * k;
  shadow(ctx, x, y, w);
  const breathe = Math.sin(t * 2 * Math.PI / 2.8 + seed) * 0.012;
  ctx.save(); ctx.translate(x, y); ctx.scale(1 - breathe * 0.5, 1 + breathe); ctx.translate(-w / 2, -h);
  const [px, py] = rig.pivot;
  ctx.save(); ctx.translate(px * w, py * h); ctx.rotate(angle * Math.PI / 180); ctx.translate(-px * w, -py * h);
  ctx.drawImage(IMG[`${name}-tailpart`], 0, 0, w, h); ctx.restore();
  ctx.drawImage(body, 0, 0, w, h);
  ctx.restore();
  return { x, y, w, h };
}
// Floating "Z"s for a sleeping animal.
function sleepyZ(ctx, x, y, t) {
  for (let i = 0; i < 3; i++) {
    const u = (t * 0.35 + i / 3) % 1;
    ctx.save(); ctx.globalAlpha = Math.sin(u * Math.PI) * 0.9;
    ctx.font = `900 ${28 + u * 26}px Nunito`; ctx.textAlign = 'center'; ctx.lineWidth = 5; ctx.strokeStyle = '#FFFFFF'; ctx.fillStyle = '#7A86E0';
    const zx = x + u * 70 + Math.sin(u * 6 + i) * 12, zy = y - u * 150;
    ctx.strokeText('Z', zx, zy); ctx.fillText('Z', zx, zy); ctx.restore();
  }
}
// A cub rolling: spins around its middle while it moves.
function tumble(ctx, t, name, x, y, h, angle, hop = 0) {
  const img = IMG[name]; if (!img) return;
  shadow(ctx, x, y, img.width * h / img.height, hop);
  ctx.save(); ctx.translate(x, y - h / 2 - hop); ctx.rotate(angle);
  sprite(ctx, name, 0, h / 2, h, { t, seed: 4 });
  ctx.restore();
}
// The tall acacia for the giraffe scenes, standing at the right edge (drawn mirrored so its cut-off side is off screen).
function giraffeTree(ctx, t) {
  const img = IMG['prop-tree']; if (!img) return;
  const h = 700, w = img.width * h / img.height;
  ctx.save(); ctx.translate(1290, 650); ctx.rotate(Math.sin(t * 0.8) * 0.006); ctx.scale(-1, 1);
  ctx.drawImage(img, -w * 0.25, -h, w, h); ctx.restore();
}
// Bouncing arrows pointing up, for "stretch up tall".
function upArrows(ctx, x, y, t) {
  for (let i = 0; i < 3; i++) {
    const u = (t * 0.9 + i / 3) % 1;
    ctx.save(); ctx.globalAlpha = Math.sin(u * Math.PI); ctx.translate(x, y - u * 260);
    ctx.fillStyle = '#58B947'; ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(0, -34); ctx.lineTo(30, 4); ctx.lineTo(12, 4); ctx.lineTo(12, 30); ctx.lineTo(-12, 30); ctx.lineTo(-12, 4); ctx.lineTo(-30, 4); ctx.closePath();
    ctx.stroke(); ctx.fill(); ctx.restore();
  }
}
// Each scene: bg, camera [zoomStart, zoomEnd, cx, cy], draw(ctx, t, lt, sc, seg).
const ELE = { h: 400, y: 620 };
const SCENES = {
  intro: {
    bg: 'bg-savanna', cam: [1.0, 1.04, 640, 380],
    draw(ctx, t, lt) {
      const hop = lt < 1.2 ? Math.abs(Math.sin(lt * Math.PI / 0.6)) * 40 * (1 - lt / 1.2) : 0;
      if (lt < 3.2) character(ctx, t, { pose: 'owl-wave', x: 640, y: 595, h: 400, seed: 1, hop });
      else owl(ctx, t, 640, 595, 400);
      D.bigWord(ctx, "Ollie's Animal Friends", 640, 95, 62, lt / 1.6, t, { fill: 'rainbow' });
    },
  },
  mystery: {
    bg: 'bg-mystery', cam: [1.02, 1.08, 700, 380],
    draw(ctx, t, lt, sc, seg) {
      owl(ctx, t, mx(290), 595, 340, { pose: 'owl-listen' });
      const peek = ease(clamp((lt - 0.8) / 2));
      ctx.save(); ctx.globalAlpha = 0.9;
      const sh = A.silhouetteH || 350;
      sprite(ctx, `${ep.animal.kind}-silhouette`, mx(900) + Math.sin(t * 1.3) * 6, 610 + (1 - peek) * 120, sh, { t });
      ctx.restore();
      D.drawQuestion(ctx, mx(900) + (OWL_RIGHT ? 190 : 0), 250, 0.75, t);
      if (seg.sound) D.drawSoundRings(ctx, mx(900), 400, t);
    },
  },
  reveal: {
    bg: 'bg-savanna', cam: [1.0, 1.05, 660, 380],
    draw(ctx, t, lt, sc) {
      const k = outBack(clamp(lt / 0.8));
      const keys = [[sc.start, A.hero], [sc.start + 2.6, A.stand]];
      const ah = A.heroH || 380;
      posed(ctx, t, keys, { x: mx(700), y: 585, h: ah * k, seed: 2 });
      if (lt < 3) sparkles(ctx, mx(720), 585 - ah * 0.54, t, 10, 170);
      owl(ctx, t, mx(230), 595, 230);
      D.bigWord(ctx, ep.animal.name.toUpperCase(), mx(660), 95, 104, (lt - 0.3) / 1.2, t, { fill: 'rainbow' });
    },
  },
  big: {
    bg: 'bg-savanna', cam: [1.0, 1.03, 640, 370],
    draw(ctx, t, lt) {
      posed(ctx, t, [[0, 'elephant-stand']], { x: 560, y: 590, h: 440, seed: 2 });
      // Size comparison: the car prop if supplied, else little Ollie.
      const k = outBack(clamp((lt - 2) / 0.6));
      if (IMG['prop-car']) character(ctx, t, { pose: 'prop-car', x: 1050, y: 592, h: 175 * k, seed: 5 });
      else owl(ctx, t, 1010, 590, 150 * k);
      const u = ease((lt - 0.6) / 1.4);
      ctx.strokeStyle = '#FF8A3D'; ctx.lineWidth = 7; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(850, 585); ctx.lineTo(850, lerp(585, 150, u)); ctx.stroke();
      if (u > 0.95) { ctx.beginPath(); ctx.moveTo(830, 176); ctx.lineTo(850, 148); ctx.lineTo(870, 176); ctx.stroke(); }
      D.label(ctx, 'BIG!', 640, 90, 60, clamp((lt - 0.4) / 0.5));
    },
  },
  trunk: {
    bg: 'bg-waterhole', cam: [1.05, 1.18, 700, 380],
    draw(ctx, t, lt, sc) {
      const trunkSeg = segWhere(sc, /called a trunk/i), spraySeg = segWhere(sc, /spray/i);
      const sprayAt = spraySeg ? spraySeg.words.find(w => /spray/i.test(w.word))?.start ?? spraySeg.start : Infinity;
      const keys = [[0, 'elephant-stand'], [trunkSeg ? trunkSeg.start + 1.2 : sc.start + 2, 'elephant-trunk-up'], [sprayAt, 'elephant-spray']];
      const r = posed(ctx, t, keys, { x: 620, y: 555, h: 380, seed: 2 });
      if (t >= sprayAt && r) D.drawDrops(ctx, r.x + r.w * 0.36, r.y - r.h * 0.92, t, 1.2);
      D.label(ctx, 'trunk', 1000, 160, 52, clamp((lt - 0.4) / 0.5), '#E85D9E');
    },
  },
  ears: {
    bg: 'bg-meadow', cam: [1.04, 1.12, 640, 380],
    draw(ctx, t, lt, sc) {
      const flapSeg = segWhere(sc, /flap/i);
      const flapping = flapSeg && t > flapSeg.start ? 1 : 0;
      // Gentle ear sway all along, big happy flaps once Ollie says "flap".
      earsPose(ctx, t, { x: 640, y: 565, h: 400, spread: flapping ? flapSpread(t) : 1 + 0.04 * Math.abs(Math.sin(t * 1.3)) });
      if (flapping) D.drawWind(ctx, 330, 240, t);
      D.label(ctx, 'ears', 1010, 150, 52, clamp((lt - 0.4) / 0.5), '#8A5CF6');
    },
  },
  skin: {
    bg: 'bg-waterhole', cam: [1.02, 1.12, 640, 380],
    draw(ctx, t, lt, sc) {
      const splashSeg = segWhere(sc, /splash water/i);
      const splashing = splashSeg && t > splashSeg.start + 1.2;
      const r = character(ctx, t, { pose: splashing ? 'elephant-spray' : 'elephant-stand', blinkPose: splashing ? null : 'elephant-blink', x: 600, y: 570, h: 400, seed: 2, hop: splashing ? Math.abs(Math.sin(t * 3)) * 6 : 0 });
      if (splashing && r) {
        D.drawDrops(ctx, r.x + r.w * 0.36, r.y - r.h * 0.92, t, 1.2);
      }
      D.label(ctx, 'wrinkly skin', 980, 160, 46, clamp((lt - 0.4) / 0.5), '#B07A45');
    },
  },
  legs: {
    bg: 'bg-savanna', cam: [1.0, 1.04, 640, 370],
    camAt: countCam,
    draw(ctx, t, lt, sc, seg) {
      const X = 640, Y = 505, HH = 420, walkEnd = 3.4;
      // Ellie walks in from the left while Ollie asks the question.
      const walking = lt < walkEnd, u = clamp(lt / walkEnd);
      const x = lerp(-280, X, 1 - (1 - u) * (1 - u));
      const step = (lt % 0.36) / 0.36, st = sinceStomp(t);
      let pose = 'elephant-stand', hop = 0, rot = 0;
      if (walking && u < 0.97) { pose = Math.floor(lt / 0.36) % 2 ? 'elephant-stomp' : 'elephant-stand'; hop = Math.sin(step * Math.PI) * 10; rot = Math.sin(lt * Math.PI / 0.36) * 0.02; }
      else if (st >= 0) { pose = 'elephant-stomp'; hop = Math.sin(clamp(st / 0.3) * Math.PI) * 16; }
      const r = character(ctx, t, { pose, blinkPose: pose === 'elephant-stand' ? 'elephant-blink' : null, x, y: Y, h: HH, seed: 2, hop, rot });
      if (st >= 0.28) dust(ctx, x + 110, Y, st - 0.28);
      if (walking && u < 0.97 && step < 0.25) dust(ctx, x + 40, Y, step);
      if (pose === 'elephant-stand') countBubbles(ctx, t, sc, seg, X);
    },
  },
  eat: {
    bg: 'bg-tree', cam: [1.02, 1.1, 560, 380],
    draw(ctx, t, lt) {
      const munch = Math.max(0, Math.sin(t * 2 * Math.PI * 1.4)) * 0.025;
      character(ctx, t, { pose: 'elephant-eat', x: 500, y: 570, h: 400, seed: 2, sy: 1 - munch, sx: 1 + munch * 0.5 });
      if (IMG['prop-food']) character(ctx, t, { pose: 'prop-food', x: 800, y: 575, h: 185 * outBack(clamp((lt - 1.5) / 0.6)), seed: 6 });
      D.label(ctx, 'yum!', 640, 90, 56, clamp((lt - 0.4) / 0.5), '#58B947');
    },
  },
  baby: {
    bg: 'bg-meadow', cam: [1.0, 1.05, 660, 380],
    draw(ctx, t, lt) {
      character(ctx, t, { pose: 'elephant-stand', blinkPose: 'elephant-blink', x: 460, y: 580, h: 380, seed: 2 });
      const k = ease(clamp((lt - 0.6) / 2.2));
      const walking = k > 0 && k < 1;
      character(ctx, t, { pose: 'elephant-calf', x: lerp(1450, 880, k), y: 585, h: 230, seed: 4, hop: walking ? Math.abs(Math.sin(t * 7)) * 14 : 0, rot: walking ? Math.sin(t * 7) * 0.03 : 0 });
      for (let i = 0; i < 5; i++) {
        const u = (lt * 0.3 + i / 5) % 1;
        ctx.save(); ctx.globalAlpha = (1 - u) * clamp(lt - 3); D.drawHeart(ctx, 680 + i * 26 + Math.sin(u * 6 + i) * 18, 330 - u * 200, 22); ctx.restore();
      }
      D.label(ctx, 'calf', 1000, 190, 52, clamp((lt - 2.2) / 0.5), '#E85D9E');
    },
  },
  song: {
    bg: 'bg-meadow', cam: [1.0, 1.04, 640, 380],
    draw(ctx, t, lt, sc, seg) {
      const line = seg.line || 0;
      const beat = Math.abs(Math.sin((t - sc.start) * Math.PI * 1.8));
      // Ellie stomps on every "stomp", sprays on the trunk line and flaps her ears on the ears line.
      const st = sinceStomp(t);
      const pose = line === 2 ? 'elephant-spray' : line === 3 ? 'elephant-ears' : line ? (st >= 0 ? 'elephant-stomp' : 'elephant-stand') : 'elephant-trunk-up';
      const hop = line === 3 ? beat * 14 : st >= 0 ? Math.sin(clamp(st / 0.3) * Math.PI) * 22 : line ? beat * 10 : 0;
      const r = line === 3
        ? earsPose(ctx, t, { x: 660, y: 585, h: 380, spread: flapSpread(t, 2.4, 0.25), hop })
        : character(ctx, t, { pose, x: 660, y: 585, h: 380, seed: 2, hop, rot: line ? Math.sin(t * 3.6) * 0.03 : 0 });
      if (st >= 0.28 && line) dust(ctx, 760, 585, st - 0.28);
      if (line === 2 && r) D.drawDrops(ctx, r.x + r.w * 0.36, r.y - r.h * 0.92, t, 1.2);
      const cols = ['#FF8A3D', '#4BA3E3', '#58B947', '#E85D9E'];
      for (let i = 0; i < 6; i++) { const u = (lt * 0.3 + i / 6) % 1; ctx.save(); ctx.globalAlpha = 1 - u; D.drawNote(ctx, 200 + i * 170, 320 - u * 200 + Math.sin(u * 8) * 10, 1, cols[i % 4]); ctx.restore(); }
      if (OWL_RIG) owl(ctx, t, 190, 600, 230, { hop: beat * 10, wing: u => 8 + 32 * Math.abs(Math.sin((u - sc.start) * Math.PI * 1.8)) });
      else character(ctx, t, { pose: 'owl-wave', x: 190, y: 600, h: 210, seed: 1, hop: beat * 10 });
    },
  },

  // ---------- Lion ----------
  roar: {
    bg: 'bg-savanna', cam: [1.0, 1.06, 640, 380],
    draw(ctx, t, lt, sc, seg) {
      // Leo roars on the word "roar" and while the real roar plays; sound rings come out of his mouth.
      const since = sinceWord(/^roar/i, t, 1.0), roaring = !!seg.sound || since >= 0;
      const roarFrom = seg.sound ? seg.start : t - since;
      const r = posed(ctx, t, [[0, 'lion-stand'], ...(roaring ? [[roarFrom, 'lion-roar']] : [])], { x: 640, y: 590, h: 380, seed: 2, sx: roaring ? 1 + 0.015 * Math.sin(t * 30) : 1 }, 0.12);
      if (roaring && r) D.drawSoundRings(ctx, r.x + r.w * 0.42, r.y - r.h * 0.7, t);
      D.label(ctx, 'ROAR!', 640, 90, 60, clamp((lt - 0.4) / 0.5), '#E8743B');
    },
  },
  mane: {
    bg: 'bg-meadow', cam: [1.02, 1.08, 640, 380],
    draw(ctx, t, lt, sc) {
      character(ctx, t, { pose: 'lion-front', x: 540, y: 590, h: 400, seed: 2 });
      if (lt < 3.5) sparkles(ctx, 540, 330, t, 10, 150);
      // Mommy lion (no mane) walks in when Ollie mentions her.
      const momSeg = segWhere(sc, /mommy/i);
      const momAt = momSeg ? (momSeg.words.find(w => /mommy/i.test(w.word))?.start ?? momSeg.start) - 0.6 : Infinity;
      const k = ease(clamp((t - momAt) / 1.6));
      if (k > 0) character(ctx, t, { pose: 'lioness', x: lerp(1500, 960, k), y: 592, h: 300, seed: 3, hop: k < 1 ? Math.abs(Math.sin(t * 7)) * 8 : 0 });
      D.label(ctx, 'mane', 1010, 150, 52, clamp((lt - 0.4) / 0.5), '#E8743B');
    },
  },
  tail: {
    bg: 'bg-meadow', cam: [1.02, 1.1, 640, 380],
    draw(ctx, t, lt) {
      // Leo looks back at his tail; only the tail swishes, on every "swish" (plus a gentle idle wag).
      const sw = sinceWord(/^swish/i, t, 0.7);
      const angle = 3 * Math.sin(t * 2.2) + (sw >= 0 ? 13 * Math.sin(sw * Math.PI * 2 / 0.7) * (1 - sw / 0.7) : 0);
      const r = tailPose(ctx, t, 'lion-tail', { x: 640, y: 590, h: 380, angle });
      if (sw >= 0 && sw < 0.5 && r) D.drawWind(ctx, r.x - r.w * 0.55, r.y - r.h * 0.9, t);
      D.label(ctx, 'tail', 1010, 150, 52, clamp((lt - 0.4) / 0.5), '#8A5CF6');
    },
  },
  paws: {
    bg: 'bg-savanna', cam: [1.0, 1.04, 640, 370],
    camAt: countCam,
    draw(ctx, t, lt, sc, seg) {
      const X = 640, Y = 505, HH = 390, walkEnd = 3.4;
      // Leo walks in, then lifts a paw on each "pat".
      const walking = lt < walkEnd, u = clamp(lt / walkEnd);
      const x = lerp(-280, X, 1 - (1 - u) * (1 - u));
      const step = (lt % 0.4) / 0.4, pat = sinceWord(/^pat/i, t, 0.4);
      let pose = 'lion-stand', hop = 0;
      if (walking && u < 0.97) { pose = Math.floor(lt / 0.4) % 2 ? 'lion-walk' : 'lion-stand'; hop = Math.sin(step * Math.PI) * 8; }
      else if (pat >= 0) { pose = 'lion-walk'; hop = Math.sin(clamp(pat / 0.3) * Math.PI) * 8; }
      character(ctx, t, { pose, blinkPose: pose === 'lion-stand' ? 'lion-blink' : null, x, y: Y, h: HH, seed: 2, hop });
      if (pat >= 0.25) dust(ctx, x + 120, Y, pat - 0.25);
      if (pose === 'lion-stand') countBubbles(ctx, t, sc, seg, X);
    },
  },
  family: {
    bg: 'bg-savanna', cam: [1.0, 1.05, 640, 380],
    draw(ctx, t, lt, sc) {
      character(ctx, t, { pose: 'lion-stand', blinkPose: 'lion-blink', x: 400, y: 590, h: 360, seed: 2 });
      character(ctx, t, { pose: 'lioness', x: 910, y: 592, h: 320, seed: 3 });
      // The cubs pop up when Ollie says "baby lions".
      const babySeg = segWhere(sc, /baby/i);
      const at = babySeg ? (babySeg.words.find(w => /baby/i.test(w.word))?.start ?? babySeg.start) : sc.start + 4;
      const k = outBack(clamp((t - at) / 0.5));
      if (k > 0) {
        character(ctx, t, { pose: 'lion-cub', x: 600, y: 600, h: 170 * k, seed: 4, flip: true, hop: Math.abs(Math.sin(t * 3)) * 10 });
        character(ctx, t, { pose: 'lion-cub', x: 720, y: 605, h: 160 * k, seed: 5, hop: Math.abs(Math.sin(t * 3 + 1.5)) * 10 });
      }
      for (let i = 0; i < 5; i++) {
        const u = (lt * 0.3 + i / 5) % 1;
        ctx.save(); ctx.globalAlpha = (1 - u) * clamp(lt - 1.5); D.drawHeart(ctx, 560 + i * 40 + Math.sin(u * 6 + i) * 18, 300 - u * 180, 20); ctx.restore();
      }
      D.label(ctx, 'pride', 640, 90, 56, clamp((lt - 0.4) / 0.5), '#E8743B');
    },
  },
  sleep: {
    bg: 'bg-tree', cam: [1.02, 1.08, 560, 400],
    draw(ctx, t, lt, sc, seg) {
      // Leo naps in the shade; he does a big yawn while Ollie asks the children to yawn.
      const yawnSeg = segWhere(sc, /can you yawn/i);
      const next = yawnSeg && sc.segs[sc.segs.indexOf(yawnSeg) + 1];
      const yawning = yawnSeg && t >= yawnSeg.start + 0.8 && t < (next ? next.start : sc.end);
      const breathe = 1 + Math.sin(t * 2 * Math.PI / 3.6) * 0.02;
      const r = posed(ctx, t, [[0, 'lion-sleep'], ...(yawning ? [[yawnSeg.start + 0.8, 'lion-yawn']] : next && t >= next.start ? [[next.start, 'lion-sleep']] : [])],
        { x: 520, y: 590, h: yawning ? 300 : 270, seed: 2, sy: breathe }, 0.3);
      if (!yawning && r) sleepyZ(ctx, r.x + r.w * 0.3, r.y - r.h * 0.85, t);
    },
  },
  cub: {
    bg: 'bg-meadow', cam: [1.0, 1.05, 660, 380],
    draw(ctx, t, lt, sc) {
      character(ctx, t, { pose: 'lion-stand', blinkPose: 'lion-blink', x: 420, y: 590, h: 360, seed: 2 });
      // The cub tumbles in from the right, then rolls again on "tumble".
      const k = ease(clamp((lt - 0.6) / 2.2));
      const tumbleAt = sinceWord(/^tumble/i, t, 1.0);
      const spin = k < 1 ? -k * Math.PI * 4 : tumbleAt >= 0 ? -ease(tumbleAt) * Math.PI * 2 : 0;
      tumble(ctx, t, 'lion-cub', lerp(1450, 860, k), 595, 230, spin, k < 1 ? Math.abs(Math.sin(k * Math.PI * 4)) * 16 : tumbleAt >= 0 ? Math.sin(tumbleAt * Math.PI) * 30 : 0);
      for (let i = 0; i < 5; i++) {
        const u = (lt * 0.3 + i / 5) % 1;
        ctx.save(); ctx.globalAlpha = (1 - u) * clamp(lt - 3); D.drawHeart(ctx, 600 + i * 30 + Math.sin(u * 6 + i) * 18, 330 - u * 200, 22); ctx.restore();
      }
      D.label(ctx, 'cub', 1010, 190, 52, clamp((lt - 2.2) / 0.5), '#E85D9E');
    },
  },
  // ---------- Giraffe ----------
  neck: {
    bg: 'bg-savanna', cam: [1.0, 1.05, 640, 360],
    draw(ctx, t, lt, sc, seg) {
      giraffeTree(ctx, t);
      // Gigi reaches up into the tree from "reach the leaves" on, and again on each "up".
      const reachSeg = segWhere(sc, /reach the leaves/i);
      const reachAt = reachSeg ? reachSeg.start + 1.0 : Infinity;
      const stretchSeg = segWhere(sc, /stretch up/i), upSince = sinceWord(/^up/i, t, 0.9);
      const reaching = (t >= reachAt && (!stretchSeg || t < stretchSeg.start)) || upSince >= 0;
      const keys = [[0, 'giraffe-stand'], ...(reaching ? [[upSince >= 0 ? t - upSince : reachAt, 'giraffe-reach']] : [])];
      posed(ctx, t, keys, { x: 790, y: 640, h: 540, seed: 2 }, 0.25);
      if (reaching) for (let i = 0; i < 3; i++) D.drawLeaf(ctx, 930 + i * 26 + Math.sin(t * 3 + i) * 6, 150 + ((t * 40 + i * 30) % 120), 9, t * 2 + i);
      if (stretchSeg && t >= stretchSeg.start) upArrows(ctx, 380, 520, t);
      D.label(ctx, seg.label || 'neck', 250, 150, 52, clamp((lt - 0.4) / 0.5), '#E8743B');
    },
  },
  tongue: {
    bg: 'bg-meadow', cam: [1.02, 1.08, 640, 360],
    draw(ctx, t, lt, sc) {
      giraffeTree(ctx, t);
      // Tongue out on "tongue" and through the "stick out your tongue" game; reaching for leaves on "pull leaves".
      const pullSeg = segWhere(sc, /pull leaves/i), gameSeg = segWhere(sc, /stick out/i);
      const tongueSince = sinceWord(/^tongue/i, t, 1.6);
      let pose = 'giraffe-stand', from = 0;
      if (gameSeg && t >= gameSeg.start + 1.4) { pose = 'giraffe-tongue'; from = gameSeg.start + 1.4; }
      else if (pullSeg && t >= pullSeg.start + 1.2 && t < pullSeg.speechEnd + 0.6) { pose = 'giraffe-reach'; from = pullSeg.start + 1.2; }
      else if (tongueSince >= 0) { pose = 'giraffe-tongue'; from = t - tongueSince; }
      posed(ctx, t, [[0, 'giraffe-stand'], ...(pose !== 'giraffe-stand' ? [[from, pose]] : [])], { x: 680, y: 640, h: 540, seed: 2, hop: pose === 'giraffe-tongue' && gameSeg && t > gameSeg.start ? Math.abs(Math.sin(t * 3)) * 6 : 0 }, 0.2);
      D.label(ctx, 'tongue', 250, 150, 52, clamp((lt - 0.4) / 0.5), '#E85D9E');
    },
  },
  spots: {
    bg: 'bg-meadow', cam: [1.02, 1.1, 640, 360],
    draw(ctx, t, lt, sc) {
      const r = character(ctx, t, { pose: 'giraffe-front', x: 520, y: 640, h: 540, seed: 2, rot: Math.sin(t * 1.6) * 0.015 });
      // Twinkles hop from spot to spot.
      if (r) for (let i = 0; i < 4; i++) {
        const u = (t * 0.7 + i / 4) % 1, a = i * 2.4 + Math.floor(t * 0.7 + i / 4) * 1.7;
        ctx.save(); ctx.globalAlpha = Math.sin(u * Math.PI);
        sparkles(ctx, r.x + Math.sin(a) * r.w * 0.2, r.y - r.h * (0.3 + 0.35 * ((a * 0.37) % 1)), t, 4, 22); ctx.restore();
      }
      // Mommy giraffe comes in to show that her spots are different.
      const diffSeg = segWhere(sc, /no two/i);
      const at = diffSeg ? (diffSeg.words.find(w => /^no$/i.test(w.word))?.start ?? diffSeg.start) - 0.8 : Infinity;
      const k = ease(clamp((t - at) / 1.6));
      if (k > 0) character(ctx, t, { pose: 'giraffe-mom', x: lerp(1500, 930, k), y: 642, h: 580, seed: 3, hop: k < 1 ? Math.abs(Math.sin(t * 6)) * 8 : 0 });
      D.label(ctx, 'spots', 1040, 120, 52, clamp((lt - 0.4) / 0.5), '#E8743B');
    },
  },
  legs: {
    bg: 'bg-savanna', cam: [1.0, 1.04, 640, 360],
    camAt: countCam,
    draw(ctx, t, lt, sc, seg) {
      const X = 640, Y = 640, HH = 560, walkEnd = 3.4;
      // Gigi trots in, then steps on each "step".
      const u = clamp(lt / walkEnd), walking = u < 0.97;
      const x = lerp(-260, X, 1 - (1 - u) * (1 - u));
      const step = sinceWord(/^step/i, t, 0.4);
      const useWalk = !!A.walkOk && IMG['giraffe-walk'];
      let pose = 'giraffe-stand', hop = 0, rot = 0;
      if (walking) { hop = Math.abs(Math.sin(lt * Math.PI / 0.4)) * 10; rot = Math.sin(lt * Math.PI / 0.4) * 0.02; if (useWalk && Math.floor(lt / 0.4) % 2) pose = 'giraffe-walk'; }
      else if (step >= 0) { hop = Math.sin(clamp(step / 0.3) * Math.PI) * 10; if (useWalk) pose = 'giraffe-walk'; }
      character(ctx, t, { pose, blinkPose: pose === 'giraffe-stand' ? 'giraffe-blink' : null, x, y: Y, h: HH, seed: 2, hop, rot });
      if (step >= 0.25) dust(ctx, x + 60, Y, step - 0.25);
      if (!walking) countBubbles(ctx, t, sc, seg, X);
    },
  },
  drink: {
    bg: 'bg-waterhole', cam: [1.02, 1.08, 640, 380],
    draw(ctx, t, lt, sc) {
      // Gigi spreads her legs and bends down to drink on "bends down"; little ripples on each "slurp".
      // She drinks at the left edge: giraffe-drink.png is cut off on its left side, so that side stays off screen.
      const bendSeg = segWhere(sc, /bends down/i);
      const at = bendSeg ? (bendSeg.words.find(w => /^bends/i.test(w.word))?.start ?? bendSeg.start + 2) : Infinity;
      const drinking = t >= at;
      const slurp = sinceWord(/^slurp/i, t, 0.6);
      const r = posed(ctx, t, [[0, 'giraffe-stand'], ...(drinking ? [[at, 'giraffe-drink']] : [])],
        { x: drinking ? 160 : 330, y: drinking ? 612 : 620, h: drinking ? 470 : 520, seed: 2, sy: slurp >= 0 ? 1 - 0.02 * Math.sin(slurp * Math.PI / 0.3) : 1 }, 0.35);
      if (drinking && slurp >= 0 && r) D.drawDrops(ctx, r.x + r.w * 0.2, r.y - 40, t, 0.7);
      D.label(ctx, 'drink', 1040, 140, 52, clamp((lt - 0.4) / 0.5), '#4BA3E3');
    },
  },
  calf: {
    bg: 'bg-savanna', cam: [1.0, 1.05, 640, 380],
    draw(ctx, t, lt, sc) {
      character(ctx, t, { pose: 'giraffe-mom', x: 880, y: 640, h: 580, seed: 3 });
      // The calf pops up beside mommy, and wobbles on "wobble".
      const k = outBack(clamp((lt - 0.8) / 0.6));
      const wob = sinceWord(/^wobble/i, t, 0.9), born = segWhere(sc, /wobbly legs/i);
      const wobbly = wob >= 0 || (born && t > born.start + 2.5 && t < born.speechEnd);
      if (k > 0) character(ctx, t, { pose: 'giraffe-calf', x: 520, y: 640, h: 300 * k, seed: 4, flip: true,
        rot: wobbly ? Math.sin(t * 9) * 0.06 : Math.sin(t * 1.5) * 0.015, hop: wobbly ? Math.abs(Math.sin(t * 9)) * 5 : 0 });
      for (let i = 0; i < 5; i++) {
        const u = (lt * 0.3 + i / 5) % 1;
        ctx.save(); ctx.globalAlpha = (1 - u) * clamp(lt - 3); D.drawHeart(ctx, 660 + i * 30 + Math.sin(u * 6 + i) * 18, 300 - u * 180, 22); ctx.restore();
      }
      D.label(ctx, 'calf', 300, 150, 52, clamp((lt - 1.2) / 0.5), '#E85D9E');
    },
  },
  recap: {
    bg: 'bg-sunset', cam: [1.0, 1.03, 640, 360],
    draw(ctx, t, lt, sc, seg) {
      const n = seg.recap || 0;
      const poses = A.recap;
      (ep.recap_items || []).forEach((title, i) => {
        if (i + 1 > n) return;
        const s0 = sc.segs.find(s => s.recap === i + 1);
        const u = clamp((t - s0.start) / 0.5);
        D.card(ctx, 205 + i * 290, 360, 250, 290, u, title, c => {
          const img = IMG[poses[i]]; if (!img) return; const h = 170, w = img.width * h / img.height;
          c.drawImage(img, -w / 2, -h / 2 - 30 + Math.sin(t * 2 + i) * 4, w, h);
        });
      });
      D.bigWord(ctx, 'We learned!', 640, 110, 70, lt / 1.2, t, { fill: 'rainbow' });
    },
  },
  outro: {
    bg: 'bg-sunset', cam: [1.0, 1.05, 640, 380],
    draw(ctx, t, lt) {
      const waving = Math.floor(lt / 3) % 2 === 1;
      if (waving && !OWL_RIG) character(ctx, t, { pose: 'owl-wave', x: mx(400), y: 590, h: 370, seed: 1, flip: OWL_RIGHT }); else owl(ctx, t, mx(400), 590, 370);
      character(ctx, t, { pose: A.outro, x: mx(880), y: 590, h: A.outroH || (A.outro === 'lion-front' ? 330 : 360), seed: 2, rot: Math.sin(t * 1.8) * 0.025 });
      D.bigWord(ctx, 'Bye-bye!', 640, 100, 90, (lt - 3) / 1.2, t, { fill: 'rainbow' });
    },
  },
};

// ---------- Frame ----------
let layer, layerCtx;
function drawScene(ctx, i, t) {
  const sc = timeline.scenes[i], S = SCENES[sc.scene] || SCENES.intro, lt = t - sc.start, seg = segAt(sc, t);
  const len = Math.max(1, sc.end - sc.start), u = ease(clamp(lt / len));
  const [z0, z1, cx, cy] = S.cam, cam = { z: lerp(z0, z1, u), x: cx, y: cy };
  if (S.camAt) Object.assign(cam, S.camAt(t, lt, sc, cam)); // scenes can steer the camera
  background(ctx, S.bg, t, lt, cam);
  ctx.save();
  ctx.translate(W / 2, H / 2); ctx.scale(cam.z, cam.z); ctx.translate(-cam.x, -cam.y);
  S.draw(ctx, t, lt, sc, seg);
  ctx.restore();
}
function drawFrame(ctx, t, scale) {
  const i = sceneIndexAt(t), sc = timeline.scenes[i], lt = t - sc.start;
  const fade = 0.6;
  if (i > 0 && lt < fade) {
    drawScene(ctx, i - 1, t);
    layerCtx.setTransform(1, 0, 0, 1, 0, 0); layerCtx.clearRect(0, 0, layer.width, layer.height); layerCtx.scale(scale, scale);
    drawScene(layerCtx, i, t);
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = ease(lt / fade); ctx.drawImage(layer, 0, 0); ctx.restore();
  } else drawScene(ctx, i, t);
  const seg = segAt(sc, t);
  if (seg.words?.length) D.caption(ctx, seg.words, t);
  if (BRAND) brand(ctx, t);
  const a = Math.max(1 - t / 0.8, 1 - (duration - t) / 1.0, 0);
  if (a > 0) { ctx.fillStyle = `rgba(255,255,255,${clamp(a)})`; ctx.fillRect(0, 0, W, H); }
}

// Channel branding: a small round badge with the channel name in the top-left corner,
// and an end card with the big logo for the last few seconds.
const END_CARD = 3.2;
function brand(ctx, t) {
  const lastWord = timeline.segs[timeline.segs.length - 1].speechEnd ?? 0;
  const cardAt = Math.max(duration - END_CARD, lastWord + 0.2); // never over Ollie's last words
  const end = clamp((t - cardAt) / 0.5);
  const badge = clamp((t - 0.8) / 0.6) * (1 - end);
  if (badge > 0) {
    ctx.save(); ctx.globalAlpha = 0.92 * badge;
    ctx.font = '800 24px Nunito';
    const tw = ctx.measureText(BRAND.name).width;
    ctx.fillStyle = 'rgba(255,255,255,0.88)'; ctx.beginPath(); ctx.roundRect(40, 32, 76 + tw, 44, 22); ctx.fill();
    ctx.beginPath(); ctx.arc(58, 54, 33, 0, Math.PI * 2); ctx.fillStyle = '#FFFFFF'; ctx.fill();
    ctx.drawImage(BRAND.img, 28, 24, 60, 60);
    ctx.fillStyle = '#8A5A2B'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(BRAND.name, 98, 55);
    ctx.restore();
  }
  if (end > 0) {
    ctx.save(); ctx.globalAlpha = end;
    ctx.fillStyle = 'rgba(255,250,240,0.9)'; ctx.fillRect(0, 0, W, H);
    const k = outBack(end), r = 130 * k;
    ctx.beginPath(); ctx.arc(640, 300, r + 8, 0, Math.PI * 2); ctx.fillStyle = '#FFFFFF'; ctx.fill();
    ctx.drawImage(BRAND.img, 640 - r, 300 - r, r * 2, r * 2);
    ctx.restore();
    D.bigWord(ctx, BRAND.name, 640, 520, 84, (t - cardAt - 0.2) / 0.8, t, { fill: 'rainbow' });
  }
}

// ---------- Encode ----------
async function main() {
  await loadArt();
  const width = Math.round(W * scale), height = Math.round(H * scale);
  const canvas = createCanvas(width, height), ctx = canvas.getContext('2d');
  layer = createCanvas(width, height); layerCtx = layer.getContext('2d');
  ctx.imageSmoothingQuality = 'high'; layerCtx.imageSmoothingQuality = 'high';
  const render = t => { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, width, height); ctx.scale(scale, scale); drawFrame(ctx, t, scale); };

  if (opt('--at')) { // stills at chosen times, e.g. --at 61.5,63
    const dir = path.join(outDir, 'stills-at'); fs.mkdirSync(dir, { recursive: true });
    for (const v of opt('--at').split(',')) { render(Number(v)); fs.writeFileSync(path.join(dir, `at-${v}.png`), canvas.toBuffer('image/png')); }
    console.log(`Stills: ${dir}`); return;
  }
  if (flag('--stills')) {
    const dir = path.join(outDir, 'stills-storybook'); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    timeline.scenes.forEach((sc, k) => {
      const t = Math.min(sc.end - 0.1, sc.start + Math.max(1, (sc.end - sc.start) * 0.65));
      render(t); fs.writeFileSync(path.join(dir, `${String(k).padStart(2, '0')}-${sc.scene}.png`), canvas.toBuffer('image/png'));
    });
    console.log(`Stills: ${dir}`); return;
  }

  const silent = path.join(outDir, '_video.mp4');
  const child = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pixel_format', 'rgba', '-video_size', `${width}x${height}`, '-framerate', String(fps), '-i', 'pipe:0', '-an', '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-pix_fmt', 'yuv420p', silent], { stdio: ['pipe', 'ignore', 'inherit'] });
  const done = new Promise((res, rej) => child.on('close', c => c === 0 ? res() : rej(new Error(`ffmpeg exited ${c}`))));
  const frames = Math.ceil(duration * fps), t0 = Date.now();
  for (let f = 0; f < frames; f++) {
    render(f / fps);
    if (!child.stdin.write(Buffer.from(canvas.data()))) await once(child.stdin, 'drain');
    if (f % (fps * 20) === 0) process.stdout.write(`\r  frame ${f}/${frames}`);
  }
  child.stdin.end(); await done;
  console.log(`\r  rendered ${frames} frames in ${((Date.now() - t0) / 1000).toFixed(0)}s`);

  const audio = path.join(outDir, '_audio.m4a');
  mixSoundtrack({ ep, timeline: { ...timeline, duration }, outDir, skillRoot: SKILL, audioLib: AUDIO_LIB, target: audio });
  const final = path.join(outDir, `${ep.id}-storybook${timeline.estimated ? '-silent' : ''}.mp4`);
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', silent, '-i', audio, '-c:v', 'copy', '-c:a', 'copy', '-shortest', '-movflags', '+faststart', final]);
  fs.rmSync(silent); fs.rmSync(audio);

  const vtt = ['WEBVTT', ''];
  const stamp = s => new Date(s * 1000).toISOString().slice(11, 23);
  timeline.segs.filter(s => s.say && s.start < duration).forEach(s => vtt.push(`${stamp(s.start)} --> ${stamp(Math.min(s.speechEnd + 0.3, duration))}`, s.say, ''));
  fs.writeFileSync(path.join(outDir, `${ep.id}.vtt`), vtt.join('\n'));
  fs.writeFileSync(path.join(outDir, 'description.txt'), [ep.title, '', ...(ep.recap_items || []).map(r => `• ${r}`), '', 'Music: ' + (ep.music?.credit || 'none'), ...(ep.songMusic?.credit ? ['Song music: ' + ep.songMusic.credit] : []), ...(ep.animal.soundCredit ? ['Sound: ' + ep.animal.soundCredit] : []), ''].join('\n'));
  console.log(`Done: ${final} (${duration.toFixed(1)}s)`);
}
main().catch(e => { console.error(e.stack || e.message); process.exit(1); });
