#!/usr/bin/env node
// Storybook renderer: hand-made art (cutouts from prep-art.py + painted backgrounds),
// animated with pose swaps, blinks, beak-sync, breathing, hops, camera drift and dissolves.
//   node scripts/render-storybook.mjs episodes/elephant.json [--seconds N] [--720p] [--stills] [--preview-silent]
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
if (!epPath) { console.error('Usage: render-storybook.mjs <episode.json> [--seconds N] [--720p] [--stills] [--preview-silent]'); process.exit(1); }
const ep = JSON.parse(fs.readFileSync(epPath, 'utf8'));
const artDir = path.join(SKILL, ep.art || `art/${ep.id}`);
const outDir = path.join(SKILL, 'out', ep.id);
fs.mkdirSync(outDir, { recursive: true });

GlobalFonts.registerFromPath(path.join(UPSTREAM, 'fonts', 'Nunito.ttf'), 'Nunito');
const extraFonts = path.join(SKILL, 'assets', 'fonts');
if (fs.existsSync(extraFonts)) for (const f of fs.readdirSync(extraFonts)) if (f.endsWith('.ttf')) GlobalFonts.registerFromPath(path.join(extraFonts, f), 'Nunito');

const timeline = buildTimeline(ep, { outDir, allowEstimate: flag('--preview-silent'), skillRoot: SKILL });
if (timeline.estimated) console.warn('! Voice not available: timings are estimated and the preview has no narration.');
const fps = 30;
const scale = flag('--720p') ? 1 : 1.5;
const duration = Math.min(timeline.duration, Number(opt('--seconds', Infinity)));

// ---------- Art ----------
const IMG = {};
async function loadArt() {
  for (const f of fs.readdirSync(path.join(artDir, 'cut'))) if (f.endsWith('.png')) IMG[f.slice(0, -4)] = await loadImage(path.join(artDir, 'cut', f));
  // Prefer the sharpened backgrounds from upscale-backgrounds.py when present.
  for (const f of fs.readdirSync(path.join(artDir, 'backgrounds'))) {
    if (!f.endsWith('.png')) continue;
    const hd = path.join(artDir, 'backgrounds-hd', f.replace(/\.png$/, '.jpg'));
    IMG[f.slice(0, -4)] = await loadImage(fs.existsSync(hd) ? hd : path.join(artDir, 'backgrounds', f));
  }
  const props = path.join(artDir, 'cut-props');
  if (fs.existsSync(props)) for (const f of fs.readdirSync(props)) if (f.endsWith('.png')) IMG[f.slice(0, -4)] = await loadImage(path.join(props, f));
  // Dark silhouette for the mystery scene.
  const s = IMG['elephant-stand'], c = createCanvas(s.width, s.height), x = c.getContext('2d');
  x.drawImage(s, 0, 0); x.globalCompositeOperation = 'source-in'; x.fillStyle = '#2E3A4A'; x.fillRect(0, 0, s.width, s.height);
  IMG['elephant-silhouette'] = c;
  const rig = path.join(artDir, 'cut', 'owl-rig.json');
  if (fs.existsSync(rig) && IMG['owl-wing-left']) OWL_RIG = JSON.parse(fs.readFileSync(rig, 'utf8'));
}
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
// Ollie built from body + two wings (scripts/rig-wings.py), so the wings can move.
function owlRigged(ctx, t, face, x, y, h, { lift = 0, alpha = 1, wing = 0 }) {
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
    const a = (typeof wing === 'function' ? wing(t - dt) : wing) * Math.PI / 180;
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
  return character(ctx, t, { pose: p, x, y, h, seed: 1, hop, alpha });
}
// Pose sequence with soft crossfades: keys = [[time, pose], ...] (absolute times).
function posed(ctx, t, keys, opts, fade = 0.22) {
  let i = 0; while (i + 1 < keys.length && t >= keys[i + 1][0]) i++;
  const [t0, cur] = keys[i];
  const prev = i > 0 ? keys[i - 1][1] : null;
  const u = prev ? clamp((t - t0) / fade) : 1;
  if (prev && u < 1) character(ctx, t, { ...opts, pose: prev, blinkPose: null, alpha: (opts.alpha ?? 1) * (1 - u) });
  return character(ctx, t, { ...opts, pose: cur, blinkPose: cur === 'elephant-stand' ? 'elephant-blink' : null, alpha: (opts.alpha ?? 1) * u });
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
      owl(ctx, t, 290, 595, 340, { pose: 'owl-listen' });
      const peek = ease(clamp((lt - 0.8) / 2));
      ctx.save(); ctx.globalAlpha = 0.9;
      sprite(ctx, 'elephant-silhouette', 900 + Math.sin(t * 1.3) * 6, 610 + (1 - peek) * 120, 350, { t });
      ctx.restore();
      D.drawQuestion(ctx, 900, 250, 0.75, t);
      if (seg.sound) D.drawSoundRings(ctx, 900, 400, t);
    },
  },
  reveal: {
    bg: 'bg-savanna', cam: [1.0, 1.05, 660, 380],
    draw(ctx, t, lt, sc) {
      const k = outBack(clamp(lt / 0.8));
      const keys = [[sc.start, 'elephant-trunk-up'], [sc.start + 2.6, 'elephant-stand']];
      posed(ctx, t, keys, { x: 700, y: 585, h: 380 * k, seed: 2 });
      if (lt < 3) sparkles(ctx, 720, 380, t, 10, 170);
      owl(ctx, t, 230, 595, 230);
      D.bigWord(ctx, ep.animal.name.toUpperCase(), 660, 95, 104, (lt - 0.3) / 1.2, t, { fill: 'rainbow' });
    },
  },
  big: {
    bg: 'bg-savanna', cam: [1.0, 1.03, 640, 370],
    draw(ctx, t, lt) {
      posed(ctx, t, [[0, 'elephant-stand']], { x: 560, y: 590, h: 440, seed: 2 });
      // Size comparison: the car prop if supplied, else little Ollie.
      const k = outBack(clamp((lt - 2) / 0.6));
      if (IMG['prop-car']) character(ctx, t, { pose: 'prop-car', x: 1010, y: 590, h: 120 * k, seed: 5 });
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
      const f = flapping ? Math.sin(t * 2 * Math.PI * 1.6) * 0.04 : 0;
      character(ctx, t, { pose: 'elephant-ears', x: 640, y: 565, h: 400, seed: 2, sx: 1 + f, sy: 1 - f * 0.3 });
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
    draw(ctx, t, lt, sc, seg) {
      const last = sc.segs[sc.segs.length - 1];
      const stomping = seg === last && t < last.speechEnd + 0.3;
      const phase = stomping ? Math.floor((t - last.start) / 0.45) % 2 : 0;
      const r = posed(ctx, t, [[0, 'elephant-stand'], ...(stomping ? [[t - ((t - last.start) % 0.45), phase ? 'elephant-stomp' : 'elephant-stand']] : [])], { x: 640, y: 500, h: 380, seed: 2, hop: phase ? 6 : 0 }, 0.12);
      if (stomping) dust(ctx, 640 + 120, 500, (t - last.start) % 0.9 - 0.45);
      const n = seg.count || 0;
      // Feet of the side-view pose, left to right, as fractions of the sprite width.
      const feetX = [0.25, 0.4, 0.62, 0.78].map(f => r ? r.x - r.w / 2 + f * r.w : 640);
      for (let i = 0; i < n; i++) {
        const s0 = sc.segs.find(s => s.count === i + 1);
        const k = outBack(clamp((t - s0.start) / 0.4));
        const bx = 640 + (i - 1.5) * 125, by = 560;
        ctx.save(); ctx.globalAlpha = clamp(k); ctx.setLineDash([6, 8]); ctx.strokeStyle = '#FF8A3D'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(feetX[i], 496); ctx.lineTo(bx, by - 34); ctx.stroke(); ctx.restore();
        ctx.save(); ctx.translate(bx, by); ctx.scale(k, k);
        ctx.beginPath(); ctx.arc(0, 0, 34, 0, Math.PI * 2); ctx.fillStyle = '#FF8A3D'; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = '#FFFFFF'; ctx.stroke();
        ctx.font = '900 44px Nunito'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#FFF'; ctx.fillText(String(i + 1), 0, 2);
        ctx.restore();
      }
    },
  },
  eat: {
    bg: 'bg-tree', cam: [1.02, 1.1, 560, 380],
    draw(ctx, t, lt) {
      const munch = Math.max(0, Math.sin(t * 2 * Math.PI * 1.4)) * 0.025;
      character(ctx, t, { pose: 'elephant-eat', x: 500, y: 570, h: 400, seed: 2, sy: 1 - munch, sx: 1 + munch * 0.5 });
      if (IMG['prop-food']) character(ctx, t, { pose: 'prop-food', x: 760, y: 572, h: 120 * outBack(clamp((lt - 1.5) / 0.6)), seed: 6 });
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
      const pose = line === 2 ? 'elephant-spray' : line === 3 ? 'elephant-ears' : line ? (Math.floor((t - seg.start) / 0.42) % 2 ? 'elephant-stomp' : 'elephant-stand') : 'elephant-trunk-up';
      const r = character(ctx, t, { pose, x: 660, y: 585, h: 380, seed: 2, hop: line ? beat * 22 : 0, rot: line ? Math.sin(t * 3.6) * 0.03 : 0, sx: line === 3 ? 1 + Math.sin(t * 10) * 0.035 : 1 });
      if (line === 2 && r) D.drawDrops(ctx, r.x + r.w * 0.36, r.y - r.h * 0.92, t, 1.2);
      const cols = ['#FF8A3D', '#4BA3E3', '#58B947', '#E85D9E'];
      for (let i = 0; i < 6; i++) { const u = (lt * 0.3 + i / 6) % 1; ctx.save(); ctx.globalAlpha = 1 - u; D.drawNote(ctx, 200 + i * 170, 320 - u * 200 + Math.sin(u * 8) * 10, 1, cols[i % 4]); ctx.restore(); }
      if (OWL_RIG) owl(ctx, t, 190, 600, 230, { hop: beat * 10, wing: u => 8 + 32 * Math.abs(Math.sin((u - sc.start) * Math.PI * 1.8)) });
      else character(ctx, t, { pose: 'owl-wave', x: 190, y: 600, h: 210, seed: 1, hop: beat * 10 });
    },
  },
  recap: {
    bg: 'bg-sunset', cam: [1.0, 1.03, 640, 360],
    draw(ctx, t, lt, sc, seg) {
      const n = seg.recap || 0;
      const poses = ['elephant-stand', 'elephant-trunk-up', 'elephant-ears', 'elephant-stomp'];
      (ep.recap_items || []).forEach((title, i) => {
        if (i + 1 > n) return;
        const s0 = sc.segs.find(s => s.recap === i + 1);
        const u = clamp((t - s0.start) / 0.5);
        D.card(ctx, 205 + i * 290, 360, 250, 290, u, title, c => {
          const img = IMG[poses[i]]; const h = 170, w = img.width * h / img.height;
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
      if (waving) character(ctx, t, { pose: 'owl-wave', x: 400, y: 590, h: 370, seed: 1 }); else owl(ctx, t, 400, 590, 370);
      character(ctx, t, { pose: 'elephant-trunk-up', x: 880, y: 590, h: 360, seed: 2, rot: Math.sin(t * 1.8) * 0.025 });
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
  const a = Math.max(1 - t / 0.8, 1 - (duration - t) / 1.0, 0);
  if (a > 0) { ctx.fillStyle = `rgba(255,255,255,${clamp(a)})`; ctx.fillRect(0, 0, W, H); }
}

// ---------- Encode ----------
async function main() {
  await loadArt();
  const width = Math.round(W * scale), height = Math.round(H * scale);
  const canvas = createCanvas(width, height), ctx = canvas.getContext('2d');
  layer = createCanvas(width, height); layerCtx = layer.getContext('2d');
  ctx.imageSmoothingQuality = 'high'; layerCtx.imageSmoothingQuality = 'high';
  const render = t => { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, width, height); ctx.scale(scale, scale); drawFrame(ctx, t, scale); };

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
  fs.writeFileSync(path.join(outDir, 'description.txt'), [ep.title, '', ...(ep.recap_items || []).map(r => `• ${r}`), '', 'Music: ' + (ep.music?.credit || 'none'), ...(ep.animal.soundCredit ? ['Sound: ' + ep.animal.soundCredit] : []), ''].join('\n'));
  console.log(`Done: ${final} (${duration.toFixed(1)}s)`);
}
main().catch(e => { console.error(e.stack || e.message); process.exit(1); });
