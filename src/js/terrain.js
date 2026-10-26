// Terrain functions (physics source of truth).
'use strict';
/* ============================================================
   Terrain functions (physics source of truth)
   ============================================================ */
let R = RESORTS.cardrona, W = 64, L = 930, finishZ = -920;
let kicks = [], rails = [], rollers = [];
let valleyY = 0, lakeY = 0, snowY = 0;

function coreH(z) {
  if (z > -L) return R.slope * z;
  return -R.slope * L + (z + L) * R.slope * .3;
}
function bank(ax) {
  if (ax <= 0) return 0;
  if (ax < 12) return .02 * ax * ax;
  return 2.88 + .3 * (ax - 12);
}
function baseH(x, z) {
  if (R.big) return bigBaseH(x, z);
  let b = coreH(z);
  for (const r of rollers) {
    if (r.fx !== undefined) continue;
    const d = r.z - z;
    if (d > 0 && d < r.len) { const s = Math.sin(Math.PI * d / r.wave); b += r.amp * s * s * Math.min(1, d / 8, (r.len - d) / 8); }
  }
  b += R.noise * fbm(x / 22, z / 22, 3, 5 + (R.seed || 0));
  if (R.natural) b += R.natural * fbm(x / 45, z / 45, 3, 77 + (R.seed || 0));
  const ax = Math.abs(x) - W / 2;
  if (ax > 0) b += bank(ax) + Math.min(1, ax / 10) * 1.2 * fbm(x / 9, z / 9, 2, 3);
  return b;
}
function kickProfile(k, d) {
  if (d < 0) return 0;
  if (k.shape === 'spine') { if (d >= 2 * k.Lr) return 0; const u = d < k.Lr ? d / k.Lr : (2 * k.Lr - d) / k.Lr; return k.H * u * u; }
  if (k.shape === 'stepup' && d >= k.Lr) {
    // a gap down to the snow, then a face up to a higher deck you land on, then the landing
    let e = d - k.Lr; if (e < k.G) return 0; e -= k.G;
    if (e < 3) { const u = e / 3; return k.H2 * u * u * (3 - 2 * u); } e -= 3;
    if (e < k.T) return k.H2; e -= k.T;
    return e >= k.Ll ? 0 : k.H2 * .5 * (1 + Math.cos(Math.PI * e / k.Ll));
  }
  if (d < k.Lr) { const u = d / k.Lr; return k.ramp === 'para' ? k.H * u * u : k.H * u * u * (3 - 2 * u); }
  const Ht = k.H - k.lipDrop;
  if (d < k.Lr + k.T) return Ht;
  const e = d - k.Lr - k.T; if (e >= k.Ll) return 0;
  return Ht * .5 * (1 + Math.cos(Math.PI * e / k.Ll));
}
// every feature has a start point (sx, sz) and a heading a; d runs down the feature, l across it
function prepFeature(k) {
  k.sx = k.sx ?? k.x; k.sz = k.sz ?? k.z; k.a = k.a || 0;
  k.fx = Math.sin(k.a); k.fz = -Math.cos(k.a); k.rx = Math.cos(k.a); k.rz = Math.sin(k.a);
  const hw = (k.w || 2) / 2 + (k.taper || 0) + 1, len = k.len || 0, xs = [], zs = [];
  for (const l of [-hw, hw]) for (const d of [-1, len + 1]) { xs.push(k.sx + k.rx * l + k.fx * d); zs.push(k.sz + k.rz * l + k.fz * d); }
  k.bx0 = Math.min(...xs); k.bx1 = Math.max(...xs); k.bz0 = Math.min(...zs); k.bz1 = Math.max(...zs);
  return k;
}
function kickH(k, x, z) {
  const dx = x - k.sx, dz = z - k.sz, d = dx * k.fx + dz * k.fz; if (d < 0 || d > k.len) return 0;
  if (k.style === 'pipe') return pipeH(k, d, dx * k.rx + dz * k.rz);
  const ax = Math.abs(dx * k.rx + dz * k.rz) - k.w / 2; if (ax >= k.taper) return 0;
  const lat = ax <= 0 ? 1 : 1 - smooth(0, k.taper, ax);
  return kickProfile(k, d) * lat;
}
function H(x, z) {
  let h = baseH(x, z);
  for (const k of kicks) if (x >= k.bx0 && x <= k.bx1 && z >= k.bz0 && z <= k.bz1) h += kickH(k, x, z);
  return h;
}
function surroundH(x, z) {
  const ax = Math.abs(x) - W / 2;
  let b = coreH(z);
  const zEnd = -(L + 90);
  if (z < zEnd) b -= R.bd.valleyDrop * smooth(zEnd, zEnd - 1400, z);
  let h = b + bank(ax) + Math.max(0, ax - 40) * R.bd.sideRise * .5;
  const far = smooth(24, 140, ax);
  h += far * fbm(x / 420, z / 420, 4, 11) * R.bd.relief;
  h += smooth(zEnd - 300, zEnd - 1100, z) * fbm(x / 600, z / 600, 3, 23) * R.bd.relief * .5;
  if (ax > 0) h += Math.min(1, ax / 10) * 1.2 * fbm(x / 9, z / 9, 2, 3) * (1 - far);
  // tuck under the fine course mesh
  const inZ = smooth(40, 30, z) * smooth(-(L + 70), -(L + 60), z);
  h -= 6 * (1 - smooth(20, 24, ax)) * inZ;
  return h;
}
function railRel(kind, len) {
  switch (kind) {
    case 'box': return [[0, .55], [len, .55]];
    case 'rail': return [[0, .65], [len, .65]];
    case 'down': return [[0, 1.25], [len, .4]];
    case 'kink': return [[0, .85], [len * .4, .85], [len * .7, .35], [len, .35]];
    case 'rainbow': { const a = []; for (let i = 0; i <= 10; i++) { const t = i / 10; a.push([t * len, .5 + .9 * Math.sin(Math.PI * t)]); } return a; }
  }
}
function makeRailData(f) {
  const rel = railRel(f.kind, f.len), r = prepFeature({ ...f, w: 1, len: f.len });
  r.pts = rel.map(([s, h]) => ({ s, y: baseH(r.sx + r.fx * s, r.sz + r.fz * s) + h }));
  r.box = f.kind === 'box';
  rails.push(r);
  const H0 = rel[0][1] - .05, Lr = clamp(H0 * 5, 2.5, 7), back = .35 + Lr;
  kicks.push(prepFeature({ t: 'kick', sx: r.sx - r.fx * back, sz: r.sz - r.fz * back, a: r.a, H: H0, Lr, T: 0, Ll: .5, w: 1.8, lipDrop: 0, ramp: 'para', taper: .7, style: 'onramp', len: Lr + .5 }));
}
function railAt(r, s) {
  s = clamp(s, 0, r.len); const p = r.pts; let i = 0;
  while (i < p.length - 2 && s > p[i + 1].s) i++;
  const a = p[i], b = p[i + 1], t = (s - a.s) / (b.s - a.s);
  return { y: a.y + (b.y - a.y) * t, slope: (b.y - a.y) / (b.s - a.s) };
}
function resortStats(r) {
  let k = 0, rl = 0, d = 0, n = 0;
  for (const f of r.features) { if (f.t === 'rail') rl++; else if (f.t === 'kick') { if (f.style === 'park') k++; else if (f.style === 'cliff') d++; else n++; } }
  return { k, rl, d, n, vert: Math.round(r.slope * r.L) };
}

