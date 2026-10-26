// Error reporting, utilities and noise.
'use strict';
/* ============================================================
   Error reporting: a small non-blocking toast, and a friendly full-page message when the game can't start at all
   ============================================================ */
function showFatal(title, detail) {
  const d = document.createElement('div');
  d.setAttribute('role', 'alert');
  d.style.cssText = 'position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;padding:24px;background:#0d1826;color:#f2f6fa;font:16px/1.5 system-ui,sans-serif;text-align:center';
  const box = document.createElement('div'); box.style.maxWidth = '34em';
  const h = document.createElement('h1'); h.textContent = title; h.style.cssText = 'font-size:26px;margin:0 0 12px';
  const p = document.createElement('p'); p.textContent = detail;
  box.append(h, p); d.append(box); document.body.append(d);
}
let _toastAt = 0, _toastMsg = '';
function reportError(err, quiet) {
  const msg = String((err && err.message) || err || 'Unknown error').slice(0, 160);
  console.warn('[park-laps]', err);
  const now = Date.now();
  if (quiet || (msg === _toastMsg && now - _toastAt < 5000) || now - _toastAt < 1500) return;
  _toastAt = now; _toastMsg = msg;
  try {
    let el = document.getElementById('errToast');
    if (!el) {
      el = document.createElement('div'); el.id = 'errToast'; el.setAttribute('role', 'status');
      el.style.cssText = 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:99998;max-width:90vw;padding:8px 14px;border-radius:8px;background:rgba(120,24,24,.92);color:#fff;font:13px/1.4 system-ui,sans-serif;pointer-events:none;transition:opacity .3s';
      document.body.append(el);
    }
    el.textContent = 'Something went wrong (' + msg + '). The game keeps running; press Esc to pause or restart if it misbehaves.';
    el.style.opacity = '1'; clearTimeout(el._t); el._t = setTimeout(() => { el.style.opacity = '0'; }, 5000);
  } catch (e) {}
}
window.addEventListener('error', e => reportError(e.error || e.message));
window.addEventListener('unhandledrejection', e => reportError(e.reason));
if (typeof THREE === 'undefined') {
  showFatal('Southern Lakes Park Laps couldn’t start', 'The 3D engine failed to load. Check your internet connection and reload the page.');
  throw new Error('three.js did not load');
}
/* ============================================================
   Utilities & noise
   ============================================================ */
const TAU = Math.PI * 2;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const damp = (k, dt) => 1 - Math.exp(-k * dt);
function hash2(i, j, s) {
  let h = Math.imul(i | 0, 374761393) ^ Math.imul(j | 0, 668265263) ^ Math.imul((s | 0) + 1, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296;
}
function vnoise(x, y, s = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}
function fbm(x, y, o = 4, s = 0) { let t = 0, a = .5, f = 1, n = 0; for (let i = 0; i < o; i++) { t += a * vnoise(x * f, y * f, s + i * 17); n += a; a *= .5; f *= 2.03; } return t / n; }
function ridged(x, y, o = 5, s = 0) { let t = 0, a = .5, f = 1, n = 0; for (let i = 0; i < o; i++) { const v = 1 - Math.abs(vnoise(x * f, y * f, s + i * 31)); t += a * v * v; n += a; a *= .5; f *= 2.1; } return t / n; }
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const fmt = n => Math.round(n).toLocaleString('en-NZ');

