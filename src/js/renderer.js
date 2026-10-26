// Renderer and scene setup.
'use strict';
/* ============================================================
   Renderer / scene
   ============================================================ */
const canvas = document.getElementById('c');
const renderer = (() => {
  try { return new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); }
  catch (e) { showFatal('WebGL isn’t available', 'This game needs WebGL for its 3D graphics. Try another browser, turn on hardware acceleration in your browser settings, or update your graphics drivers.'); throw e; }
})();
// graphics quality: trades terrain detail, shadow resolution, particles and render scale for frame rate.
// fx turns on the graphics FX (post-processing, sky, aerial fog, snow shading, wind); Low keeps the original look.
// maxPx caps the drawing buffer on big windows so the post-processing cost stays bounded.
const QUALITY = {
  low: { ratio: 1, shadow: 1024, bigStep: 14, courseStep: 2, particles: .4 },
  medium: { ratio: 1.5, shadow: 2048, bigStep: 10, courseStep: 1.5, particles: .7, fx: 1, bloomRes: .35, maxPx: 2.4e6 },
  high: { ratio: 2, shadow: 4096, bigStep: 8, courseStep: 1, particles: 1, fx: 2, bloomRes: .5, maxPx: 3.7e6 },
  ultra: { ratio: 2, shadow: 4096, bigStep: 6, courseStep: .75, particles: 1, fx: 3, bloomRes: .8, maxPx: 5.2e6 },
};
let qualityKey = QUALITY[store.get('slpl-quality')] ? store.get('slpl-quality') : 'high';
const Q = () => QUALITY[qualityKey];
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, Q().ratio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputEncoding = THREE.sRGBEncoding;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
// Colours in this file are authored as sRGB hex; convert them once so lighting maths happens in linear space.
const toLin = v => v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4);
function linearize(root, noEnv) {
  root.traverse(o => {
    const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of ms) {
      if (m.userData.lin || m.isShaderMaterial) continue;
      m.userData.lin = true;
      if (m.color) m.color.convertSRGBToLinear();
      if (m.emissive) m.emissive.convertSRGBToLinear();
      if (m.map) { m.map.encoding = THREE.sRGBEncoding; m.map.needsUpdate = true; }
      m.needsUpdate = true;
    }
    const g = o.geometry;
    if (g && g.attributes && g.attributes.color && !g.userData.lin) { g.userData.lin = true; const c = g.attributes.color.array; for (let i = 0; i < c.length; i++) c[i] = toLin(c[i]); g.attributes.color.needsUpdate = true; }
    if (o.isInstancedMesh && o.instanceColor && !o.userData.lin) { o.userData.lin = true; const c = o.instanceColor.array; for (let i = 0; i < c.length; i++) c[i] = toLin(c[i]); o.instanceColor.needsUpdate = true; }
    if (o.isLight && !o.userData.lin) { o.userData.lin = true; o.color.convertSRGBToLinear(); if (o.groundColor) o.groundColor.convertSRGBToLinear(); }
  });
  if (root !== worldGroup && !noEnv) applyEnv(root, true); // riders, ghosts and chairs added later pick up sky reflections too
}
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, .1, 16000);
let worldGroup = new THREE.Group(); scene.add(worldGroup);
let sun, sunTarget, skyMesh, chairs = [], nightLights = [], nightPoles = [], flakes = null, snowMat, snowMatLow = null, snowMatFx = null;

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  if (!(w > 0 && h > 0)) return; // minimised or zero-size window: keep the last good size instead of NaN aspect and empty framebuffers
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, Q().ratio, Q().maxPx ? Math.sqrt(Q().maxPx / (w * h)) : Infinity)); // also follows DPR changes (moving between displays)
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.fov = baseFov(); camera.updateProjectionMatrix();
  if (post) sizePost();
}
window.addEventListener('resize', resize);

function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); return t; }
// GPU cleanup. keepRes() flags a geometry, material or texture that outlives any one scene graph (snow, clouds, the cached ski
// shape...), so disposeObject() leaves it alone. `shared` is an optional Set of further objects to spare (e.g. a rail kit).
const keepRes = x => { if (x && x.userData) x.userData.keep = true; return x; };
function disposeObject(root, shared) {
  if (!root) return;
  const spare = x => !x || (x.userData && x.userData.keep) || (shared && shared.has(x));
  const tex = t => { if (t && t.isTexture && !spare(t)) t.dispose(); };
  root.traverse(o => {
    if (o.isLight && o.shadow) o.shadow.dispose(); // frees the shadow map; the light itself owns no other GPU state
    if (o.isInstancedMesh) o.dispose();
    if (o.isSkinnedMesh && o.skeleton) o.skeleton.dispose(); // its bone texture
    if (o.geometry && !o.isSprite && !spare(o.geometry)) o.geometry.dispose(); // every Sprite shares one quad
    const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of ms) {
      if (spare(m)) continue;
      for (const k in m) if (k !== 'envMap') tex(m[k]); // map, normalMap, emissiveMap, ...; envMap belongs to the sky pass
      if (m.uniforms) for (const k in m.uniforms) tex(m.uniforms[k] && m.uniforms[k].value);
      m.dispose();
    }
  });
}
function snowNormals() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), img = g.createImageData(S, S), h = new Float32Array(S * S);
  const pn = (x, y, per, seed) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const at = (i, j) => hash2(((i % per) + per) % per, ((j % per) + per) % per, seed);
    const a = at(xi, yi), b = at(xi + 1, yi), cc = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * u + (cc - a) * v + (a - b - cc + d) * u * v;
  };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    h[y * S + x] = .7 * pn(u * 8, v * 8, 8, 1) + .35 * pn(u * 32, v * 32, 32, 2) + .18 * pn(u * 96, v * 96, 96, 3) + .06 * Math.sin(u * TAU * 32);
  }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const hx = h[y * S + (x + 1) % S] - h[y * S + (x + S - 1) % S], hy = h[((y + 1) % S) * S + x] - h[((y + S - 1) % S) * S + x];
    let nx = -hx * 2.2, ny = -hy * 2.2, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const k = (y * S + x) * 4; img.data[k] = (nx * .5 + .5) * 255; img.data[k + 1] = (ny * .5 + .5) * 255; img.data[k + 2] = (nz * .5 + .5) * 255; img.data[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return t;
}
let cloudTex = null;
function cloudTexture() {
  if (cloudTex) return cloudTex;
  cloudTex = keepRes(canvasTex(512, 256, (g, w, h) => {
    const r = rng(77);
    for (let i = 0; i < 22; i++) {
      const x = w * (.15 + r() * .7), y = h * (.45 + r() * .25), rad = 40 + r() * 70;
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    }
  }));
  return cloudTex;
}
function snowTexture() {
  const t = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 4) { g.fillStyle = (x / 4) % 2 ? 'rgba(160,185,215,.05)' : 'rgba(255,255,255,0)'; g.fillRect(x, 0, 2, h); }
    const r = rng(9);
    for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${150 + r() * 60},${170 + r() * 50},${200 + r() * 40},${.05 + r() * .12})`; g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2); }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return t;
}
const glowTex = keepRes(canvasTex(128, 128, (g, w) => { const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,240,210,1)'); gr.addColorStop(.25, 'rgba(255,220,160,.55)'); gr.addColorStop(1, 'rgba(255,200,120,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, w); }));

