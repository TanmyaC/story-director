// Drawing kit: calm, rounded, high-contrast shapes for 2-5 year olds.
// All coordinates are in a 1280x720 design space.
export const W = 1280, H = 720;
export const INK = '#3B2F2A';

export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const ease = u => { u = clamp(u); return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2; };
export const outBack = u => { u = clamp(u); const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2); };
export const lerp = (a, b, u) => a + (b - a) * u;

function ell(ctx, x, y, rx, ry, fill, rot = 0, stroke = INK, lw = 4) {
  ctx.beginPath(); ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.lineWidth = lw; ctx.strokeStyle = stroke; ctx.stroke(); }
}
function rrect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

// ---------- Background ----------
export function drawSavanna(ctx, t) {
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#9ED8F5'); sky.addColorStop(0.6, '#D6F0FA'); sky.addColorStop(1, '#F4FBEA');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
  // Sun with slow-turning rays.
  ctx.save(); ctx.translate(1110, 105); ctx.rotate(t * 0.08);
  ctx.fillStyle = 'rgba(255, 214, 90, 0.45)';
  for (let i = 0; i < 12; i++) { ctx.rotate(Math.PI / 6); ctx.beginPath(); ctx.moveTo(62, -9); ctx.lineTo(96, 0); ctx.lineTo(62, 9); ctx.fill(); }
  ctx.restore();
  ell(ctx, 1110, 105, 55, 55, '#FFD45A', 0, '#F2B33D', 4);
  // Clouds drift very slowly.
  for (const [x0, y, s] of [[180, 110, 1], [620, 70, 0.8], [960, 190, 0.65]]) {
    const x = ((x0 + t * 6 * s) % (W + 300)) - 150;
    ctx.fillStyle = '#FFFFFF';
    for (const [dx, dy, r] of [[0, 0, 34], [36, -14, 40], [76, 0, 32], [38, 10, 34]]) { ctx.beginPath(); ctx.arc(x + dx * s, y + dy * s, r * s, 0, Math.PI * 2); ctx.fill(); }
  }
  // Rolling hills and ground.
  ctx.fillStyle = '#B9DD7E';
  ctx.beginPath(); ctx.moveTo(0, 470); ctx.bezierCurveTo(260, 400, 520, 440, 760, 455); ctx.bezierCurveTo(980, 470, 1140, 410, W, 440); ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.fill();
  ctx.fillStyle = '#9CCB5E';
  ctx.beginPath(); ctx.moveTo(0, 545); ctx.bezierCurveTo(300, 515, 700, 560, W, 525); ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.fill();
  drawTree(ctx, 1040, 455, 0.9, t);
  drawTree(ctx, 150, 470, 0.7, t);
  ctx.strokeStyle = '#7FB246'; ctx.lineWidth = 4; ctx.lineCap = 'round';
  for (let i = 0; i < 18; i++) {
    const gx = (i * 73 + 30) % W, gy = 590 + (i * 37) % 100, sway = Math.sin(t * 1.2 + i) * 3;
    for (const d of [-8, 0, 8]) { ctx.beginPath(); ctx.moveTo(gx + d, gy); ctx.quadraticCurveTo(gx + d * 1.4, gy - 10, gx + d * 1.8 + sway, gy - 20); ctx.stroke(); }
  }
}

export function drawTree(ctx, x, y, s, t) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  ctx.fillStyle = '#9A6B44'; ctx.strokeStyle = INK; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(-14, 0); ctx.lineTo(-8, -120); ctx.lineTo(8, -120); ctx.lineTo(14, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
  const sway = Math.sin(t * 0.6) * 2;
  ell(ctx, sway, -150, 120, 42, '#6DB24A');
  ell(ctx, -40 + sway, -175, 60, 28, '#7CC257', 0, null);
  return ctx.restore();
}

// ---------- Host: Ollie the Owl ----------
export function drawOwl(ctx, x, y, s, t, { talk = 0, wave = 0, earHand = false, look = 0 } = {}) {
  ctx.save(); ctx.translate(x, y + Math.sin(t * 2.2) * 4); ctx.scale(s, s);
  // Wings (left can wave or cup the ear).
  const waveRot = wave ? Math.sin(t * 7) * 0.45 * wave : 0;
  ctx.save(); ctx.translate(-78, -10); ctx.rotate(earHand ? -2.3 : -0.25 - waveRot - wave * 0.9);
  ell(ctx, 0, 45, 30, 58, '#9C6B45'); ctx.restore();
  ctx.save(); ctx.translate(78, -10); ctx.rotate(0.25); ell(ctx, 0, 45, 30, 58, '#9C6B45'); ctx.restore();
  // Body and belly.
  ell(ctx, 0, 0, 92, 108, '#B9835A');
  ell(ctx, 0, 30, 60, 68, '#F3DDB8', 0, null);
  ctx.strokeStyle = '#D9BE92'; ctx.lineWidth = 3;
  for (const [bx, by] of [[-22, 20], [0, 30], [22, 20], [-11, 50], [11, 50]]) { ctx.beginPath(); ctx.arc(bx, by, 8, 0.2, Math.PI - 0.2); ctx.stroke(); }
  // Ear tufts.
  ctx.fillStyle = '#9C6B45'; ctx.strokeStyle = INK; ctx.lineWidth = 4;
  for (const d of [-1, 1]) { ctx.beginPath(); ctx.moveTo(d * 40, -92); ctx.lineTo(d * 70, -132); ctx.lineTo(d * 74, -82); ctx.closePath(); ctx.fill(); ctx.stroke(); }
  // Eyes with a slow blink.
  const blink = (t % 4.3) < 0.13 ? 0.12 : 1;
  for (const d of [-1, 1]) {
    ell(ctx, d * 36, -44, 33, 33, '#FFFFFF');
    ell(ctx, d * 36 + look * 8, -42, 15, 15 * blink, INK, 0, null);
    if (blink > 0.5) ell(ctx, d * 36 + look * 8 + 5, -48, 5, 5, '#FFFFFF', 0, null);
  }
  ell(ctx, -60, -10, 12, 7, 'rgba(255,130,140,0.45)', 0, null);
  ell(ctx, 60, -10, 12, 7, 'rgba(255,130,140,0.45)', 0, null);
  // Beak opens with speech.
  const open = 4 + 12 * talk;
  ctx.fillStyle = '#F5A623'; ctx.strokeStyle = INK; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(-14, -16); ctx.lineTo(14, -16); ctx.lineTo(0, -2); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-10, -2 + open * 0.2); ctx.lineTo(10, -2 + open * 0.2); ctx.lineTo(0, 4 + open); ctx.closePath(); ctx.fill(); ctx.stroke();
  // Feet.
  for (const d of [-1, 1]) ell(ctx, d * 30, 108, 20, 9, '#F5A623');
  ctx.restore();
}

// ---------- Elephant ----------
// Faces right. Options animate the parts each fact talks about.
export function drawElephant(ctx, x, y, s, t, o = {}) {
  const c = { body: o.body || '#9FB1C6', shade: o.shade || '#7F93AB', inner: o.inner || '#F2B8C6' };
  const trunkUp = o.trunkUp ?? 0, flap = o.earFlap ?? 0, stomp = o.stomp ?? 0, walk = o.walk ?? 0;
  const bob = Math.sin(t * 2) * 3 + (o.dance ? Math.abs(Math.sin(t * 4)) * -18 : 0);
  ctx.save(); ctx.translate(x, y + bob); ctx.scale(s, s);
  // Legs; index 1..4 can be highlighted for counting. Order: back-far, front-far, back-near, front-near.
  const legs = [[-95, 0.85], [55, 0.85], [-60, 1], [90, 1]];
  legs.forEach(([lx, depth], i) => {
    const lift = stomp ? Math.max(0, Math.sin(t * 6 + i * Math.PI / 2)) * 16 * stomp : walk ? Math.max(0, Math.sin(t * 5 + i * 1.7)) * 10 : 0;
    const rank = [0, 2, 1, 3][i]; // count legs left to right
    const hl = o.highlight && o.highlight > rank;
    ctx.save(); ctx.translate(lx, 60 - lift);
    rrect(ctx, -26, 0, 52, 92, 22);
    ctx.fillStyle = depth < 1 ? c.shade : c.body; ctx.fill();
    ctx.lineWidth = hl ? 7 : 4; ctx.strokeStyle = hl ? '#FF8A3D' : INK; ctx.stroke();
    ctx.fillStyle = '#FFF6EA';
    for (const nx of [-12, 0, 12]) { ctx.beginPath(); ctx.arc(nx, 86, 6, Math.PI, 0); ctx.fill(); }
    ctx.restore();
  });
  // Tail.
  ctx.strokeStyle = INK; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-160, -10); ctx.quadraticCurveTo(-190, 20 + Math.sin(t * 3) * 10, -185, 50); ctx.stroke();
  // Body.
  ell(ctx, -20, 0, 160, 110, c.body);
  // Head.
  const hx = 120, hy = -55;
  // Trunk: a thick rounded curve from the face; trunkUp swings it high.
  const tipX = hx + lerp(70, 150, trunkUp), tipY = hy + lerp(170, -90, trunkUp);
  const ctrlX = hx + lerp(110, 170, trunkUp), ctrlY = hy + lerp(60, 30, trunkUp);
  for (const [lw, col] of [[48, INK], [40, c.body]]) {
    ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(hx + 55, hy + 30); ctx.quadraticCurveTo(ctrlX, ctrlY, tipX, tipY); ctx.stroke();
  }
  ell(ctx, tipX, tipY, 15, 12, c.shade, 0, INK, 3);
  // Ear sits behind the head and flaps by swinging out from its hinge.
  const earS = 1 - 0.3 * flap * (0.5 + 0.5 * Math.sin(t * 6));
  ctx.save(); ctx.translate(hx - 45, hy - 10); ctx.scale(earS, 1);
  ell(ctx, -66, 12, 82, 98, c.body); ell(ctx, -62, 16, 58, 74, c.inner, 0, null);
  ctx.restore();
  ell(ctx, hx, hy, 92, 86, c.body);
  // Eye, blink, cheek.
  const blink = ((t + 1.7) % 3.9) < 0.12 ? 0.15 : 1;
  ell(ctx, hx + 30, hy - 15, 13, 15 * blink, INK, 0, null);
  if (blink > 0.5) ell(ctx, hx + 35, hy - 21, 4.5, 4.5, '#FFFFFF', 0, null);
  ell(ctx, hx + 45, hy + 25, 16, 9, 'rgba(255,130,150,0.5)', 0, null);
  ctx.strokeStyle = INK; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(hx + 30, hy + 20, 14, 0.3, 1.3); ctx.stroke();
  ctx.restore();
  return { tipX: x + tipX * s, tipY: y + bob + tipY * s };
}

// ---------- Props ----------
export function drawCar(ctx, x, y, s) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  rrect(ctx, -70, -40, 140, 40, 14); ctx.fillStyle = '#FF6B6B'; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = INK; ctx.stroke();
  rrect(ctx, -38, -70, 76, 34, 14); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#CDEFFF'; rrect(ctx, -28, -62, 24, 22, 6); ctx.fill(); rrect(ctx, 4, -62, 24, 22, 6); ctx.fill();
  for (const wx of [-40, 40]) ell(ctx, wx, 0, 18, 18, '#555');
  ctx.restore();
}
export function drawDrops(ctx, x, y, t, k = 1) {
  ctx.fillStyle = '#5BC0F8';
  for (let i = 0; i < 14; i++) {
    const u = ((t * 0.9 + i / 14) % 1);
    const px = x + (i % 2 ? 1 : -1) * u * (60 + i * 6), py = y - 90 * Math.sin(u * Math.PI) * k + u * 60;
    ctx.globalAlpha = 1 - u; ctx.beginPath(); ctx.ellipse(px, py, 7, 10, 0, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}
export function drawWind(ctx, x, y, t) {
  ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    const off = ((t * 120 + i * 60) % 180);
    ctx.beginPath(); ctx.moveTo(x - off, y + i * 40); ctx.quadraticCurveTo(x - off - 30, y + i * 40 - 18, x - off - 70, y + i * 40); ctx.stroke();
  }
}
export function drawLeaf(ctx, x, y, r, rot, col = '#58A83B') {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  ctx.beginPath(); ctx.moveTo(0, -r); ctx.quadraticCurveTo(r * 0.8, 0, 0, r); ctx.quadraticCurveTo(-r * 0.8, 0, 0, -r);
  ctx.fillStyle = col; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.stroke(); ctx.restore();
}
export function drawFruit(ctx, x, y, kind) {
  if (kind === 'banana') {
    ctx.save(); ctx.translate(x, y); ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.fillStyle = '#FFD93D';
    ctx.beginPath(); ctx.arc(0, -20, 30, 0.3, 2.6); ctx.arc(0, -32, 34, 2.5, 0.35, true); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
  } else {
    ell(ctx, x, y, 22, 20, '#FF5C5C', 0, INK, 3);
    drawLeaf(ctx, x + 8, y - 24, 9, 0.8);
  }
}
export function drawHeart(ctx, x, y, r, col = '#FF7A9A') {
  ctx.save(); ctx.translate(x, y); ctx.beginPath();
  ctx.moveTo(0, r * 0.35); ctx.bezierCurveTo(-r, -r * 0.4, -r * 0.5, -r * 1.1, 0, -r * 0.45);
  ctx.bezierCurveTo(r * 0.5, -r * 1.1, r, -r * 0.4, 0, r * 0.35);
  ctx.fillStyle = col; ctx.fill(); ctx.restore();
}
export function drawNote(ctx, x, y, s, col) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.fillStyle = col; ctx.strokeStyle = col; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.ellipse(0, 0, 13, 10, -0.4, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.moveTo(11, -4); ctx.lineTo(11, -48); ctx.quadraticCurveTo(26, -40, 30, -26); ctx.stroke(); ctx.restore();
}
export function drawQuestion(ctx, x, y, s, t) {
  ctx.save(); ctx.translate(x, y + Math.sin(t * 2.5) * 8); ctx.rotate(Math.sin(t * 1.5) * 0.08); ctx.scale(s, s);
  ctx.font = '900 200px Nunito'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = 14; ctx.strokeStyle = '#FFFFFF'; ctx.strokeText('?', 0, 0); ctx.fillStyle = '#FF8A3D'; ctx.fillText('?', 0, 0);
  ctx.restore();
}
export function drawSoundRings(ctx, x, y, t) {
  ctx.lineWidth = 6; ctx.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    const u = (t * 0.8 + i / 3) % 1;
    ctx.strokeStyle = `rgba(255,138,61,${1 - u})`;
    ctx.beginPath(); ctx.arc(x, y, 40 + u * 140, -0.7, 0.7); ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y, 40 + u * 140, Math.PI - 0.7, Math.PI + 0.7); ctx.stroke();
  }
}

// ---------- Text ----------
export function bigWord(ctx, word, x, y, size, u, t, { fill = '#FF8A3D', stroke = '#FFFFFF' } = {}) {
  ctx.save(); ctx.font = `900 ${size}px Nunito`; ctx.textBaseline = 'middle';
  const letters = [...word];
  const widths = letters.map(l => ctx.measureText(l).width);
  let cx = x - widths.reduce((a, b) => a + b, 0) / 2;
  const colors = ['#FF8A3D', '#4BA3E3', '#58B947', '#E85D9E', '#F2B705', '#8A5CF6'];
  letters.forEach((l, i) => {
    const k = outBack(clamp(u * letters.length - i * 0.6, 0, 1));
    const wy = y + Math.sin(t * 3 + i * 0.6) * 5;
    ctx.save(); ctx.translate(cx + widths[i] / 2, wy); ctx.scale(k, k);
    ctx.lineWidth = size * 0.14; ctx.strokeStyle = stroke; ctx.lineJoin = 'round'; ctx.textAlign = 'center';
    ctx.strokeText(l, 0, 0); ctx.fillStyle = fill === 'rainbow' ? colors[i % colors.length] : fill; ctx.fillText(l, 0, 0);
    ctx.restore(); cx += widths[i];
  });
  ctx.restore();
}

export function label(ctx, text, x, y, size, u, color = '#4BA3E3') {
  const k = outBack(u); if (k <= 0) return;
  ctx.save(); ctx.translate(x, y); ctx.scale(k, k);
  ctx.font = `900 ${size}px Nunito`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const w = ctx.measureText(text).width + size;
  rrect(ctx, -w / 2, -size * 0.75, w, size * 1.5, size * 0.75); ctx.fillStyle = '#FFFFFF'; ctx.fill();
  ctx.lineWidth = 5; ctx.strokeStyle = color; ctx.stroke();
  ctx.fillStyle = color; ctx.fillText(text, 0, 2); ctx.restore();
}

// Read-along caption: current sentence, current word highlighted.
export function caption(ctx, words, t) {
  if (!words.length) return;
  ctx.save(); ctx.font = '800 34px Nunito'; ctx.textBaseline = 'middle';
  const space = ctx.measureText(' ').width;
  const widths = words.map(w => ctx.measureText(w.word).width);
  const total = widths.reduce((a, b) => a + b, 0) + space * (words.length - 1);
  const maxW = 1080;
  // Wrap into at most two lines.
  const lines = [[]]; let lw = 0;
  words.forEach((w, i) => {
    if (lw + widths[i] > maxW && lines[lines.length - 1].length) { lines.push([]); lw = 0; }
    lines[lines.length - 1].push(i); lw += widths[i] + space;
  });
  const lineH = 46, boxH = lines.length * lineH + 22;
  const boxW = Math.min(maxW, total) + 60;
  const by = 690 - boxH;
  rrect(ctx, W / 2 - boxW / 2, by, boxW, boxH, 24); ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.fill();
  lines.forEach((idxs, li) => {
    const lwid = idxs.reduce((a, i) => a + widths[i], 0) + space * (idxs.length - 1);
    let x = W / 2 - lwid / 2; const y = by + 11 + lineH * (li + 0.5);
    for (const i of idxs) {
      const w = words[i], active = t >= w.start && t < w.start + w.dur + 0.08;
      ctx.fillStyle = active ? '#FF6F1F' : t >= w.start ? '#3B2F2A' : '#8C7F78';
      ctx.fillText(w.word, x, y); x += widths[i] + space;
    }
  });
  ctx.restore();
}

export function card(ctx, x, y, w, h, u, title, icon) {
  const k = outBack(u); if (k <= 0) return;
  ctx.save(); ctx.translate(x, y); ctx.scale(k, k);
  rrect(ctx, -w / 2, -h / 2, w, h, 26); ctx.fillStyle = '#FFFFFF'; ctx.fill(); ctx.lineWidth = 5; ctx.strokeStyle = '#FFB347'; ctx.stroke();
  icon?.(ctx);
  ctx.font = '900 30px Nunito'; ctx.textAlign = 'center'; ctx.fillStyle = INK; ctx.fillText(title, 0, h / 2 - 26);
  ctx.restore();
}
