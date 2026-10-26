// Big-map layout: piste mask, run/area lookup, features and halfpipe model.
'use strict';
const bk = (s, lat = 0) => ({ ...Kk(0, 0, s), lat });
const brl = (kind, len, lat = 0) => ({ t: 'rail', kind, len, lat });
const bro = (len, amp, wave, w) => ({ t: 'roll', len, amp, wave, w, lat: 0 });
const bpipe = (flatW, r) => ({ t: 'kick', style: 'pipe', flatW, r, lat: 0, H: r, taper: 1.2 });
// what's built on each OpenStreetMap park line; the park names and lines are Cardrona's own
const PARK_SPECS = {
  'Big Bucks': [[8, () => [bk('L')]], [20, () => [bk('XL')]], [22, () => [bk('XL')]], [22, () => [bk('L')]]],
  'Antlers Alley': [[6, () => [bk('M')]], [14, () => [brl('box', 12, -6), brl('rail', 12, 6)]], [12, () => [bk('M')]], [14, () => [brl('kink', 14, -6), brl('down', 12, 6)]], [12, () => [bk('L')]], [14, () => [brl('rainbow', 12)]]],
  'Stag Lane': [[4, () => [brl('box', 12)]], [9, () => [brl('rail', 12)]], [9, () => [brl('kink', 14)]], [9, () => [brl('down', 12)]], [9, () => [brl('rainbow', 12)]], [9, () => [brl('box', 16)]]],
  "Lil' Bucks": [[6, () => [bk('S')]], [10, () => [brl('box', 10)]], [10, () => [bk('S')]], [10, () => [brl('box', 10)]], [10, () => [bk('S')]], [10, () => [brl('box', 12)]]],
  'Big Air': [[10, () => [{ ...bk('XL'), size: 'XXL', H: 4.2, Lr: 12, T: 16, Ll: 34, w: 14 }]]],
  'Gravity X': [[4, () => [bro(36, .8, 9, 10)]], [4, () => [bk('S')]], [8, () => [bro(36, .9, 10, 10)]], [4, () => [bk('S')]]],
  'Olympic Pipe': 'pipe:7:6.7',
  // Treble Cone: Jazz Park in Saddle Basin, and the natural Super Pipe gully beside it
  'Jazz Park': [[6, () => [bk('M')]], [14, () => [brl('box', 12, -6), brl('rail', 12, 6)]], [12, () => [bk('L')]], [14, () => [brl('kink', 14)]], [12, () => [bk('M')]]],
  'Super Pipe': 'pipe:9:5.2',
  // The Remarkables: Sugar Bowl's parks, G-West, the Burton Stash and the beginner park
  'Sugar Bowl Park': [[6, () => [bk('M')]], [12, () => [brl('box', 12, -7), brl('rail', 12, 7)]], [12, () => [bk('M'), brl('down', 12, 12)]], [12, () => [brl('kink', 14, -7), brl('rainbow', 12, 7)]], [12, () => [bk('L')]], [12, () => [brl('box', 16)]]],
  'Sugar Bowl Big Line': [[8, () => [bk('L')]], [20, () => [bk('XL')]], [22, () => [bk('XL')]], [22, () => [bk('L')]]],
  'G-West Park': [[4, () => [brl('box', 10, -5), brl('rail', 10, 5)]], [10, () => [bk('S')]], [10, () => [brl('kink', 12, -5), brl('box', 12, 5)]], [10, () => [bk('M')]], [10, () => [brl('rainbow', 10)]]],
  'The Stash': [[4, () => [{ ...Nk(0, 0), lat: 0 }]], [10, () => [brl('box', 8, -5)]], [10, () => [{ ...Nk(0, 0), lat: 4 }]], [10, () => [brl('rail', 10, 5)]], [10, () => [{ ...Nk(0, 0), lat: -4 }]], [10, () => [brl('box', 10)]], [10, () => [{ ...Nk(0, 0), lat: 0 }]]],
  'Beginner Park': [[4, () => [bk('S')]], [8, () => [brl('box', 8)]], [8, () => [bk('S')]], [8, () => [brl('box', 8)]]],
  'International Pipe': 'pipe:6:5',
  // Coronet Peak (VIP): Duncan's Dance, the park beside Greengates
  "Duncan's Dance": [[6, () => [bk('M')]], [14, () => [brl('box', 12, -6), brl('rail', 12, 6)]], [12, () => [bk('L')]], [14, () => [brl('kink', 14, -6), brl('down', 12, 6)]], [12, () => [bk('M')]], [12, () => [brl('rainbow', 12)]]],
};
function featureLen(f) { return f.t === 'rail' ? f.len + 8 : f.t === 'roll' ? f.len : f.Lr + f.T + f.Ll; }
function polyLine(pts) { const seg = []; let total = 0; for (let i = 0; i < pts.length - 1; i++) { const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); seg.push(l); total += l; } return { pts, seg, total }; }
function alongLine(pl, s) {
  s = clamp(s, 0, pl.total); let i = 0;
  while (i < pl.seg.length - 1 && s > pl.seg[i]) { s -= pl.seg[i]; i++; }
  const [ax, az] = pl.pts[i], [bx, bz] = pl.pts[i + 1], t = pl.seg[i] ? s / pl.seg[i] : 0;
  return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, a: Math.atan2(bx - ax, -(bz - az)) };
}
// How each run is looked after: the real OpenStreetMap grooming tag where it's mapped (classic, mogul, backcountry),
// otherwise what Southern Lakes fields usually do: greens and blues groomed, blacks left to bump up, doubles natural.
function groomKind(r) {
  if (r.diff === 'freeride') return 'park';
  if (r.groom === 'classic') return 'groomed';
  if (r.groom === 'mogul') return 'moguls';
  if (r.groom === 'backcountry') return 'natural';
  return r.diff === 'expert' || r.diff === 'extreme' ? 'natural' : r.diff === 'advanced' ? 'bumps' : 'groomed';
}
// trail widths in metres: wide groomers, narrower blacks, mogul lines narrower again
const RUN_W = { novice: 46, easy: 42, intermediate: 36, advanced: 28, expert: 22, extreme: 20, freeride: 30 };
const KIND_W = { moguls: 22, bumps: 26, natural: 26 };
const PISTE_CELL = 3;
// fine piste map, one RGBA texel per 3 m: r groomed, g moguls, b skier-tracked (choppy, skied-in off-piste), a run direction
function buildPisteMask(runs) {
  const T = TOPO, N = T.nx * T.ny, id = new Int16Array(N).fill(-1), dist = new Float32Array(N).fill(1e9);
  const C = PISTE_CELL, fx = Math.ceil((T.xMax - T.xMin) / C) + 1, fz = Math.ceil((T.zMax - T.zMin) / C) + 1;
  const d8 = new Uint8Array(fx * fz * 4), cov = new Float32Array(fx * fz);
  runs.forEach((r, ri) => {
    const kind = r.kind = groomKind(r), half = r.half = (KIND_W[kind] || RUN_W[r.diff] || 30) / 2;
    const groomed = kind === 'groomed' || kind === 'park', mog = kind === 'moguls' ? 1 : kind === 'bumps' ? .55 : kind === 'natural' ? .22 : 0;
    const track = kind === 'natural' ? 1 : .8, reach = half + (kind === 'natural' ? 34 : 44);
    for (let k = 0; k < r.w.length - 1; k++) {
      const [ax, az] = r.w[k], [bx, bz] = r.w[k + 1], vx = bx - ax, vz = bz - az, vv = vx * vx + vz * vz || 1;
      let ang = Math.atan2(vz, vx); if (ang < 0) ang += Math.PI; if (ang >= Math.PI) ang -= Math.PI;
      const a8 = Math.round(ang / Math.PI * 255) & 255;
      // coarse grid: which run is nearest (for run names and achievements)
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - half - 12 - T.xMin) / T.dx)), i1 = Math.min(T.nx - 1, Math.ceil((Math.max(ax, bx) + half + 12 - T.xMin) / T.dx));
      const j0 = Math.max(0, Math.floor((T.zMax - Math.max(az, bz) - half - 12) / T.dz)), j1 = Math.min(T.ny - 1, Math.ceil((T.zMax - Math.min(az, bz) + half + 12) / T.dz));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = T.xMin + i * T.dx, z = T.zMax - j * T.dz, t = clamp(((x - ax) * vx + (z - az) * vz) / vv, 0, 1);
        const d = Math.hypot(x - ax - vx * t, z - az - vz * t) - half, c = j * T.nx + i;
        if (d < dist[c]) { dist[c] = d; id[c] = ri; }
      }
      // fine grid: groomed with a crisp snowcat edge, mogul fields, skied-in snow either side
      const fi0 = Math.max(0, Math.floor((Math.min(ax, bx) - reach - T.xMin) / C)), fi1 = Math.min(fx - 1, Math.ceil((Math.max(ax, bx) + reach - T.xMin) / C));
      const fj0 = Math.max(0, Math.floor((T.zMax - Math.max(az, bz) - reach) / C)), fj1 = Math.min(fz - 1, Math.ceil((T.zMax - Math.min(az, bz) + reach) / C));
      for (let j = fj0; j <= fj1; j++) for (let i = fi0; i <= fi1; i++) {
        const x = T.xMin + i * C, z = T.zMax - j * C, t = clamp(((x - ax) * vx + (z - az) * vz) / vv, 0, 1);
        const d = Math.hypot(x - ax - vx * t, z - az - vz * t); if (d > reach) continue;
        const c = j * fx + i, o = c * 4;
        const gv = groomed ? 1 - smooth(half - 1.5, half + 1.5, d) : 0, mv = mog * (1 - smooth(half - 3, half + 2, d)), tv = track * (1 - smooth(half * .4, reach, d));
        if (gv * 255 > d8[o]) d8[o] = gv * 255;
        if (mv * 255 > d8[o + 1]) d8[o + 1] = mv * 255;
        if (tv * 255 > d8[o + 2]) d8[o + 2] = tv * 255;
        const cv = Math.max(gv, mv) + (1 - d / reach) * .01;
        if (cv > cov[c]) { cov[c] = cv; d8[o + 3] = a8; }
      }
    }
  });
  return { id, dist, fine: { d: d8, nx: fx, nz: fz, cell: C, x0: T.xMin, z0: T.zMax }, tex: null };
}
// bilinear read of one channel of the piste map (0..1)
function pisteAt(x, z, ch) {
  const F = pisteMask && pisteMask.fine; if (!F) return ch === 0 ? 1 : 0;
  const fi = clamp((x - F.x0) / F.cell, 0, F.nx - 1.001), fj = clamp((F.z0 - z) / F.cell, 0, F.nz - 1.001);
  const i = fi | 0, j = fj | 0, u = fi - i, v = fj - j, k = (j * F.nx + i) * 4 + ch, d = F.d, rw = F.nx * 4;
  return ((d[k] * (1 - u) + d[k + 4] * u) * (1 - v) + (d[k + rw] * (1 - u) + d[k + rw + 4] * u) * v) / 255;
}
// a staggered field of moguls on a hex lattice (~5 m apart), gently warped so the lines wander. The snow shader draws it;
// riders soak it up with their legs (feet follow the bumps, hips stay steadier) rather than being launched off every crest
const MOG_K = 1.45;
function mogulH(x, z) {
  const px = x + 1.3 * Math.sin(z * .13), pz = z + 1.3 * Math.sin(x * .11);
  const f = Math.cos(MOG_K * px) + Math.cos(MOG_K * (.5 * px + .866 * pz)) + Math.cos(MOG_K * (.5 * px - .866 * pz));
  return .75 * ((f + 1.5) / 4.5 - .4);
}
function pisteTexture() { // the piste map as a texture for the snow shader
  const M = pisteMask; if (!M) return null;
  if (!M.tex) {
    const F = M.fine, t = new THREE.DataTexture(F.d, F.nx, F.nz, THREE.RGBAFormat);
    t.magFilter = t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true;
    M.tex = t;
  }
  return M.tex;
}
function runAt(x, z) {
  const M = pisteMask; if (!M) return null;
  const T = TOPO, i = Math.round(clamp((x - T.xMin) / T.dx, 0, T.nx - 1)), j = Math.round(clamp((T.zMax - z) / T.dz, 0, T.ny - 1)), c = j * T.nx + i;
  return M.id[c] >= 0 && M.dist[c] < 8 ? R.runs[M.id[c]] : null;
}
const layoutCache = {}; // per mountain: the layout is deterministic, so rebuilds reuse it (and the piste mask)
const LAYOUT_FIELDS = ['runs', 'boundary', 'liftDefs', 'spawn', 'summitName', 'base', 'bld', 'lots', 'signs', 'realBase', 'parks', 'features'];
function buildBigLayout() {
  const mk = R.key;
  if (pisteMask && pisteMask.tex) { pisteMask.tex.dispose(); pisteMask.tex = null; }
  rollers = []; bigFlats = []; pipes = []; pisteMask = null;
  const hit = layoutCache[mk];
  if (hit) {
    for (const f of LAYOUT_FIELDS) R[f] = hit[f];
    R.features = hit.features.map(f => ({ ...f })); bigFlats = hit.bigFlats; pisteMask = hit.pisteMask;
    return;
  }
  computeBigLayout();
  layoutCache[mk] = { bigFlats, pisteMask, features: R.features.map(f => ({ ...f })) };
  for (const f of LAYOUT_FIELDS) if (f !== 'features') layoutCache[mk][f] = R[f];
}
function computeBigLayout() {
  const T = TOPO, feats = [];
  const flat = (x, z, r) => bigFlats.push({ x, z, r, h: bigRaw(x, z) });
  R.runs = LAYOUT.runs.map(r => ({ name: r.name, diff: r.diff, groom: r.groom, w: r.pts.map(p => ll2w(p[0], p[1])) }));
  R.boundary = LAYOUT.boundary ? LAYOUT.boundary.map(p => ll2w(p[0], p[1])) : null;
  R.liftDefs = LAYOUT.lifts.map(l => ({ name: l.name, type: l.type, w: l.pts.map(p => ll2w(p[0], p[1])) }));
  // spawn on the highest point: of the whole surface, or (for The Remarkables, whose cones are sheer rock)
  // of the ski area itself; then refine around that cell
  let pk = T.peakCell;
  if (R.mtn.spawn === 'boundary' && R.boundary) {
    let hb = -Infinity;
    for (let j = 0; j < T.ny; j++) for (let i = 0; i < T.nx; i++) { const c = j * T.nx + i; if (T.h[c] > hb && inPoly(T.xMin + i * T.dx, T.zMax - j * T.dz, R.boundary)) { hb = T.h[c]; pk = c; } }
  }
  const pi = pk % T.nx, pj = Math.floor(pk / T.nx);
  let sx = T.xMin + pi * T.dx, sz = T.zMax - pj * T.dz, best = -Infinity;
  for (let ox = -T.dx; ox <= T.dx; ox += 1) for (let oz = -T.dz; oz <= T.dz; oz += 1) { const h = topoAt(sx + ox, sz + oz); if (h > best) { best = h; R.spawn = { x: sx + ox, z: sz + oz }; } }
  flat(R.spawn.x, R.spawn.z, 9);
  const pkN = (LAYOUT.peaks || []).map(p => ({ ...p, w: ll2w(p.lat, p.lon) })).sort((a, b) => Math.hypot(a.w[0] - R.spawn.x, a.w[1] - R.spawn.z) - Math.hypot(b.w[0] - R.spawn.x, b.w[1] - R.spawn.z))[0];
  R.summitName = pkN && pkN.name && Math.hypot(pkN.w[0] - R.spawn.x, pkN.w[1] - R.spawn.z) < 250 ? pkN.name : R.name + ' summit';
  const chondola = R.liftDefs.find(l => R.mtn.baseLift.test(l.name)) || R.liftDefs[0];
  R.base = { x: chondola.w[0][0], z: chondola.w[0][1] };
  for (const L of R.liftDefs) { const a = L.w[0], b = L.w[L.w.length - 1]; flat(a[0], a[1], 14); flat(b[0], b[1], 12); }
  // real buildings and car parks from OpenStreetMap, each building on a levelled pad
  R.bld = (LAYOUT.buildings || []).map(b => {
    const w = b.pts.map(p => ll2w(p[0], p[1])), cx = w.reduce((s, p) => s + p[0], 0) / w.length, cz = w.reduce((s, p) => s + p[1], 0) / w.length;
    return { ...b, w, cx, cz, r: Math.max(...w.map(p => Math.hypot(p[0] - cx, p[1] - cz))) };
  });
  for (const b of R.bld) if (b.kind !== 'shelter') flat(b.cx, b.cz, Math.min(b.r * 1.6 + 4, b.r + 16));
  R.lots = (LAYOUT.lots || []).map(l => l.pts.map(p => ll2w(p[0], p[1])));
  R.signs = (LAYOUT.signs || []).map(sg => ({ ...sg, w: ll2w(sg.pt[0], sg.pt[1]) }));
  const mainB = R.bld.filter(b => b.kind === 'base').sort((a, b) => b.area - a.area)[0];
  R.realBase = mainB ? { x: mainB.cx, z: mainB.cz, r: mainB.r } : null;
  // parks, built along their real lines from top to bottom
  R.parks = [];
  for (const run of R.runs) {
    const spec = PARK_SPECS[run.name]; if (!spec) continue;
    const pl = polyLine(run.w);
    R.parks.push({ name: run.name, w: run.w });
    if (typeof spec === 'string') {
      const [, fw, rr] = spec.split(':').map(Number), a = run.w[0], b = run.w[run.w.length - 1];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      feats.push({ ...bpipe(fw, rr), w: fw + 2 * rr, sx: a[0], sz: a[1], a: Math.atan2(b[0] - a[0], -(b[1] - a[1])), len, name: run.name });
      continue;
    }
    let s = 0;
    for (const [gap, make] of spec) {
      s += gap; if (s > pl.total - 6) break;
      const p = alongLine(pl, s), rx = Math.cos(p.a), rz = Math.sin(p.a);
      let adv = 0;
      for (const f of make()) { f.sx = p.x + rx * f.lat; f.sz = p.z + rz * f.lat; f.a = p.a; feats.push(f); adv = Math.max(adv, featureLen(f)); }
      s += adv;
    }
  }
  // the two pipes' mapped lines converge at the bottom; build the second one parallel to the first
  const pf = feats.filter(f => f.style === 'pipe');
  if (pf.length > 1) {
    const [p1, p2] = pf, a1 = p1.a, r1x = Math.cos(a1), r1z = Math.sin(a1);
    const m1x = p1.sx + Math.sin(a1) * p1.len / 2, m1z = p1.sz - Math.cos(a1) * p1.len / 2, m2x = p2.sx + Math.sin(p2.a) * p2.len / 2, m2z = p2.sz - Math.cos(p2.a) * p2.len / 2;
    const side = Math.sign((m2x - m1x) * r1x + (m2z - m1z) * r1z) || 1, gap = (p1.w + p2.w) / 2 + 10;
    p2.a = a1; p2.len = Math.min(p2.len, p1.len * .85); p2.sx = p1.sx + r1x * side * gap; p2.sz = p1.sz + r1z * side * gap;
  }
  // keep park features out of any pipe's trench (Treble Cone's Jazz Park runs right beside the Super Pipe)
  const pipeFr = feats.filter(f => f.style === 'pipe').map(p => ({ ...p, fx: Math.sin(p.a), fz: -Math.cos(p.a), rx: Math.cos(p.a), rz: Math.sin(p.a) }));
  R.features = feats.filter(f => f.style === 'pipe' || !pipeFr.some(p => { const dx = f.sx - p.sx, dz = f.sz - p.sz, d = dx * p.fx + dz * p.fz, l = dx * p.rx + dz * p.rz; return d > -6 && d < p.len + 6 && Math.abs(l) < p.w / 2 + 7; }));
  pisteMask = buildPisteMask(R.runs);
}
function bigAreaName(x, z) {
  for (const b of bigBuildings) if (b.name && Math.hypot(x - b.cx, z - b.cz) < b.r + 22) return b.name;
  for (const p of pipes) { const dx = x - p.sx, dz = z - p.sz, d = dx * p.fx + dz * p.fz; if (d > 0 && d < p.len && Math.abs(dx * p.rx + dz * p.rz) < p.w / 2 + 4) return p.name; }
  const run = runAt(x, z); if (run && run.name) return run.name;
  if (Math.hypot(x - R.spawn.x, z - R.spawn.z) < 150) return R.summitName;
  if (Math.hypot(x - R.base.x, z - R.base.z) < 90) return 'Base Area';
  return R.boundary && !inPoly(x, z, R.boundary) ? 'Backcountry' : 'Off-piste';
}
function keepInBounds() {
  const T = TOPO, m = 40;
  const cx = clamp(P.x, T.xMin + m, T.xMax - m), cz = clamp(P.z, T.zMin + m, T.zMax - m);
  if (cx === P.x && cz === P.z) return;
  hudNote('Edge of the map. Turn back toward the mountain.', 'edge');
  if (P.state === 'air') { if (cx !== P.x) P.vx *= -.3; if (cz !== P.z) P.vz *= -.3; }
  else { const home = Math.atan2(-P.x, P.z); let d = home - P.th; d = Math.atan2(Math.sin(d), Math.cos(d)); P.th += d * .2; P.s *= .995; }
  P.x = cx; P.z = cz;
}

/* ----- halfpipes: a dedicated cross-section model so riders go up the wall, air out and drop back in ----- */
function pipeH(k, d, l) {
  const half = k.flatW / 2, al = Math.abs(l), u = al - half;
  if (al > half + k.r + k.taper) return 0;
  const ramp = smooth(0, 14, d) * smooth(k.len, k.len - 14, d);
  let y;
  if (u <= 0) y = -k.r;
  else if (u < k.r) y = -Math.sqrt(k.r * k.r - u * u);
  else y = 0;
  return y * ramp;
}
function pipeAt(x, z) {
  for (const k of pipes) {
    const dx = x - k.sx, dz = z - k.sz, d = dx * k.fx + dz * k.fz;
    if (d < 8 || d > k.len - 8) continue;
    const l = dx * k.rx + dz * k.rz;
    if (Math.abs(l) < k.flatW / 2 + k.r * .99) return { k, d, l };
  }
  return null;
}
function pipeSlope(k, l) { const u = Math.abs(l) - k.flatW / 2; return u > 0 ? Math.sign(l) * u / Math.sqrt(Math.max(1e-3, k.r * k.r - u * u)) : 0; }
function pipeEnter(k, l, vx, vy, vz) {
  const sl = pipeSlope(k, l), cosT = 1 / Math.sqrt(1 + sl * sl), sinT = sl * cosT;
  P.pipe = { k };
  P.pu = vx * k.fx + vz * k.fz;
  P.pv = (vx * k.rx + vz * k.rz) * cosT + vy * sinT; // speed along the curved wall, + toward +l
}
function pipeStep(dt, released, pp) {
  const k = pp.k;
  if (!P.pipe || P.pipe.k !== k) { const vx = Math.sin(P.th) * P.s, vz = -Math.cos(P.th) * P.s; pipeEnter(k, pp.l, vx, 0, vz); }
  let l = pp.l, d = pp.d;
  const sl = pipeSlope(k, l), cosT = 1 / Math.sqrt(1 + sl * sl), sinT = sl * cosT;
  const steer = clamp(input.steer + input.arrows, -1, 1);
  let av = -G * sinT;
  if (Math.abs(l) < k.flatW / 2 + k.r * .5 && steer) av += steer * 4.8; // pump through the flat and lower transition
  av -= Math.sign(P.pv) * (.22 + .002 * P.pv * P.pv);
  const vmax = k.vmax || 10; P.pv = clamp(P.pv + av * dt, -vmax, vmax); // caps airs at about 5 m out of the pipe (k.vmax lifts it for contest pipes)
  P.pu = Math.max(2, P.pu + (G * k.fall - .12 - .018 * P.pu * P.pu) * dt); // riders scrub speed on the walls
  l += P.pv * cosT * dt; d += P.pu * dt;
  const outer = k.flatW / 2 + k.r * .985;
  const place = () => { P.x = k.sx + k.rx * l + k.fx * d; P.z = k.sz + k.rz * l + k.fz * d; P.y = H(P.x, P.z); };
  if (Math.abs(l) >= outer && Math.sign(l) === Math.sign(P.pv)) {
    // over the coping: straight up, with a nudge back in so the rider drops onto the wall
    l = Math.sign(l) * outer; place();
    const side = Math.sign(l);
    P.vx = k.fx * P.pu - k.rx * side * .7; P.vz = k.fz * P.pu - k.rz * side * .7; P.vy = Math.abs(P.pv) * .97;
    P.th = Math.atan2(P.vx, -P.vz); P.s = P.pu;
    P.state = 'air'; P.air = newAir(); P.q.copy(yawQ(P.sw ? Math.PI : 0)); P.w.set(0, 0, 0); P.pipe = null; P.lean = 0;
    achPipeAir(k);
    trails.cut(); return;
  }
  if (d >= k.len - 8) { P.pipe = null; place(); P.th = k.a; P.s = Math.hypot(P.pu, P.pv * .3); return; }
  place();
  const vx = k.fx * P.pu + k.rx * P.pv * cosT, vz = k.fz * P.pu + k.rz * P.pv * cosT;
  P.th = Math.atan2(vx, -vz); P.s = Math.hypot(P.pu, P.pv); P.hv = 0;
  P.lean = lerp(P.lean, -Math.atan(sl), damp(14, dt)); P.pitch = Math.atan(-k.fall);
  P.crouch = lerp(P.crouch, input.jump ? .95 : .3 + Math.min(.5, Math.abs(sl) * .2), damp(10, dt));
  if (input.jump) P.charge = Math.min(1, P.charge + dt * 2.2);
  if (released) { // ollie out of the transition
    P.vx = vx; P.vz = vz; P.vy = (POP_V + POP_CHARGE_V * P.charge) * .9 + Math.max(0, P.pv * sinT);
    P.state = 'air'; P.air = newAir({ popped: true }); P.q.copy(yawQ(P.sw ? Math.PI : 0)); P.w.set(0, 0, 0); P.pipe = null; P.charge = 0; trails.cut();
  }
}

