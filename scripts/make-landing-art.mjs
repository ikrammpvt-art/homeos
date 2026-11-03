// Draws the landing page artwork: a double helix built from homeopathic sugar globules.
// Run: node scripts/make-landing-art.mjs   (writes public/home/art/*.svg)
import { mkdirSync, writeFileSync } from 'node:fs';

const OUT = new URL('../public/home/art/', import.meta.url);
mkdirSync(OUT, { recursive: true });

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const hex = (c) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
const shade = (c, k) => c.map((v) => Math.max(0, Math.min(255, Math.round(v * k))));

// Shared sphere gradients: a colour ramp (steps) times depth bands.
function gradients(id, from, to, steps, bands) {
  const defs = [];
  for (let s = 0; s < steps; s++) {
    const base = mix(from, to, steps === 1 ? 0 : s / (steps - 1));
    for (let b = 0; b < bands; b++) {
      const depth = 0.78 + 0.22 * (b / (bands - 1));
      const mid = shade(base, depth);
      defs.push(
        `<radialGradient id="${id}${s}_${b}" cx="0.38" cy="0.34" r="0.7">` +
          `<stop offset="0" stop-color="${hex(mix(mid, [255, 255, 255], 0.75))}"/>` +
          `<stop offset="0.45" stop-color="${hex(mid)}"/>` +
          `<stop offset="1" stop-color="${hex(shade(mid, 0.72))}"/>` +
          `</radialGradient>`,
      );
    }
  }
  return defs.join('');
}

function helix({ name, width, height, turns, radius, tube, samples, perSample, from, to, rungs, tilt, seed, size }) {
  const rand = rng(seed);
  const steps = 7;
  const bands = 4;
  const balls = [];
  const cx = width / 2;
  const top = height * 0.06;
  const span = height * 0.88;

  const push = (x, y, z, colourT) => {
    const persp = 0.82 + 0.18 * ((z + 1) / 2);
    balls.push({ x, y, z, r: size * persp * (0.8 + rand() * 0.4), s: Math.round(colourT * (steps - 1)) });
  };

  for (let strand = 0; strand < 2; strand++) {
    for (let i = 0; i < samples; i++) {
      const t = i / (samples - 1);
      const a = t * turns * Math.PI * 2 + strand * Math.PI;
      const x0 = cx + Math.cos(a) * radius;
      const z0 = Math.sin(a);
      const y0 = top + t * span;
      const colourT = strand === 0 ? t : 1 - t;
      for (let k = 0; k < perSample; k++) {
        const ang = rand() * Math.PI * 2;
        const rr = Math.sqrt(rand()) * tube;
        push(x0 + Math.cos(ang) * rr, y0 + Math.sin(ang) * rr * 0.9, z0 + Math.sin(ang) * 0.25, colourT);
      }
    }
  }

  if (rungs) {
    const count = Math.round(turns * 10);
    for (let j = 1; j < count; j++) {
      const t = j / count;
      const a = t * turns * Math.PI * 2;
      const y = top + t * span;
      for (let k = 1; k < 9; k++) {
        const u = k / 9;
        const x = cx + Math.cos(a) * radius * (1 - 2 * u);
        const z = Math.sin(a) * (1 - 2 * u);
        push(x + (rand() - 0.5) * tube * 0.5, y + (rand() - 0.5) * tube * 0.5, z, 0.5);
      }
    }
  }

  balls.sort((p, q) => p.z - q.z);
  const circles = balls
    .map((b) => {
      const band = Math.min(bands - 1, Math.max(0, Math.round(((b.z + 1) / 2) * (bands - 1))));
      return `<circle cx="${b.x.toFixed(1)}" cy="${b.y.toFixed(1)}" r="${b.r.toFixed(1)}" fill="url(#${name}${b.s}_${band})"/>`;
    })
    .join('');

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">` +
    `<defs>${gradients(name, from, to, steps, bands)}</defs>` +
    `<g transform="rotate(${tilt} ${cx} ${height / 2})">${circles}</g></svg>`;
  writeFileSync(new URL(`${name}.svg`, OUT), svg);
  console.log(`${name}.svg: ${balls.length} globules, ${(svg.length / 1024).toFixed(0)} KB`);
}

// Accent: white porcelain double helix with rungs, laid diagonally.
helix({
  name: 'helix-white', width: 760, height: 900, turns: 1.5, radius: 90, tube: 22,
  samples: 170, perSample: 5, from: [236, 236, 234], to: [214, 214, 212],
  rungs: true, tilt: 32, seed: 21, size: 9,
});

// App-style icon: a glass globule vial with a teal label on a dark tile.
function vialIcon({ name, seed }) {
  const rand = rng(seed);
  const cx = 512;
  const body = { x: 426, y: 356, w: 172, h: 446, r: 30 };
  const label = { y: 482, h: 236 };
  const cap = { x: 430, y: 212, w: 164, h: 118 };
  const band = { x: 428, y: 328, w: 168, h: 30 };

  // Globules packed in two depth layers inside the glass.
  const balls = [];
  for (let layer = 0; layer < 2; layer++) {
    const r = layer ? 14 : 12;
    const dy = r * 1.74;
    for (let row = 0, y = body.y + 26 + layer * 9; y < body.y + body.h - 8; row++, y += dy) {
      for (let x = body.x + 8 + (row % 2) * r + layer * 7; x < body.x + body.w; x += r * 2) {
        balls.push({ x: x + (rand() - 0.5) * 4, y: y + (rand() - 0.5) * 4, r: r * (0.88 + rand() * 0.2), front: layer });
      }
    }
  }
  balls.sort((p, q) => p.front - q.front);
  const globules = balls
    .map((b) => `<circle cx="${b.x.toFixed(1)}" cy="${b.y.toFixed(1)}" r="${b.r.toFixed(1)}" fill="url(#${b.front ? 'gFront' : 'gBack'})"/>`)
    .join('');

  // Cap ribs: evenly spaced around the cylinder, so they crowd at the edges.
  const ribs = [];
  const ribCount = 26;
  for (let i = 1; i < ribCount; i++) {
    const a = -Math.PI / 2 + (i / ribCount) * Math.PI;
    const x = cx + Math.sin(a) * (cap.w / 2);
    const o = (0.1 + 0.16 * Math.cos(a)).toFixed(2);
    ribs.push(`<rect x="${(x - 1).toFixed(1)}" y="${cap.y + 10}" width="2" height="${cap.h - 14}" fill="#000" opacity="${o}"/>`);
    ribs.push(`<rect x="${(x + 1.4).toFixed(1)}" y="${cap.y + 10}" width="1.4" height="${cap.h - 14}" fill="#fff" opacity="${(+o * 2).toFixed(2)}"/>`);
  }

  const bodyPath = `M${body.x} ${body.y}H${body.x + body.w}V${body.y + body.h - body.r}` +
    `Q${body.x + body.w} ${body.y + body.h} ${body.x + body.w - body.r} ${body.y + body.h}` +
    `H${body.x + body.r}Q${body.x} ${body.y + body.h} ${body.x} ${body.y + body.h - body.r}Z`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
<defs>
  <clipPath id="tile"><rect x="112" y="112" width="800" height="800" rx="196"/></clipPath>
  <clipPath id="glass"><path d="${bodyPath}"/></clipPath>
  <linearGradient id="rim" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset=".5" stop-color="#fff" stop-opacity=".05"/><stop offset="1" stop-color="#fff" stop-opacity=".12"/>
  </linearGradient>
  <radialGradient id="glow" cx=".5" cy=".42" r=".55">
    <stop offset="0" stop-color="#fff" stop-opacity=".07"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="gFront" cx=".36" cy=".3" r=".75">
    <stop offset="0" stop-color="#ffffff"/><stop offset=".5" stop-color="#eceeed"/><stop offset="1" stop-color="#a9aeae"/>
  </radialGradient>
  <radialGradient id="gBack" cx=".36" cy=".3" r=".75">
    <stop offset="0" stop-color="#d9dcdc"/><stop offset=".55" stop-color="#b3b8b8"/><stop offset="1" stop-color="#6f7575"/>
  </radialGradient>
  <linearGradient id="glassTint" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#cfd8dc" stop-opacity=".35"/><stop offset=".5" stop-color="#cfd8dc" stop-opacity=".06"/><stop offset="1" stop-color="#cfd8dc" stop-opacity=".3"/>
  </linearGradient>
  <linearGradient id="shine" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#fff" stop-opacity=".75"/><stop offset=".05" stop-color="#fff" stop-opacity=".08"/>
    <stop offset=".13" stop-color="#fff" stop-opacity=".1"/><stop offset=".18" stop-color="#fff" stop-opacity=".78"/>
    <stop offset=".25" stop-color="#fff" stop-opacity=".14"/><stop offset=".33" stop-color="#fff" stop-opacity="0"/>
    <stop offset=".78" stop-color="#fff" stop-opacity="0"/><stop offset=".88" stop-color="#fff" stop-opacity=".3"/>
    <stop offset=".95" stop-color="#fff" stop-opacity=".06"/><stop offset="1" stop-color="#fff" stop-opacity=".55"/>
  </linearGradient>
  <linearGradient id="label" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#0a3431"/><stop offset=".14" stop-color="#1b6a64"/><stop offset=".36" stop-color="#2c8f87"/>
    <stop offset=".6" stop-color="#227a73"/><stop offset=".88" stop-color="#145752"/><stop offset="1" stop-color="#082d2a"/>
  </linearGradient>
  <linearGradient id="capShade" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#7c8085"/><stop offset=".1" stop-color="#cfd2d6"/><stop offset=".3" stop-color="#ffffff"/>
    <stop offset=".55" stop-color="#eef0f2"/><stop offset=".82" stop-color="#b9bdc2"/><stop offset="1" stop-color="#6e7277"/>
  </linearGradient>
  <linearGradient id="capTop" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#c9ccd0"/><stop offset=".35" stop-color="#ffffff"/><stop offset="1" stop-color="#a9adb2"/>
  </linearGradient>
  <linearGradient id="underCap" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#000" stop-opacity=".55"/><stop offset="1" stop-color="#000" stop-opacity="0"/>
  </linearGradient>
  <linearGradient id="labelEdge" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#000" stop-opacity=".35"/><stop offset=".06" stop-color="#000" stop-opacity="0"/>
    <stop offset=".94" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".35"/>
  </linearGradient>
  <filter id="tileShadow" x="-20%" y="-20%" width="140%" height="150%"><feGaussianBlur stdDeviation="22"/></filter>
  <filter id="soft" x="-50%" y="-200%" width="200%" height="500%"><feGaussianBlur stdDeviation="9"/></filter>
</defs>

<rect x="132" y="150" width="760" height="780" rx="196" fill="#000" opacity=".55" filter="url(#tileShadow)"/>
<g clip-path="url(#tile)">
  <rect x="112" y="112" width="400" height="400" fill="#141416"/>
  <rect x="512" y="112" width="400" height="400" fill="#2b2c2f"/>
  <rect x="112" y="512" width="400" height="400" fill="#222527"/>
  <rect x="512" y="512" width="400" height="400" fill="#111113"/>
  <rect x="112" y="112" width="800" height="800" fill="url(#glow)"/>
</g>
<rect x="113" y="113" width="798" height="798" rx="195" fill="none" stroke="url(#rim)" stroke-width="2.5"/>

<g transform="translate(512 518) scale(1.14) translate(-512 -507)">
<ellipse cx="${cx}" cy="${body.y + body.h + 6}" rx="118" ry="13" fill="#000" opacity=".7" filter="url(#soft)"/>

<path d="${bodyPath}" fill="url(#glassTint)"/>
<g clip-path="url(#glass)">
  ${globules}
  <rect x="${body.x}" y="${label.y}" width="${body.w}" height="${label.h}" fill="url(#label)"/>
  <rect x="${body.x}" y="${label.y}" width="${body.w}" height="${label.h}" fill="url(#labelEdge)"/>
  <rect x="${body.x}" y="${body.y}" width="${body.w}" height="34" fill="url(#underCap)"/>
  <path d="${bodyPath}" fill="url(#shine)"/>
  <ellipse cx="${cx}" cy="${body.y + body.h - 10}" rx="70" ry="7" fill="#fff" opacity=".22"/>
</g>
<path d="${bodyPath}" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width="2"/>

<rect x="${band.x}" y="${band.y}" width="${band.w}" height="${band.h}" rx="5" fill="url(#capShade)"/>
<rect x="${band.x}" y="${band.y + band.h - 4}" width="${band.w}" height="4" rx="2" fill="#000" opacity=".18"/>
<rect x="${cap.x}" y="${cap.y}" width="${cap.w}" height="${cap.h}" rx="12" fill="url(#capShade)"/>
${ribs.join('')}
<rect x="${cap.x}" y="${cap.y + cap.h - 3}" width="${cap.w}" height="3" fill="#000" opacity=".22"/>
<ellipse cx="${cx}" cy="${cap.y + 4}" rx="${cap.w / 2 - 6}" ry="7" fill="url(#capTop)"/>
</g>
</svg>`;
  writeFileSync(new URL(`${name}.svg`, OUT), svg);
  console.log(`${name}.svg: ${balls.length} globules, ${(svg.length / 1024).toFixed(0)} KB`);
}

vialIcon({ name: 'vial-icon', seed: 5 });
