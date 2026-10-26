// Freeroam real-mountain topography: CSV/packed grid loading and lookups.
'use strict';
/* ============================================================
   Freeroam Cardrona: the real mountain.
   data/cardrona_real.csv     elevation grid (Latitude, Longitude, Elevation_m, Normalized_Height),
                              sampled from AWS Terrain Tiles over the resort
   data/cardrona_layout.json  lifts, runs, terrain parks and the ski-area boundary
                              from OpenStreetMap (© OpenStreetMap contributors, ODbL)
   World axes: +x east, +z south, y metres above sea level.
   ============================================================ */
const TOPO = { ready: false };
let LAYOUT = null;
function parseTopoCsv(text) {
  const lines = text.trim().split(/\r?\n/);
  const head = lines[0].split(',').map(s => s.trim());
  const iLat = head.indexOf('Latitude'), iLon = head.indexOf('Longitude'), iNorm = head.indexOf('Normalized_Height'), iEl = head.indexOf('Elevation_m');
  if (iLat < 0 || iLon < 0 || iNorm < 0) throw new Error('the terrain CSV needs Latitude, Longitude and Normalized_Height columns');
  const rows = [];
  for (let k = 1; k < lines.length; k++) {
    const p = lines[k].split(',');
    const lat = +p[iLat], lon = +p[iLon], nh = +p[iNorm], el = iEl >= 0 ? +p[iEl] : NaN;
    if (isFinite(lat) && isFinite(lon) && isFinite(nh)) rows.push([lat, lon, nh, el]);
  }
  const key = v => Math.round(v * 1e7);
  const lats = [...new Set(rows.map(r => key(r[0])))].sort((a, b) => a - b), lons = [...new Set(rows.map(r => key(r[1])))].sort((a, b) => a - b);
  const ny = lats.length, nx = lons.length;
  if (nx < 4 || ny < 4 || nx * ny !== rows.length) throw new Error(`the terrain CSV is not a complete grid (${nx} × ${ny} points but ${rows.length} rows)`);
  const li = new Map(lats.map((v, i) => [v, i])), lo = new Map(lons.map((v, i) => [v, i]));
  const norm = new Float32Array(nx * ny);
  // fit Elevation_m = a + b · Normalized_Height so normalized values map back to real metres
  let sn = 0, se = 0, snn = 0, sne = 0, cnt = 0;
  for (const r of rows) {
    norm[li.get(key(r[0])) * nx + lo.get(key(r[1]))] = r[2];
    if (isFinite(r[3])) { sn += r[2]; se += r[3]; snn += r[2] * r[2]; sne += r[2] * r[3]; cnt++; }
  }
  let b = 600, a = 1260;
  if (cnt > 10 && cnt * snn - sn * sn > 1e-9) { b = (cnt * sne - sn * se) / (cnt * snn - sn * sn); a = (se - b * sn) / cnt; }
  const h = norm.map(v => a + b * v);
  return finishTopo(h, nx, ny, lats[0] / 1e7, lats[ny - 1] / 1e7, lons[0] / 1e7, lons[nx - 1] / 1e7, a, b);
}
function finishTopo(h, nx, ny, lat0, lat1, lon0, lon1, a, b) {
  const latC = (lat0 + lat1) / 2, lonC = (lon0 + lon1) / 2, mLat = 110540, mLon = 111320 * Math.cos(latC * Math.PI / 180);
  const width = (lon1 - lon0) * mLon, depth = (lat1 - lat0) * mLat;
  let mn = Infinity, mx = -Infinity, pk = 0;
  for (let k = 0; k < h.length; k++) { if (h[k] < mn) mn = h[k]; if (h[k] > mx) { mx = h[k]; pk = k; } }
  Object.assign(TOPO, { ready: true, nx, ny, h, elevA: a, elevB: b, dx: width / (nx - 1), dz: depth / (ny - 1), xMin: -width / 2, xMax: width / 2, zMin: -depth / 2, zMax: depth / 2, minH: mn, maxH: mx, peakCell: pk, latC, lonC, mLat, mLon });
  return TOPO;
}
// packed grid made by scripts/build-web.js: "{json header}|base64 of nx·ny little-endian uint16 heights between hMin and hMax"
function parseTopoPacked(text) {
  const bar = text.indexOf('|'), m = JSON.parse(text.slice(0, bar)), bin = atob(text.slice(bar + 1).trim());
  const n = m.nx * m.ny; if (bin.length !== n * 2) throw new Error('the packed terrain grid is the wrong size');
  const h = new Float32Array(n), k = (m.hMax - m.hMin) / 65535;
  for (let i = 0; i < n; i++) h[i] = m.hMin + k * (bin.charCodeAt(2 * i) | bin.charCodeAt(2 * i + 1) << 8);
  return finishTopo(h, m.nx, m.ny, m.lat0, m.lat1, m.lon0, m.lon1, m.a, m.b);
}
async function readData(id, url) { const el = document.getElementById(id); return el ? el.textContent : (await fetch(url)).text(); }
// freeroam mountains: each has a terrain grid and a layout file in data/ (embedded in the desktop build)
const MOUNTAINS = {
  cardrona: { name: 'Cardrona', region: 'Cardrona Alpine Resort', baseLift: /McDougall/, spawn: 'peak', look: 'cardrona' },
  treble: { name: 'Treble Cone', region: 'Treble Cone, above Lake Wānaka', baseLift: /Home Basin/, spawn: 'peak', look: 'treble' },
  remarks: { name: 'The Remarkables', region: 'The Remarkables, Queenstown', baseLift: /Curvey/, spawn: 'boundary', look: 'remarks' },
  coronet: { name: 'Coronet Peak', region: 'Coronet Peak, Queenstown', baseLift: /Coronet Express/, spawn: 'peak', look: 'cardrona', vip: true }, // VIP
};
let topoKey = null;
const dataCache = {}, topoParsed = {};
function loadTopo(mk) {
  if (topoKey === mk && TOPO.ready) return Promise.resolve(TOPO);
  if (!dataCache[mk]) dataCache[mk] = Promise.all([readData('topo-' + mk, `data/${mk}_real.csv`), readData('layout-' + mk, `data/${mk}_layout.json`)])
    .catch(e => { delete dataCache[mk]; throw e; });
  return dataCache[mk].then(([csv, lay]) => {
    const layout = JSON.parse(lay);
    if (!Array.isArray(layout.lifts) || !Array.isArray(layout.runs)) throw new Error('the layout file is missing its lifts or runs');
    if (topoParsed[mk]) Object.assign(TOPO, topoParsed[mk]); // decoded once per mountain
    else { (csv.charCodeAt(0) === 123 ? parseTopoPacked : parseTopoCsv)(csv); topoParsed[mk] = Object.assign({}, TOPO); }
    LAYOUT = layout; topoKey = mk;
    return TOPO;
  });
}
const ll2w = (lat, lon) => [(lon - TOPO.lonC) * TOPO.mLon, -(lat - TOPO.latC) * TOPO.mLat];
// grid rows run south → north, so row j sits at z = zMax − j·dz
function topoAt(x, z) {
  const T = TOPO, fi = clamp((x - T.xMin) / T.dx, 0, T.nx - 1), fj = clamp((T.zMax - z) / T.dz, 0, T.ny - 1);
  const i = Math.min(Math.floor(fi), T.nx - 2), j = Math.min(Math.floor(fj), T.ny - 2), u = fi - i, v = fj - j;
  const at = (a, b) => T.h[clamp(b, 0, T.ny - 1) * T.nx + clamp(a, 0, T.nx - 1)];
  // Catmull-Rom keeps slope continuous across cells, so the ground never creases under the board
  const cr = (p0, p1, p2, p3, t) => p1 + .5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
  const row = b => cr(at(i - 1, b), at(i, b), at(i + 1, b), at(i + 2, b), u);
  return cr(row(j - 1), row(j), row(j + 1), row(j + 2), v);
}
function topoLin(x, z) { // cheaper bilinear lookup for baking
  const T = TOPO, fi = clamp((x - T.xMin) / T.dx, 0, T.nx - 1.001), fj = clamp((T.zMax - z) / T.dz, 0, T.ny - 1.001);
  const i = fi | 0, j = fj | 0, u = fi - i, v = fj - j, k = j * T.nx + i, h = T.h;
  return (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + T.nx] * (1 - u) + h[k + T.nx + 1] * u) * v;
}
let bigFlats = [], pisteMask = null, pipes = [];
function bigRaw(x, z) {
  const T = TOPO, ex = clamp(x, T.xMin, T.xMax), ez = clamp(z, T.zMin, T.zMax);
  let h = topoAt(ex, ez);
  const o = Math.hypot(x - ex, z - ez);
  if (o > 0) h += -o * .08 + fbm(x / 520, z / 520, 4, 11) * 200 * smooth(0, 700, o);
  return h;
}
function rollerH(r, x, z) {
  const dx = x - r.sx, dz = z - r.sz, d = dx * r.fx + dz * r.fz;
  if (d <= 0 || d >= r.len) return 0;
  const l = Math.abs(dx * r.rx + dz * r.rz); if (l > r.w / 2 + 8) return 0;
  const s = Math.sin(Math.PI * d / r.wave);
  return r.amp * s * s * Math.min(1, d / 8, (r.len - d) / 8) * (1 - smooth(r.w / 2, r.w / 2 + 8, l));
}
// how groomed the snow is here: 1 on a groomed run, 0 on moguls, natural runs and off-piste (from the piste map)
function groomedAt(x, z) { return pisteAt(x, z, 0); }
function bigBaseH(x, z) {
  let h = bigRaw(x, z);
  for (const f of bigFlats) { const d = Math.hypot(x - f.x, z - f.z); if (d < f.r) h = lerp(h, f.h, smooth(f.r, f.r * .45, d) * .92); }
  for (const r of rollers) if (r.fx !== undefined) h += rollerH(r, x, z);
  // off-piste snow is choppier than the groomers (the fine skied-in chop is drawn by the snow shader and felt as drag)
  const rough = 1 - groomedAt(x, z);
  if (rough > 0) h += rough * (.12 * vnoise(x / 10, z / 10, 13) + .25 * fbm(x / 28, z / 28, 2, 17));
  return h + .22 * fbm(x / 20, z / 20, 3, 5) + .05 * vnoise(x / 5, z / 5, 9);
}
function fallHeading(x, z, e = 8) {
  const gx = (bigRaw(x + e, z) - bigRaw(x - e, z)) / (2 * e), gz = (bigRaw(x, z + e) - bigRaw(x, z - e)) / (2 * e);
  return Math.atan2(-gx, gz); // heading of steepest descent: direction (sin a, −cos a) = −∇h
}
function inBig(x, z, m = 0) { return x > TOPO.xMin + m && x < TOPO.xMax - m && z > TOPO.zMin + m && z < TOPO.zMax - m; }
function inPoly(x, z, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; }
// feature factories for the parks (position and heading are filled in along each park's real line)
