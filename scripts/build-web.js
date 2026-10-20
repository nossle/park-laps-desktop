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

// Bundle the Cardrona terrain grid into the page; the game parses it at runtime when freeroam starts.
const topo = path.join(root, 'src', 'data', 'cardrona_topo_mesh.csv');
if (!fs.existsSync(topo)) throw new Error('Missing src/data/cardrona_topo_mesh.csv');
const csv = fs.readFileSync(topo, 'utf8');
if (!/^Latitude,Longitude,Elevation_m,Normalized_Height/.test(csv)) throw new Error('cardrona_topo_mesh.csv has an unexpected header');
page = page.replace('<script src="three.min.js"></script>', '<script id="topo-csv" type="text/plain">\n' + csv.trim() + '\n</script>\n<script src="three.min.js"></script>');

fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'index.html'), '<!doctype html>\n<html lang="en"><head></head><body>\n' + page + '\n</body></html>\n');
fs.copyFileSync(require.resolve('three/build/three.min.js'), path.join(out, 'three.min.js'));
console.log('Built', path.relative(process.cwd(), out));
