#!/usr/bin/env node
// Render one episode JSON into an MP4.
//   node scripts/render-episode.mjs episodes/elephant.json [--seconds 20] [--preview-silent] [--720p] [--stills]
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import * as D from './lib/draw.mjs';
import { buildTimeline, mixSoundtrack } from './lib/audio.mjs';

const { W, H, clamp, ease, lerp } = D;
const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UPSTREAM = path.resolve(SKILL, '../directing-stickman-videos/assets');
const AUDIO_LIB = path.join(UPSTREAM, 'b-audio-library/audio');

const args = process.argv.slice(2);
const flag = n => args.includes(n);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const epPath = args.find(a => a.endsWith('.json'));
if (!epPath) { console.error('Usage: render-episode.mjs <episode.json> [--seconds N] [--preview-silent] [--720p] [--stills]'); process.exit(1); }

const ep = JSON.parse(fs.readFileSync(epPath, 'utf8'));
const outDir = path.join(SKILL, 'out', ep.id);
fs.mkdirSync(outDir, { recursive: true });

for (const f of ['Nunito.ttf', 'NotoSans.ttf']) {
  const p = path.join(UPSTREAM, 'fonts', f);
  if (fs.existsSync(p)) GlobalFonts.registerFromPath(p, 'Nunito');
}
const extraFonts = path.join(SKILL, 'assets', 'fonts');
if (fs.existsSync(extraFonts)) for (const f of fs.readdirSync(extraFonts)) if (f.endsWith('.ttf')) GlobalFonts.registerFromPath(path.join(extraFonts, f), 'Nunito');

const timeline = buildTimeline(ep, { outDir, allowEstimate: flag('--preview-silent') });
if (timeline.estimated) console.warn('! Voice not available: timings are estimated and the preview has no narration.');
const fps = 30;
const scale = flag('--720p') ? 1 : 1.5;
const duration = Math.min(timeline.duration, Number(opt('--seconds', Infinity)));
const A = ep.animal;

// ---------- Helpers ----------
const sceneAt = t => timeline.scenes.find(s => t < s.end) || timeline.scenes[timeline.scenes.length - 1];
const segAt = (sc, t) => sc.segs.filter(s => s.start <= t + 0.001).pop() || sc.segs[0];
const talking = t => {
  for (const s of timeline.segs) {
    if (t < s.start || t > s.speechEnd) continue;
    if (s.words.some(w => t >= w.start && t <= w.start + w.dur)) return 0.5 + 0.5 * Math.abs(Math.sin(t * 18));
  }
  return 0;
};
const animal = (ctx, x, y, s, t, o = {}) => D.drawElephant(ctx, x, y, s, t, { ...A, ...o });

// Camera per scene: [zoom, centerX, centerY].
const CAM = { intro: [1, 640, 360], mystery: [1, 640, 360], reveal: [1, 640, 360], big: [1, 640, 360], trunk: [1.45, 820, 330], ears: [1.3, 700, 330], legs: [1.05, 640, 380], eat: [1.1, 700, 340], baby: [1, 640, 360], song: [1, 640, 360], recap: [1, 640, 360], outro: [1, 640, 360] };
function camera(t) {
  const i = timeline.scenes.indexOf(sceneAt(t));
  const cur = CAM[timeline.scenes[i].scene] || CAM.intro;
  const prev = i > 0 ? (CAM[timeline.scenes[i - 1].scene] || CAM.intro) : cur;
  const u = ease((t - timeline.scenes[i].start) / 1.2);
  return cur.map((v, k) => lerp(prev[k], v, u));
}

// ---------- Scenes ----------
const SCENES = {
  intro(ctx, t, lt) {
    D.drawOwl(ctx, 640, 370, 1.35, t, { talk: talking(t), wave: lt < 4 ? 1 : 0.3 });
    D.bigWord(ctx, "Ollie's Animal Friends", 640, 120, 64, lt / 1.6, t, { fill: 'rainbow' });
  },
  mystery(ctx, t, lt, sc, seg) {
    D.drawOwl(ctx, 260, 420, 0.95, t, { talk: talking(t), earHand: true, look: 1 });
    ctx.save(); ctx.globalAlpha = 0.85; ctx.filter = 'brightness(0)';
    animal(ctx, 800, 360, 1.0, t);
    ctx.restore(); ctx.filter = 'none';
    D.drawQuestion(ctx, 800, 300, 0.9, t);
    if (seg.sound) D.drawSoundRings(ctx, 800, 330, t);
  },
  reveal(ctx, t, lt) {
    const k = D.outBack(clamp(lt / 0.7));
    animal(ctx, 700, 380, 0.95 * k, t, { trunkUp: lt < 2.5 ? ease(lt / 0.6) : 0.2 });
    D.drawOwl(ctx, 190, 470, 0.7, t, { talk: talking(t), wave: 0.4, look: 1 });
    D.bigWord(ctx, A.name.toUpperCase(), 640, 110, 110, (lt - 0.3) / 1.2, t, { fill: 'rainbow' });
  },
  big(ctx, t, lt) {
    animal(ctx, 560, 360, 1.05, t);
    D.drawCar(ctx, 1000, 545, 0.75 * D.outBack(clamp((lt - 1.5) / 0.6)));
    // Height arrow.
    const u = ease((lt - 0.5) / 1.2);
    ctx.strokeStyle = '#FF8A3D'; ctx.lineWidth = 7; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(840, 570); ctx.lineTo(840, lerp(570, 120, u)); ctx.stroke();
    if (u > 0.95) { ctx.beginPath(); ctx.moveTo(820, 145); ctx.lineTo(840, 118); ctx.lineTo(860, 145); ctx.stroke(); }
    D.label(ctx, 'BIG!', 640, 90, 60, clamp((lt - 0.4) / 0.5));
  },
  trunk(ctx, t, lt, sc, seg) {
    const spray = /spray|splash/i.test(seg.say || '') && t > seg.start + 1.5;
    const tip = animal(ctx, 560, 380, 1, t, { trunkUp: spray ? 1 : 0.35 + 0.15 * Math.sin(lt * 1.5) });
    if (spray) D.drawDrops(ctx, tip.tipX, tip.tipY, t);
    D.label(ctx, 'trunk', 960, 170, 52, clamp((lt - 0.4) / 0.5), '#E85D9E');
  },
  ears(ctx, t, lt) {
    animal(ctx, 600, 380, 1, t, { earFlap: clamp((lt - 1.5) / 0.6) });
    D.drawWind(ctx, 470, 220, t);
    D.label(ctx, 'ears', 900, 150, 52, clamp((lt - 0.4) / 0.5), '#8A5CF6');
  },
  legs(ctx, t, lt, sc, seg) {
    const n = seg.count || 0;
    animal(ctx, 640, 330, 1.05, t, { highlight: n, stomp: seg === sc.segs[sc.segs.length - 1] ? 1 : 0 });
    // Legs left to right, with an even row of number bubbles linked by dotted lines.
    const legX = [-95, -60, 55, 90].map(v => 640 + v * 1.05);
    for (let i = 0; i < n; i++) {
      const s0 = sc.segs.find(s => s.count === i + 1);
      const k = D.outBack(clamp((t - s0.start) / 0.4));
      const bx = 640 + (i - 1.5) * 120, by = 560;
      ctx.save(); ctx.globalAlpha = clamp(k); ctx.setLineDash([6, 8]); ctx.strokeStyle = '#FF8A3D'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(legX[i], 490); ctx.lineTo(bx, by - 34); ctx.stroke(); ctx.restore();
      ctx.save(); ctx.translate(bx, by); ctx.scale(k, k);
      ctx.beginPath(); ctx.arc(0, 0, 34, 0, Math.PI * 2); ctx.fillStyle = '#FF8A3D'; ctx.fill();
      ctx.font = '900 44px Nunito'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#FFF'; ctx.fillText(String(i + 1), 0, 2);
      ctx.restore();
    }
  },
  eat(ctx, t, lt) {
    D.drawTree(ctx, 1000, 520, 1.5, t);
    const tip = animal(ctx, 560, 380, 1, t, { trunkUp: 0.55 + 0.2 * Math.sin(lt * 1.8) });
    const items = ['leaf', 'apple', 'leaf', 'banana', 'leaf'];
    items.forEach((it, i) => {
      const k = D.outBack(clamp((lt - 1 - i * 0.5) / 0.5));
      if (k <= 0) return;
      const x = 860 + i * 70, y = 220 + Math.sin(t * 2 + i) * 10 + (i % 2) * 50;
      ctx.save(); ctx.translate(x, y); ctx.scale(k, k);
      if (it === 'leaf') D.drawLeaf(ctx, 0, 0, 22, i); else D.drawFruit(ctx, 0, 0, it);
      ctx.restore();
    });
    D.label(ctx, 'yum!', 640, 90, 56, clamp((lt - 0.4) / 0.5), '#58B947');
  },
  baby(ctx, t, lt) {
    animal(ctx, 500, 360, 0.95, t, { trunkUp: 0.2 });
    const k = clamp((lt - 0.6) / 1.2);
    animal(ctx, lerp(1400, 900, ease(k)), 455, 0.52, t + 0.7, { walk: k < 1 ? 1 : 0, trunkUp: 0.4 });
    for (let i = 0; i < 4; i++) {
      const u = (lt * 0.35 + i / 4) % 1;
      ctx.globalAlpha = (1 - u) * clamp(lt - 2); D.drawHeart(ctx, 740 + i * 22 + Math.sin(u * 6 + i) * 18, 260 - u * 170, 20);
    }
    ctx.globalAlpha = 1;
    D.label(ctx, 'calf', 900, 210, 52, clamp((lt - 1.8) / 0.5), '#E85D9E');
  },
  song(ctx, t, lt, sc, seg) {
    const line = seg.line || 0;
    animal(ctx, 640, 380, 0.95, t, { dance: line ? 1 : 0, stomp: line === 1 || line === 4 ? 0.6 : 0, trunkUp: line === 2 ? 1 : 0.3, earFlap: line === 3 ? 1 : 0 });
    if (line === 2) { const tip = { tipX: 640 + (120 + 150) * 0.95, tipY: 380 + (-55 - 90) * 0.95 }; D.drawDrops(ctx, tip.tipX, tip.tipY, t); }
    const cols = ['#FF8A3D', '#4BA3E3', '#58B947', '#E85D9E'];
    for (let i = 0; i < 6; i++) {
      const u = (lt * 0.3 + i / 6) % 1;
      ctx.globalAlpha = 1 - u; D.drawNote(ctx, 200 + i * 170, 300 - u * 200 + Math.sin(u * 8) * 10, 1, cols[i % 4]);
    }
    ctx.globalAlpha = 1;
    D.drawOwl(ctx, 150, 520, 0.6, t, { talk: talking(t), wave: 1 });
  },
  recap(ctx, t, lt, sc, seg) {
    const n = seg.recap || 0;
    const items = ep.recap_items || [];
    const icons = [
      c => D.drawElephant(c, 0, -30, 0.32, t, A),
      c => { c.strokeStyle = D.INK; c.lineWidth = 26; c.lineCap = 'round'; c.beginPath(); c.moveTo(-40, -70); c.quadraticCurveTo(30, -40, 20, 30); c.stroke(); c.strokeStyle = A.body; c.lineWidth = 20; c.stroke(); },
      c => { c.beginPath(); c.ellipse(0, -20, 55, 65, 0, 0, Math.PI * 2); c.fillStyle = A.body; c.fill(); c.lineWidth = 4; c.strokeStyle = D.INK; c.stroke(); c.beginPath(); c.ellipse(0, -16, 38, 47, 0, 0, Math.PI * 2); c.fillStyle = A.inner; c.fill(); },
      c => { c.font = '900 110px Nunito'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#FF8A3D'; c.fillText('4', 0, -20); },
    ];
    items.forEach((title, i) => {
      if (i + 1 > n) return;
      const s0 = sc.segs.find(s => s.recap === i + 1);
      D.card(ctx, 205 + i * 290, 330, 250, 280, clamp((t - s0.start) / 0.5), title, icons[i]);
    });
    D.bigWord(ctx, 'We learned!', 640, 110, 70, lt / 1.2, t, { fill: 'rainbow' });
  },
  outro(ctx, t, lt) {
    D.drawOwl(ctx, 420, 380, 1.1, t, { talk: talking(t), wave: 1 });
    animal(ctx, 900, 400, 0.75, t, { trunkUp: 0.6 + 0.4 * Math.sin(t * 3) });
    D.bigWord(ctx, 'Bye-bye!', 640, 110, 90, (lt - 3) / 1.2, t, { fill: 'rainbow' });
  },
};

// ---------- Frame ----------
function drawFrame(ctx, t) {
  const sc = sceneAt(t), seg = segAt(sc, t), lt = t - sc.start;
  const [z, cx, cy] = camera(t);
  ctx.save();
  ctx.translate(W / 2, H / 2); ctx.scale(z, z); ctx.translate(-cx, -cy);
  D.drawSavanna(ctx, t);
  (SCENES[sc.scene] || SCENES.intro)(ctx, t, lt, sc, seg);
  ctx.restore();
  // Caption shows the line currently being spoken (and lingers during its pause).
  if (seg.words?.length) D.caption(ctx, seg.words, t);
  // Soft fade-through-white between scenes; fade in/out at the ends.
  const sinceCut = lt, untilEnd = duration - t;
  const a = Math.max(sc === timeline.scenes[0] ? 1 - t / 0.8 : 1 - sinceCut / 0.35, 1 - untilEnd / 0.8, 0);
  if (a > 0) { ctx.fillStyle = `rgba(255,255,255,${clamp(a)})`; ctx.fillRect(0, 0, W, H); }
}

// ---------- Encode ----------
async function main() {
  const width = Math.round(W * scale), height = Math.round(H * scale);
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  const render = t => { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, width, height); ctx.scale(scale, scale); drawFrame(ctx, t); };

  if (flag('--stills')) {
    const dir = path.join(outDir, 'stills'); fs.mkdirSync(dir, { recursive: true });
    for (const sc of timeline.scenes) {
      const t = Math.min(sc.end - 0.1, sc.start + Math.min(4, (sc.end - sc.start) * 0.6));
      render(t); fs.writeFileSync(path.join(dir, `${String(timeline.scenes.indexOf(sc)).padStart(2, '0')}-${sc.scene}.png`), canvas.toBuffer('image/png'));
    }
    console.log(`Stills: ${dir}`); return;
  }

  const silent = path.join(outDir, '_video.mp4');
  const child = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pixel_format', 'rgba', '-video_size', `${width}x${height}`, '-framerate', String(fps), '-i', 'pipe:0', '-an', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', silent], { stdio: ['pipe', 'ignore', 'inherit'] });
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
  const suffix = timeline.estimated ? '-silent-preview' : '';
  const final = path.join(outDir, `${ep.id}${suffix}.mp4`);
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', silent, '-i', audio, '-c:v', 'copy', '-c:a', 'copy', '-shortest', '-movflags', '+faststart', final]);
  fs.rmSync(silent); fs.rmSync(audio);

  // Upload helpers: captions file and a description with credits.
  const vtt = ['WEBVTT', ''];
  const stamp = s => new Date(s * 1000).toISOString().slice(11, 23);
  timeline.segs.filter(s => s.say && s.start < duration).forEach(s => vtt.push(`${stamp(s.start)} --> ${stamp(Math.min(s.speechEnd + 0.3, duration))}`, s.say, ''));
  fs.writeFileSync(path.join(outDir, `${ep.id}.vtt`), vtt.join('\n'));
  const desc = [ep.title, '', ...(ep.recap_items || []).map(r => `• ${r}`), '', 'Music: ' + (ep.music?.credit || 'none'), ''].join('\n');
  fs.writeFileSync(path.join(outDir, 'description.txt'), desc);
  console.log(`Done: ${final} (${duration.toFixed(1)}s)`);
}
main().catch(e => { console.error(e.message); process.exit(1); });
