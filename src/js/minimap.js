// Minimap: hillshade with real runs and lifts.
'use strict';
/* ----- minimap: hillshade with the real runs and lifts, rider drawn each frame ----- */
let miniBase = null;
function buildMinimap() {
  const T = TOPO, mm = $('minimap'), Wd = mm.width, Hd = mm.height;
  const c = document.createElement('canvas'); c.width = Wd; c.height = Hd;
  const g = c.getContext('2d'), img = g.createImageData(Wd, Hd);
  const toW = (px, py) => [T.xMin + px / Wd * (T.xMax - T.xMin), T.zMin + py / Hd * (T.zMax - T.zMin)];
  const hs = new Float32Array(Wd * Hd);
  for (let py = 0; py < Hd; py++) for (let px = 0; px < Wd; px++) { const [x, z] = toW(px, py); hs[py * Wd + px] = topoLin(x, z); }
  for (let py = 0; py < Hd; py++) for (let px = 0; px < Wd; px++) {
    const k = py * Wd + px, h = hs[k];
    const hx = hs[py * Wd + Math.min(Wd - 1, px + 1)] - hs[py * Wd + Math.max(0, px - 1)], hy = hs[Math.min(Hd - 1, py + 1) * Wd + px] - hs[Math.max(0, py - 1) * Wd + px];
    const shade = clamp(.8 + (-hx + hy) * .012, .4, 1.15), snowy = smooth(1170, 1330, h);
    const r = lerp(150, 220, snowy) * shade, gg = lerp(132, 228, snowy) * shade, b = lerp(92, 242, snowy) * shade;
    img.data[k * 4] = clamp(r, 0, 255); img.data[k * 4 + 1] = clamp(gg, 0, 255); img.data[k * 4 + 2] = clamp(b, 0, 255); img.data[k * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const toP = (x, z) => [(x - T.xMin) / (T.xMax - T.xMin) * Wd, (z - T.zMin) / (T.zMax - T.zMin) * Hd];
  const path = (w) => { g.beginPath(); w.forEach(([x, z], i) => { const [px, py] = toP(x, z); i ? g.lineTo(px, py) : g.moveTo(px, py); }); };
  if (R.boundary) { g.setLineDash([3, 3]); g.strokeStyle = 'rgba(220,60,60,.8)'; g.lineWidth = 1; path(R.boundary); g.stroke(); g.setLineDash([]); }
  const COL = { novice: '#2fae5c', easy: '#2fae5c', intermediate: '#2f6fd6', advanced: '#15171c', expert: '#15171c', extreme: '#15171c', freeride: '#ff6b2c' };
  for (const r of R.runs) { g.strokeStyle = COL[r.diff] || '#2f6fd6'; g.lineWidth = r.diff === 'freeride' ? 2 : 1.1; g.setLineDash(r.kind === 'natural' ? [3, 2] : r.kind === 'moguls' ? [1, 1.5] : []); path(r.w); g.stroke(); }
  g.setLineDash([]);
  g.strokeStyle = '#7a1fa2'; g.lineWidth = 1.6;
  for (const L of bigLifts) { path(L.up.pts.map(p => [p.x, p.z])); g.stroke(); }
  const [sx, sy] = toP(R.spawn.x, R.spawn.z); g.fillStyle = '#0d1826'; g.beginPath(); g.moveTo(sx, sy - 5); g.lineTo(sx + 4.5, sy + 3); g.lineTo(sx - 4.5, sy + 3); g.closePath(); g.fill();
  g.fillStyle = 'rgba(64,62,58,.6)'; for (const l of R.lots || []) { path(l); g.closePath(); g.fill(); }
  g.fillStyle = '#3a2c22'; for (const b of R.bld || []) { path(b.w); g.closePath(); g.fill(); }
  if (!(R.bld && R.bld.length)) { const [bx, by] = toP(R.base.x, R.base.z); g.fillStyle = '#7a5a3c'; g.fillRect(bx - 3.5, by - 3.5, 7, 7); }
  miniBase = { c, toP };
}
function drawMinimap() {
  if (!miniBase) return;
  const mm = $('minimap'), g = mm.getContext('2d');
  g.drawImage(miniBase.c, 0, 0);
  const [x, y] = miniBase.toP(P.x, P.z), hd = P.state === 'air' ? Math.atan2(P.vx, -P.vz) : P.th;
  g.save(); g.translate(x, y); g.rotate(hd);
  g.fillStyle = '#ff6b2c'; g.strokeStyle = '#1b0c04'; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(0, -7); g.lineTo(5, 5); g.lineTo(0, 2.5); g.lineTo(-5, 5); g.closePath(); g.fill(); g.stroke();
  g.restore();
}
const BIG_LOOK = { cardrona: { sunDir: SUN_BIG, sunInt: 1.15 }, treble: { sunDir: [-.42, .58, -.7], sunInt: 1.1 }, remarks: { sunDir: [.55, .5, -.67], sunInt: 1.05 }, coronet: { sunDir: [.48, .56, -.68], sunInt: 1.08 } };
for (const mk in MOUNTAINS) {
  const M = MOUNTAINS[mk], look = RESORTS[M.look];
  RESORTS[mk + 'Big'] = { ...look, key: mk + 'Big', code: 'B', big: true, mtn: M, mtnKey: mk, name: M.name, region: M.region + ' · real terrain', rocks: 0, W: 0, L: 1000, features: [], ...BIG_LOOK[mk], fog: [look.fog[0], 900, 9000] };
}

