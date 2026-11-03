// Cuts the landing page glass tile into shards and packs them into two sprite sheets
// (dark glass, frosted glass, and clear glass for day mode) plus a JSON map that public/home/home.js draws on a canvas.
// Needs sharp, which is not a project dependency. Run once, for example:
//   SHARP=/tmp/imgtools/node_modules/sharp/lib/index.js node scripts/make-landing-shards.mjs
import { writeFileSync } from 'node:fs';

const sharp = (await import(process.env.SHARP || 'sharp')).default;
const ART = new URL('../public/home/art/', import.meta.url);
const W = 900, H = 919;                 // size of glass-shards.webp / glass-light.webp
const PAD = 4;                          // room for the bright rim

let seed = 23;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

// Radial fracture around an impact point, in tile percent. Outer cells are split
// into triangles now and then so the pieces are not all the same shape.
const IMPACT = [55, 33];
const COUNT = 10;
const RINGS = [0, 9, 20, 34, 52, 76, 140];
const angles = Array.from({ length: COUNT }, (_, i) => ((i + (rnd() - 0.5) * 0.75) / COUNT) * Math.PI * 2);
const ring = RINGS.map((r, k) => angles.map((a) => {
  const j = k === 0 ? 0 : 1 + (rnd() - 0.5) * 0.34;
  const aj = a + (k === 0 ? 0 : (rnd() - 0.5) * 0.12);
  return [IMPACT[0] + Math.cos(aj) * r * j, IMPACT[1] + Math.sin(aj) * r * j];
}));

const polys = [];
for (let k = 0; k < RINGS.length - 1; k++) {
  for (let i = 0; i < COUNT; i++) {
    const n = (i + 1) % COUNT;
    if (k === 0) { polys.push([IMPACT, ring[1][i], ring[1][n]]); continue; }
    const q = [ring[k][i], ring[k][n], ring[k + 1][n], ring[k + 1][i]];
    if (k >= 2 && rnd() < 0.45) {
      if (rnd() < 0.5) { polys.push([q[0], q[1], q[2]], [q[0], q[2], q[3]]); }
      else { polys.push([q[0], q[1], q[3]], [q[1], q[2], q[3]]); }
    } else polys.push(q);
  }
}

const dark = await sharp(new URL('glass-shards.webp', ART).pathname).ensureAlpha().raw().toBuffer();
const light = await sharp(new URL('glass-light.webp', ART).pathname).ensureAlpha().raw().toBuffer();

const pieces = [];
for (const poly of polys) {
  const pts = poly.map(([x, y]) => [Math.max(-2, Math.min(102, x)) / 100 * W, Math.max(-2, Math.min(102, y)) / 100 * H]);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.max(0, Math.floor(Math.min(...xs)) - PAD), y0 = Math.max(0, Math.floor(Math.min(...ys)) - PAD);
  const x1 = Math.min(W, Math.ceil(Math.max(...xs)) + PAD), y1 = Math.min(H, Math.ceil(Math.max(...ys)) + PAD);
  const w = x1 - x0, h = y1 - y0;
  if (w < 8 || h < 8) continue;
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${(x - x0).toFixed(1)} ${(y - y0).toFixed(1)}`).join(' ') + 'Z';
  const svg = (body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`);
  // Slightly inset fill so neighbouring shards show a hairline gap when they first separate.
  const mask = await sharp(svg(`<path d="${d}" fill="#fff" stroke="#000" stroke-width="1.1" stroke-linejoin="round"/>`)).extractChannel(0).raw().toBuffer();
  const rim = await sharp(svg(`<path d="${d}" fill="none" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/>`)).extractChannel(3).raw().toBuffer();

  const cut = (src, rimStrength, rimTint) => {
    const out = Buffer.alloc(w * h * 4);
    let visible = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const s = ((y + y0) * W + (x + x0)) * 4, o = (y * w + x) * 4, m = mask[y * w + x] / 255;
      const a = src[s + 3] * m;
      const r = (rim[y * w + x] / 255) * rimStrength * (src[s + 3] / 255);
      out[o] = Math.round(src[s] * (1 - r) + rimTint[0] * r);
      out[o + 1] = Math.round(src[s + 1] * (1 - r) + rimTint[1] * r);
      out[o + 2] = Math.round(src[s + 2] * (1 - r) + rimTint[2] * r);
      out[o + 3] = Math.round(Math.max(a, r * 255 * m));
      if (a > 40) visible++;
    }
    return { out, visible };
  };
  const D = cut(dark, 0.75, [214, 246, 250]);
  if (D.visible < 160) continue; // corner cells outside the rounded tile
  const L = cut(light, 0.9, [255, 255, 255]);
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  pieces.push({ x0, y0, w, h, cx, cy, dark: D.out, light: L.out });
}

// Shelf packing into one sheet.
const SHEET = 2048;
pieces.sort((a, b) => b.h - a.h);
let px = 0, py = 0, shelf = 0;
for (const p of pieces) {
  if (px + p.w > SHEET) { px = 0; py += shelf + 2; shelf = 0; }
  p.ax = px; p.ay = py; px += p.w + 2; shelf = Math.max(shelf, p.h);
}
const SH = py + shelf;
for (const kind of ['dark', 'light']) {
  const composites = pieces.map((p) => ({ input: p[kind], raw: { width: p.w, height: p.h, channels: 4 }, left: p.ax, top: p.ay }));
  await sharp({ create: { width: SHEET, height: SH, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(composites).webp({ quality: 82, alphaQuality: 90, effort: 6 }).toFile(new URL(`shards-${kind}.webp`, ART).pathname);
}
const map = {
  tile: [W, H], impact: [IMPACT[0] / 100 * W, IMPACT[1] / 100 * H], sheet: [SHEET, SH],
  shards: pieces.map((p) => [p.ax, p.ay, p.w, p.h, p.x0, p.y0, Math.round(p.cx), Math.round(p.cy)]),
};
writeFileSync(new URL('shards.json', ART), JSON.stringify(map));
console.log(`${pieces.length} shards, sheet ${SHEET}x${SH}`);

// Clear glass for day mode: the dark body of the glass becomes nearly see-through,
// while rims, reflections and highlights keep their strength. Same layout as the dark sheet.
async function clearGlass(src, out) {
  const { data, info } = await sharp(new URL(src, ART).pathname).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const lum = (0.3 * r + 0.59 * g + 0.11 * b) / 255;
    const keep = Math.min(1, 0.07 + Math.pow(lum, 1.35) * 1.9);   // how much of the pixel stays visible
    // dark areas take a faint cool tint instead of near-black; bright areas keep their own colour
    const lift = 1 - Math.min(1, lum * 1.6);
    data[i] = Math.round(r + (150 - r) * lift);
    data[i + 1] = Math.round(g + (178 - g) * lift);
    data[i + 2] = Math.round(b + (186 - b) * lift);
    data[i + 3] = Math.round(data[i + 3] * keep);
  }
  await sharp(data, { raw: info }).webp({ quality: 84, alphaQuality: 92, effort: 6 }).toFile(new URL(out, ART).pathname);
}
await clearGlass('glass-shards.webp', 'glass-clear.webp');
await clearGlass('shards-dark.webp', 'shards-clear.webp');
console.log('clear glass written');
