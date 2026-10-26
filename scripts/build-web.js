// Builds desktop/app/ from the desktop edition of the game (src/game.html), which has diverged from the
// Lite web version in ../index.html: adds a document skeleton and bundles three.js so the game runs offline.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = path.join(__dirname, '..');
const src = path.join(root, 'src', 'game.html');
const out = path.join(root, 'app');
const cdn = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';

let page = fs.readFileSync(src, 'utf8');
// src/game.html links src/css/*.css and src/js/*.js as separate files for development; inline each one back, in order,
// so the built page is a single self-contained document with the same evaluation order as before.
const inline = (re, wrap) => { let n = 0; page = page.replace(re, (m, f) => { n++; return wrap(fs.readFileSync(path.join(root, 'src', f), 'utf8')); }); if (!n) throw new Error('No ' + re + ' tags found in src/game.html; update scripts/build-web.js'); };
inline(/<link rel="stylesheet" href="(css\/[\w.-]+\.css)">/g, css => '<style>\n' + css + '</style>');
inline(/<script src="(js\/[\w.-]+\.js)"><\/script>/g, js => '<script>\n' + js + '</script>');
if (!page.includes(cdn)) throw new Error('three.js CDN tag not found in src/game.html; update scripts/build-web.js');
page = page.replace(cdn, 'three.min.js');

// Bundle the post-processing passes the game loads on Medium and up (POST_FILES), keeping their sub-paths
// under app/ so the SRI hashes in the page still apply to the local copies.
const postCdn = "const POST_CDN = 'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/';";
if (!page.includes(postCdn)) throw new Error('POST_CDN not found in src/game.html; update scripts/build-web.js');
page = page.replace(postCdn, "const POST_CDN = 'three-examples/';");
const postList = page.match(/const POST_FILES = \[([\s\S]*?)\];/);
const postFiles = postList ? [...postList[1].matchAll(/\['([\w/.]+\.js)', '([\w+/=]+)'\]/g)] : [];
if (!postFiles.length) throw new Error('POST_FILES not found in src/game.html; update scripts/build-web.js');

// Bundle each freeroam mountain's real terrain grid and OpenStreetMap layout into the page;
// the game parses them at runtime when that mountain is opened, so the app works offline.
const dataDir = path.join(root, 'src', 'data');
const read = f => { const p = path.join(dataDir, f); if (!fs.existsSync(p)) throw new Error('Missing src/data/' + f); return fs.readFileSync(p, 'utf8'); };
// The terrain grid is packed to uint16 heights (about 2 cm steps) in base64; the game falls back to data/*.csv when run unbuilt.
function packTopo(csv, mk) {
  const lines = csv.trim().split(/\r?\n/), head = lines[0].split(',').map(s => s.trim());
  const iLat = head.indexOf('Latitude'), iLon = head.indexOf('Longitude'), iNorm = head.indexOf('Normalized_Height'), iEl = head.indexOf('Elevation_m');
  const key = v => Math.round(v * 1e7), rows = [];
  for (let k = 1; k < lines.length; k++) {
    const p = lines[k].split(','), lat = +p[iLat], lon = +p[iLon], nh = +p[iNorm], el = iEl >= 0 ? +p[iEl] : NaN;
    if (isFinite(lat) && isFinite(lon) && isFinite(nh)) rows.push([lat, lon, nh, el]);
  }
  const lats = [...new Set(rows.map(r => key(r[0])))].sort((a, b) => a - b), lons = [...new Set(rows.map(r => key(r[1])))].sort((a, b) => a - b);
  const ny = lats.length, nx = lons.length;
  if (nx < 4 || ny < 4 || nx * ny !== rows.length) throw new Error(mk + '_real.csv is not a complete grid');
  const li = new Map(lats.map((v, i) => [v, i])), lo = new Map(lons.map((v, i) => [v, i])), norm = new Float32Array(nx * ny);
  let sn = 0, se = 0, snn = 0, sne = 0, cnt = 0;
  for (const r of rows) {
    norm[li.get(key(r[0])) * nx + lo.get(key(r[1]))] = r[2];
    if (isFinite(r[3])) { sn += r[2]; se += r[3]; snn += r[2] * r[2]; sne += r[2] * r[3]; cnt++; }
  }
  let b = 600, a = 1260; // same fit as parseTopoCsv in game.html
  if (cnt > 10 && cnt * snn - sn * sn > 1e-9) { b = (cnt * sne - sn * se) / (cnt * snn - sn * sn); a = (se - b * sn) / cnt; }
  const h = norm.map(v => a + b * v);
  let hMin = Infinity, hMax = -Infinity;
  for (const v of h) { if (v < hMin) hMin = v; if (v > hMax) hMax = v; }
  const u = new Uint16Array(h.length);
  for (let i = 0; i < h.length; i++) u[i] = Math.round((h[i] - hMin) / (hMax - hMin) * 65535);
  const meta = { nx, ny, lat0: lats[0] / 1e7, lat1: lats[ny - 1] / 1e7, lon0: lons[0] / 1e7, lon1: lons[nx - 1] / 1e7, a, b, hMin, hMax };
  return JSON.stringify(meta) + '|' + Buffer.from(u.buffer).toString('base64');
}
let embeds = '';
for (const mk of ['cardrona', 'treble', 'remarks', 'coronet']) {
  const csv = read(mk + '_real.csv'), layout = read(mk + '_layout.json');
  if (!/^Latitude,Longitude,Elevation_m,Normalized_Height/.test(csv)) throw new Error(mk + '_real.csv has an unexpected header');
  JSON.parse(layout);
  embeds += '<script id="topo-' + mk + '" type="text/plain">' + packTopo(csv, mk) + '</script>\n' +
    '<script id="layout-' + mk + '" type="application/json">' + layout.replace(/</g, '\\u003c') + '</script>\n';
}
page = page.replace('<script src="three.min.js"></script>', embeds + '<script src="three.min.js"></script>');

// Bundle the fonts (OFL, see src/fonts/OFL-*.txt) so the offline app and the web zip don't depend on Google; src/game.html keeps the Google link for dev.
const fontDir = path.join(root, 'src', 'fonts');
const fonts = JSON.parse(fs.readFileSync(path.join(fontDir, 'manifest.json'), 'utf8'));
const fontCss = '<style>\n' + fonts.map(([fam, w, fn, ur]) => `@font-face{font-family:'${fam}';font-style:normal;font-weight:${w};font-display:swap;src:url(fonts/${fn}) format('woff2');unicode-range:${ur}}`).join('\n') + '\n</style>';
const gfonts = /<link rel="preconnect" href="https:\/\/fonts\.googleapis\.com">\s*<link rel="preconnect" href="https:\/\/fonts\.gstatic\.com" crossorigin>\s*<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com[^>]*>/;
if (!gfonts.test(page)) throw new Error('Google Fonts links not found in src/game.html; update scripts/build-web.js');
page = page.replace(gfonts, () => fontCss);
fs.mkdirSync(path.join(out, 'fonts'), { recursive: true });
for (const [, , fn] of fonts) fs.copyFileSync(path.join(fontDir, fn), path.join(out, 'fonts', fn));
for (const f of fs.readdirSync(fontDir)) if (/^OFL-.*\.txt$/.test(f)) fs.copyFileSync(path.join(fontDir, f), path.join(out, 'fonts', f));

fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'index.html'), '<!doctype html>\n<html lang="en"><head></head><body>\n' + page + '\n</body></html>\n');
fs.copyFileSync(require.resolve('three/build/three.min.js'), path.join(out, 'three.min.js'));
for (const [, f, sri] of postFiles) {
  const from = require.resolve('three/examples/js/' + f), to = path.join(out, 'three-examples', f);
  const hash = crypto.createHash('sha384').update(fs.readFileSync(from)).digest('base64');
  if (hash !== sri) throw new Error('three/examples/js/' + f + ' does not match its SRI hash in POST_FILES');
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}
console.log('Built', path.relative(process.cwd(), out));
