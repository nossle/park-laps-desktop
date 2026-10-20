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

fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'index.html'), '<!doctype html>\n<html lang="en"><head></head><body>\n' + page + '\n</body></html>\n');
fs.copyFileSync(require.resolve('three/build/three.min.js'), path.join(out, 'three.min.js'));
console.log('Built', path.relative(process.cwd(), out));
