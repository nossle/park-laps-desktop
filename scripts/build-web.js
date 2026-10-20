// Builds desktop/app/ from the desktop edition of the game (src/game.html), which has diverged from the
// Lite web version in ../index.html: adds a document skeleton and bundles three.js so the game runs offline.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const src = path.join(root, 'src', 'game.html');
const out = path.join(root, 'app');
const cdn = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';

let page = fs.readFileSync(src, 'utf8');
if (!page.includes(cdn)) throw new Error('three.js CDN tag not found in src/game.html; update scripts/build-web.js');
page = page.replace(cdn, 'three.min.js');

// Bundle the real Cardrona terrain grid and the OpenStreetMap layout into the page;
// the game parses both at runtime when freeroam starts, so the app works offline.
const dataDir = path.join(root, 'src', 'data');
const read = f => { const p = path.join(dataDir, f); if (!fs.existsSync(p)) throw new Error('Missing src/data/' + f); return fs.readFileSync(p, 'utf8'); };
const csv = read('cardrona_real.csv'), layout = read('cardrona_layout.json');
if (!/^Latitude,Longitude,Elevation_m,Normalized_Height/.test(csv)) throw new Error('cardrona_real.csv has an unexpected header');
JSON.parse(layout);
page = page.replace('<script src="three.min.js"></script>',
  '<script id="topo-csv" type="text/plain">\n' + csv.trim() + '\n</script>\n' +
  '<script id="layout-json" type="application/json">' + layout.replace(/</g, '\\u003c') + '</script>\n<script src="three.min.js"></script>');

fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'index.html'), '<!doctype html>\n<html lang="en"><head></head><body>\n' + page + '\n</body></html>\n');
fs.copyFileSync(require.resolve('three/build/three.min.js'), path.join(out, 'three.min.js'));
console.log('Built', path.relative(process.cwd(), out));
