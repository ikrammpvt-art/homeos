// Landing page: theme switch (shares homeos_theme with the app) and the phone menu.
const root = document.documentElement;
const themeBtn = document.querySelector('[data-theme-toggle]');
let theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
try {
  const saved = localStorage.getItem('homeos_theme');
  if (saved === 'light' || saved === 'dark') theme = saved;
} catch {}

function renderTheme() {
  root.classList.toggle('dark', theme === 'dark');
  if (!themeBtn) return;
  themeBtn.hidden = false;
  themeBtn.setAttribute('aria-pressed', String(theme === 'dark'));
  themeBtn.querySelector('.sr-only').textContent = theme === 'dark' ? 'Use light theme' : 'Use dark theme';
}

themeBtn?.addEventListener('click', () => {
  theme = theme === 'dark' ? 'light' : 'dark';
  renderTheme();
  try { localStorage.setItem('homeos_theme', theme); } catch {}
});
renderTheme();

const menuBtn = document.querySelector('[data-menu]');
const nav = document.getElementById('site-nav');
function setMenu(open) {
  nav.classList.toggle('open', open);
  menuBtn.setAttribute('aria-expanded', String(open));
}
menuBtn?.addEventListener('click', () => setMenu(menuBtn.getAttribute('aria-expanded') !== 'true'));
nav?.addEventListener('click', (e) => { if (e.target.closest('a')) setMenu(false); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && menuBtn?.getAttribute('aria-expanded') === 'true') { setMenu(false); menuBtn.focus(); }
});

// Someone with a saved HomeOS login sees "Open HomeOS" instead of "Sign in" (the button goes straight in).
try {
  const signedIn = Object.keys(localStorage).some((k) => /^sb-.+-auth-token$/.test(k) && localStorage.getItem(k));
  if (signedIn) {
    document.querySelectorAll('a[href="/?signin"]').forEach((a) => {
      for (const node of a.childNodes) {
        if (node.nodeType === 3 && node.textContent.trim() === 'Sign in') node.textContent = node.textContent.replace('Sign in', 'Open HomeOS');
      }
    });
  }
} catch {}

// Smooth wheel scrolling (Lenis, vendored in /home/vendor). Touch keeps the phone's own scrolling.
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let lenis = null;
if (window.Lenis && !reduceMotion.matches) {
  lenis = new window.Lenis({ lerp: 0.085, wheelMultiplier: 0.9, anchors: { offset: -69 } });
  const raf = (t) => { lenis.raf(t); requestAnimationFrame(raf); };
  requestAnimationFrame(raf);
}

// Hero: the glass tile breaks into shards and frees the bottle as the visitor scrolls.
// Shards are pre-cut sprites (art/shards-*.webp, map in art/shards.json) drawn on two canvases:
// one behind the bottle and one in front, so pieces can fly past the viewer.
const shatterRoot = document.querySelector('[data-shatter]');
if (shatterRoot && !reduceMotion.matches) initShatter(shatterRoot);

async function initShatter(root) {
  const scene = root.querySelector('[data-scene]');
  const tileImg = root.querySelector('.tile-img');
  const back = root.querySelector('[data-canvas-back]');
  const front = root.querySelector('[data-canvas-front]');
  const bottle = root.querySelector('[data-bottle]');
  const bottleShadow = bottle.querySelector('.bottle-shadow');
  const glow = root.querySelector('[data-glow]');
  const floor = root.querySelector('[data-floor]');
  const hint = root.querySelector('[data-hint]');
  const reveal = root.querySelectorAll('[data-reveal]');

  const load = (src) => new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = src; });
  // Day mode uses clear glass, night mode the original dark glass (same shard layout in both sheets).
  const isDark = () => document.documentElement.classList.contains('dark');
  let map, darkSheet, clearSheet, lightSheet;
  try {
    [map, darkSheet, clearSheet, lightSheet] = await Promise.all([
      fetch('/home/art/shards.json').then((r) => r.json()), load('/home/art/shards-dark.webp'),
      load('/home/art/shards-clear.webp'), load('/home/art/shards-light.webp'),
    ]);
  } catch { return; } // the static finished state stays on screen
  const setTile = () => { tileImg.src = isDark() ? '/home/art/glass.webp' : '/home/art/glass-clear.webp'; };
  setTile();
  new MutationObserver(setTile).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  root.classList.add('is-animated');

  let seed = 7;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const span = (p, a, b) => clamp((p - a) / (b - a));
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);
  const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const [TW, TH] = map.tile;
  const [IX, IY] = map.impact;

  const shards = map.shards.map(([ax, ay, w, h, x0, y0, cx, cy]) => {
    const dist = Math.hypot(cx - IX, cy - IY) / Math.hypot(TW, TH);
    const ang = Math.atan2(cy - IY, cx - IX) + (rnd() - 0.5) * 0.6;
    const role = rnd();
    return {
      ax, ay, w, h, x0, y0, cx, cy, ang,
      // frame: settles around the screen edge; floor: drops and lies at the bottom;
      // nearCamera: rushes past the viewer; the rest fade out on the way.
      frame: role < 0.36, floor: role >= 0.36 && role < 0.74, nearCamera: role > 0.86,
      delay: Math.min(0.3, dist * 0.5) + rnd() * 0.05,
      crack: 3 + rnd() * 5, crackRot: (rnd() - 0.5) * 2.2,
      rx: 0.84 + rnd() * 0.26, ry: 0.74 + rnd() * 0.3,
      spin: (rnd() - 0.5) * 260, flip: 0.6 + rnd() * 1.6,
      size: 0.38 + rnd() * 0.34, phase: rnd() * Math.PI * 2,
      fx: (rnd() * 2 - 1), fy: rnd(), fs: 0.42 + rnd() * 0.3, flat: 0.32 + rnd() * 0.22,
      kick: 0.12 + rnd() * 0.16, rest: (rnd() - 0.5) * 50,
    };
  });

  let vw = 0, vh = 0, dpr = 1, tile = 0, top = 0, range = 1, cxs = 0, cys = 0;
  const ctxB = back.getContext('2d'), ctxF = front.getContext('2d');
  function measure() {
    const stage = back.getBoundingClientRect();
    vw = stage.width; vh = stage.height;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    for (const c of [back, front]) { c.width = Math.round(vw * dpr); c.height = Math.round(vh * dpr); }
    const t = scene.getBoundingClientRect();
    tile = t.width; cxs = t.left - stage.left + t.width / 2; cys = t.top - stage.top + t.height / 2;
    const r = root.getBoundingClientRect();
    top = r.top + window.scrollY - 69; range = Math.max(1, r.height - vh);
  }

  let shown = 0; // smoothed progress, eased toward the scroll position each frame
  let last = performance.now();

  function frame(now) {
    const dt = Math.min(64, now - last); last = now;
    const target = clamp((window.scrollY - top) / range);
    shown += (target - shown) * (1 - Math.exp(-dt / (lenis ? 70 : 110)));
    if (Math.abs(target - shown) < 0.0004) shown = target;
    const p = shown;

    const pre = easeInOut(span(p, 0.03, 0.14));   // glass tightens before it gives
    const shake = Math.pow(span(p, 0.02, 0.15), 1.6) * (1 - span(p, 0.17, 0.22)); // bottle rattles, harder and harder
    const crack = easeOut(span(p, 0.13, 0.2));     // hairline gaps open
    const blast = span(p, 0.19, 0.68);             // pieces fly
    const frost = easeInOut(span(p, 0.34, 0.66));  // dark glass turns to frosted glass
    const calm = easeOut(span(p, 0.5, 0.8));       // content arrives
    const settled = p > 0.62;
    const k = tile / TW;

    hint.style.opacity = String(1 - span(p, 0, 0.05));
    glow.style.opacity = String(Math.sin(Math.PI * span(p, 0.13, 0.3)) * 0.9);
    glow.style.transform = `translate(${(IX - TW / 2) * k}px, ${(IY - TH / 2) * k}px) scale(${0.6 + span(p, 0.13, 0.3)})`;

    const broken = p >= 0.13;
    tileImg.style.opacity = broken ? '0' : '1';
    // fast rattle: two mixed frequencies so it never looks like a clean wobble
    const w = now / 1000;
    const shx = (Math.sin(w * 71) + 0.6 * Math.sin(w * 113 + 1.3)) * 7 * shake;
    const shy = (Math.cos(w * 83) + 0.5 * Math.sin(w * 131)) * 4 * shake;
    const shr = Math.sin(w * 97 + 0.7) * 1.8 * shake;
    scene.style.transform = `translate(${(shx * 0.45).toFixed(2)}px, ${(shy * 0.45).toFixed(2)}px) scale(${1 - 0.025 * pre}) rotate(${(-0.6 * pre + shr * 0.3).toFixed(3)}deg)`;
    floor.style.opacity = String(easeOut(span(p, 0.42, 0.75)));

    for (const ctx of [ctxB, ctxF]) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height); }
    if (broken) {
      const glass = isDark() ? darkSheet : clearSheet;
      for (const s of shards) {
        const t = easeInOut(span(blast, s.delay, Math.min(1, s.delay + 0.62)));
        const hx = (s.cx - TW / 2) * k, hy = (s.cy - TH / 2) * k;          // home, from tile centre
        const dirx = Math.cos(s.ang), diry = Math.sin(s.ang);
        // tiny separation while cracking
        let x = hx + dirx * s.crack * crack, y = hy + diry * s.crack * crack;
        let rot = s.crackRot * crack * Math.PI / 180;
        let scale = 1, alpha = 1;
        let sy = 1;
        if (t > 0 && s.floor) {
          // thrown up and out, then gravity pulls it down to lie flat near the bottom edge
          const tx = vw / 2 + s.fx * (vw / 2 - 30) - cxs, ty = vh - 14 - s.fy * vh * 0.08 - cys;
          const xt = easeOut(t), yt = t * t;
          x += (tx - x) * xt;
          y += (ty - y) * yt - Math.sin(Math.PI * Math.min(1, t * 1.25)) * vh * s.kick;
          rot += ((s.spin * 0.6 + s.rest) * t) * Math.PI / 180;
          scale = 1 + (s.fs - 1) * t;
          sy = 1 - (1 - s.flat) * easeInOut(span(t, 0.55, 1)); // tips over and lies flat
        } else if (t > 0) {
          const far = s.frame ? 1 : 1.5;
          const gx = dirx * s.rx * (vw / 2) * far - (cxs - vw / 2), gy = diry * s.ry * (vh / 2) * far - (cys - vh / 2);
          x += (gx - x) * t; y += (gy - y) * t;
          rot += (s.spin * t) * Math.PI / 180;
          if (s.nearCamera) { scale = 1 + 1.6 * t; alpha = 1 - easeOut(span(t, 0.35, 1)); }
          else if (s.frame) { scale = 1 + (s.size - 1) * t; }
          else { scale = 1 + (0.7 - 1) * t; alpha = 1 - easeOut(span(t, 0.4, 1)); }
          if (settled && s.frame) {
            x += Math.sin(w * 0.45 + s.phase) * 9; y += Math.cos(w * 0.38 + s.phase) * 7;
            rot += Math.sin(w * 0.3 + s.phase) * 0.06;
          }
        } else if (shake > 0) {
          x += shx * 0.45; y += shy * 0.45;
        }
        if (alpha <= 0.01) continue;
        // a slow flip around one axis reads as 3D tumbling; the edge-on moment catches the light
        const flip = s.floor ? 1 - 0.5 * Math.sin(Math.PI * t) : Math.cos(t * Math.PI * s.flip);
        const sx = scale * (0.25 + 0.75 * Math.abs(flip));
        const syv = scale * sy;
        const ctx = s.nearCamera && t > 0.05 ? ctxF : ctxB;
        const cx = (cxs + x) * dpr, cy = (cys + y) * dpr;
        const c = Math.cos(rot), sn = Math.sin(rot);
        ctx.setTransform(c * sx * dpr * k, sn * sx * dpr * k, -sn * syv * dpr * k, c * syv * dpr * k, cx, cy);
        const ox = s.x0 - s.cx, oy = s.y0 - s.cy;
        ctx.globalAlpha = alpha * (1 - frost * 0.7);
        if (ctx.globalAlpha > 0.01) ctx.drawImage(glass, s.ax, s.ay, s.w, s.h, ox, oy, s.w, s.h);
        const glint = s.floor && t >= 1 ? 0.25 + 0.25 * Math.sin(w * 1.6 + s.phase) : 1 - Math.abs(flip);
        ctx.globalAlpha = alpha * Math.min(1, frost + glint * 0.5 * (t > 0 ? 1 : 0));
        if (ctx.globalAlpha > 0.01) ctx.drawImage(lightSheet, s.ax, s.ay, s.w, s.h, ox, oy, s.w, s.h);
      }
      ctxB.globalAlpha = ctxF.globalAlpha = 1;
    }

    const pop = Math.sin(Math.PI * easeInOut(span(p, 0.17, 0.72)));
    const lift = easeOut(span(p, 0.19, 0.4)) * (1 - calm);
    bottle.style.transform = `translate3d(${shx.toFixed(2)}px, ${(shy - vh * 0.06 * lift - 18 * pop + vh * 0.012 * calm).toFixed(2)}px, 0) rotate(${(shr - 5 * pop).toFixed(3)}deg) scale(${(1 + 0.2 * pop - 0.06 * calm).toFixed(4)})`;
    bottleShadow.style.opacity = String(calm);
    for (const el of reveal) {
      el.style.opacity = String(calm);
      el.style.transform = `translateY(${((1 - calm) * 20).toFixed(2)}px)`;
    }
    root.classList.toggle('is-settled', settled);
    if (visible) requestAnimationFrame(frame); else running = false;
  }

  let visible = true, running = false;
  const start = () => { if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); } };
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) start(); }).observe(root);
  window.addEventListener('resize', measure);
  measure();
  shown = clamp((window.scrollY - top) / range);
  start();
  reduceMotion.addEventListener('change', (e) => { if (e.matches) location.reload(); });
}

// Product tour: the sample screen follows the step in the middle of the screen.
// On narrow screens each sample screen moves under its own step instead.
const tour = document.querySelector('.tour');
if (tour) {
  const steps = [...tour.querySelectorAll('.tour-step')];
  const screens = [...tour.querySelectorAll('.tour-screen')];
  const stage = tour.querySelector('.tour-stage');
  const narrow = window.matchMedia('(max-width: 960px)');
  const place = () => {
    screens.forEach((sc, i) => { if (narrow.matches) steps[i].append(sc); else stage.insertBefore(sc, stage.querySelector('.sample')); });
  };
  place();
  narrow.addEventListener('change', place);
  const show = (i) => {
    steps.forEach((s, j) => s.classList.toggle('is-active', i === j));
    if (!narrow.matches) screens.forEach((s, j) => s.classList.toggle('is-active', i === j));
  };
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) show(steps.indexOf(e.target));
  }, { rootMargin: '-45% 0px -45% 0px' });
  steps.forEach((s) => io.observe(s));
}
