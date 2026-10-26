// World build.
'use strict';
/* ============================================================
   World build
   ============================================================ */
// buildWorldSteps yields {label, p} between its heavy phases: buildWorld drains it at once, buildWorldAsync lets the loading screen repaint
function buildWorld(key) { const it = buildWorldSteps(key); while (!it.next().done); }
const nextPaint = () => new Promise(r => { const t = setTimeout(r, 16); requestAnimationFrame(() => { clearTimeout(t); r(); }); });
function setLoadingProgress(label, p) {
  $('loadingLabel').textContent = label; $('loadPct').textContent = Math.round(p * 100) + '%';
  const bar = $('loading').querySelector('.load-bar'); bar.classList.add('det'); bar.firstChild.style.width = Math.round(p * 100) + '%';
}
async function buildWorldAsync(key, onProgress) {
  const it = buildWorldSteps(key); let last = 0;
  for (let r = it.next(); !r.done; r = it.next()) {
    if (r.value && performance.now() - last > 40) { onProgress(r.value.label, r.value.p); await nextPaint(); last = performance.now(); }
  }
}
function* buildWorldSteps(key) {
  disposeGroup(worldGroup);
  worldGroup = new THREE.Group(); scene.add(worldGroup);
  R = RESORTS[key];
  if (timeOfDay === 'sunset') R = { ...R, ...SUNSET, sunDir: R.big ? [-.92, .27, .28] : SUNSET.sunDir };
  else if (timeOfDay === 'night') R = { ...R, ...NIGHT, fog: R.big ? [0x0c1628, 400, 6000] : NIGHT.fog };
  if (weather !== 'clear') {
    const w = WEATHER[weather](R);
    if (R.night) { for (const k of ['sky', 'sunInt', 'sunCol', 'hemi', 'noClouds', 'shadowK']) delete w[k]; if (w.fog) w.fog = [R.fog[0], w.fog[1], Math.min(w.fog[2], R.fog[2])]; } // keep it night
    R = { ...R, ...w };
  }
  R.tod = timeOfDay + weather; W = R.W; L = R.L; finishZ = -(L - 10);
  kicks = []; rails = []; rollers = []; chairs = []; nightLights = []; nightPoles = []; flakes = null;
  liftSets = []; bigLifts = []; miniBase = null; pipes = [];
  if (R.big) { yield { label: 'Reading the piste map', p: .02 }; buildBigLayout(); }
  for (const f of R.features) if (f.t === 'roll') rollers.push(f.sx !== undefined ? prepFeature({ ...f }) : f);
  for (const f of R.features) if (f.t === 'kick') kicks.push(prepFeature({ ...f, len: f.len ?? (f.Lr + f.T + f.Ll) }));
  for (const f of R.features) if (f.t === 'rail') makeRailData(f);
  pipes = kicks.filter(k => k.style === 'pipe');
  for (const k of pipes) k.fall = (baseH(k.sx, k.sz) - baseH(k.sx + k.fx * k.len, k.sz + k.fz * k.len)) / k.len;
  if (R.big) { valleyY = TOPO.minH - 450; lakeY = valleyY; snowY = TOPO.minH - 250; }
  else { valleyY = coreH(-(L + 90)) - R.bd.valleyDrop; lakeY = valleyY + 25; snowY = coreH(-L) - R.bd.snowDrop; }
  if (FX()) scene.fog = aerialFog();
  else { scene.fog = new THREE.Fog(R.fog[0], R.fog[1], R.fog[2]); scene.fog.color.convertSRGBToLinear(); }
  renderer.setClearColor(R.fog[0]);
  if (!snowMatLow) { snowMatLow = new THREE.MeshStandardMaterial({ map: snowTexture(), normalMap: snowNormals(), normalScale: new THREE.Vector2(.3, .3), vertexColors: true, roughness: .82, metalness: 0 }); keepRes(snowMatLow); keepRes(snowMatLow.map); keepRes(snowMatLow.normalMap); }
  snowMat = FX() ? snowFxMaterial() : snowMatLow;
  addSky(); if (!R.night && !R.noClouds) addClouds(); addLights();
  if (R.big) {
    yield { label: 'Baking the terrain', p: .06 };
    const bake = addBigTerrain(); let r;
    while (!(r = bake.next()).done) yield { label: 'Baking the terrain', p: .06 + .6 * r.value };
    yield { label: 'Shaping the park', p: .68 }; addKickers(); addRails();
    yield { label: 'Raising the surrounding range', p: .74 }; addBigSurround(); addRing();
    yield { label: 'Hanging the lifts', p: .8 }; addBigLifts();
    yield { label: 'Planting trees and rocks', p: .86 }; addBigProps();
    yield { label: 'Building the base area', p: .92 }; addBigFeatures();
  }
  else {
    addCourse(); addKickers(); addRails(); addSurround(); addRing();
    if (R.bd.lake != null) addLake();
    addLift(); addPoles(); addRocks(); addBanners(); addEdgeScrub();
  }
  if (R.big) yield { label: 'Finishing up', p: .97 };
  if (R.night) addNight();
  if (R.snowing && !R.night) addSnowfall(R.snowAmt || 1.6);
  linearize(worldGroup);
  sprayMat.uniforms.uColor.value.set(R.night ? 0xaab8d8 : 0xffffff);
  trailMat.color.set(R.night ? 0x1c2433 : 0x4f6788).convertSRGBToLinear(); trailMat.opacity = R.night ? .2 : .1;
  if (FX()) {
    // lamps, town lights and stars go HDR so the bloom picks them up
    worldGroup.traverse(o => { const m = o.material; if (m && m.userData && m.userData.hdr && !m.userData.hdrOn) { m.color.multiplyScalar(m.userData.hdr); m.userData.hdrOn = true; } });
    setFxLook(); applyGrade();
  }
  for (const o of scene.children) applyEnv(o, o !== worldGroup);
}

function addSky() {
  if (FX()) return addSkyFx();
  const top = new THREE.Color(R.sky[0]), bot = new THREE.Color(R.sky[1]), sc = new THREE.Color(R.sky[2]);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: top }, bottom: { value: bot }, sunCol: { value: sc }, sunDir: { value: new THREE.Vector3(...R.sunDir).normalize() }, night: { value: R.night ? 1 : 0 } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 bottom; uniform vec3 sunCol; uniform vec3 sunDir; uniform float night; varying vec3 vDir;
      void main(){ vec3 d = normalize(vDir); float h = clamp(d.y*1.5+0.06,0.0,1.0); vec3 c = mix(bottom, top, pow(h,0.55));
        float s = max(dot(d, normalize(sunDir)),0.0);
        float disc = night > 0.5 ? smoothstep(0.9993,0.9996,s) : pow(s,900.0)*1.6;
        c += sunCol*(disc + pow(s,10.0)*(night>0.5?0.04:0.22));
        gl_FragColor = vec4(c,1.0); }`
  });
  skyMesh = new THREE.Mesh(new THREE.SphereGeometry(9000, 32, 16), mat);
  skyMesh.renderOrder = -1; worldGroup.add(skyMesh);
  if (R.night) {
    const N = 1600, p = new Float32Array(N * 3), r = rng(4);
    for (let i = 0; i < N; i++) { const a = r() * TAU, y = .05 + r() * .95, rr = Math.sqrt(1 - y * y); p[i * 3] = Math.cos(a) * rr * 8500; p[i * 3 + 1] = y * 8500; p[i * 3 + 2] = Math.sin(a) * rr * 8500; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xdfe8ff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: .85 }));
    skyMesh.add(stars);
  }
}
// weather: falling snow (closer fog, soft light) or flat light (overcast, almost no shadow)
const WX_VIP = ['powder', 'slush', 'storm'];
let weather = (w => ['snow', 'flat'].includes(w) || (vip && WX_VIP.includes(w)) ? w : 'clear')(store.get('slpl-weather'));
const skyClear = () => weather === 'clear' || weather === 'powder' || weather === 'slush';
const WEATHER = {
  snow: r => ({ snowing: true, shadowK: .35, sky: [0x8a97ab, 0xc9d1dc, 0xffffff], sunInt: r.sunInt * .45, hemi: [0xdfe6f2, 0x5a6070, .8], fog: [0xc3cbd6, 120, r.big ? 1600 : 900], noClouds: true }),
  flat: r => ({ shadowK: .2, sky: [0xaab3c0, 0xdfe3e8, 0xffffff], sunInt: r.sunInt * .3, hemi: [0xf2f4f7, 0x7a7f8a, .95], fog: [0xdde2e8, 300, r.big ? 3500 : 2200], noClouds: true }),
  // VIP: a bluebird powder day (deep, slower snow and big sprays), spring slush (warm, sticky) and a whiteout storm
  powder: r => ({ powder: true, sprayK: 2.2, snowK: .16, sky: [0x1d5bb5, 0xd6e9fb, 0xfff6e2], sunInt: r.sunInt * 1.08, fog: [0xdbe8f5, 900, r.big ? 9000 : 6000] }),
  slush: r => ({ slush: true, sprayK: 1.4, snowK: .3, sky: [0x5d8ccc, 0xe9edf0, 0xfff1d6], sunCol: 0xfff0d8, sunInt: r.sunInt * 1.12, hemi: [0xf4ecdf, 0x6d665c, .7], fog: [0xe6e4dc, 600, r.big ? 6500 : 4200] }),
  storm: r => ({ snowing: true, storm: true, snowAmt: 3.2, sprayK: 1.6, snowK: .1, shadowK: .15, sky: [0x5d6878, 0xa8b1bd, 0xdfe5ec], sunInt: r.sunInt * .3, hemi: [0xcfd6e2, 0x4a505c, .85], fog: [0xa9b2be, 40, r.big ? 700 : 420], noClouds: true }),
};
// sunset: a low sun in the west, warm light and a long orange sky; applied over any resort
let timeOfDay = (t => t === 'sunset' || (vip && t === 'night') ? t : 'day')(store.get('slpl-tod'));
// VIP night riding on any course or mountain: moonlight, stars and floodlit runs
const NIGHT = { night: true, sky: [0x02060f, 0x14223d, 0x9fb4ff], sunDir: [-.3, .75, .4], sunInt: .32, sunCol: 0x8ea6ff, hemi: [0x40507a, 0x0a0d16, .55], fog: [0x0c1628, 250, 3600] };
const SUNSET = { night: false, sky: [0x253a73, 0xffa25a, 0xff8a4a], sunDir: [-.9, .2, -.38], sunCol: 0xffc9a0, sunInt: 1.15, hemi: [0xb9b2e6, 0x4a3f63, .62], fog: [0xe9a07c, 700, 8000] };
function addClouds() {
  const r = rng(R.code.charCodeAt(0) * 3 + 1), tex = cloudTexture();
  for (let i = 0; i < 16; i++) {
    const a = r() * TAU, d = 2600 + r() * 2400, wdt = 900 + r() * 1400;
    const op = .45 + r() * .35;
    const s = new THREE.Sprite(FX() ? cloudFxMat(op) : new THREE.SpriteMaterial({ map: tex, color: timeOfDay === 'sunset' ? 0xffb48a : 0xffffff, transparent: true, opacity: op, fog: false, depthWrite: false }));
    const cx = Math.cos(a) * d, cz = (R.big ? 0 : -L / 2) + Math.sin(a) * d;
    const ground = Math.max(R.big ? bigRaw(cx, cz) : surroundH(cx, cz), R.big ? TOPO.maxH : 0, valleyY + 900);
    s.position.set(cx, ground + 500 + wdt * .2 + r() * 800, cz); s.scale.set(wdt, wdt * .4, 1);
    worldGroup.add(s);
  }
}
function addLights() {
  const hemi = new THREE.HemisphereLight(R.hemi[0], R.hemi[1], R.hemi[2] * (R.night ? .62 : .4)); worldGroup.add(hemi);
  sun = new THREE.DirectionalLight(R.sunCol, R.sunInt * (R.night ? .82 : 1.05));
  sun.castShadow = true; sun.shadow.mapSize.set(Q().shadow, Q().shadow);
  const sc = sun.shadow.camera; sc.left = -60; sc.right = 60; sc.top = 60; sc.bottom = -60; sc.near = 1; sc.far = 400;
  sun.shadow.bias = -.0006; sun.shadow.normalBias = .02;
  sunTarget = new THREE.Object3D(); worldGroup.add(sunTarget); sun.target = sunTarget; worldGroup.add(sun);
}
function addCourse() {
  const xs = [...range(-(W / 2 + 24), -W / 2, 2).slice(0, -1), ...range(-W / 2, W / 2, W > 80 ? 1.5 : 1).slice(0, -1), ...range(W / 2, W / 2 + 24, 2)];
  const zs = range(40, -(L + 70), -Q().courseStep);
  const tint = R.night ? [.86, .9, .97] : [.9, .92, .95];
  const g = gridMesh(xs, zs, baseH, (x, z, y, c) => {
    const ax = Math.abs(x) - W / 2;
    const n = vnoise(x / 7, z / 7, 3) * .025;
    if (ax > 0) { const k = Math.min(1, ax / 6); c.setRGB(tint[0] * (1 - .07 * k) + n, tint[1] * (1 - .045 * k) + n, tint[2] + n); }
    else c.setRGB(tint[0] + n, tint[1] + n, tint[2] + n);
    return 1 - clamp(ax / 3, 0, 1); // groomed course, wind-blown banks
  }, 1 / 3);
  const m = new THREE.Mesh(g, snowMat); m.receiveShadow = true; worldGroup.add(m);
}
function addKickers() { for (const k of kicks) addKickerMesh(k); }
function latticeBase(k, half) {
  const nl = Math.ceil(half * 2) + 3, nd = Math.ceil(k.len) + 3, l0 = -half - 1, d0 = -1, grid = new Float32Array(nl * nd);
  for (let j = 0; j < nd; j++) for (let i = 0; i < nl; i++) { const l = l0 + i, d = d0 + j; grid[j * nl + i] = baseH(k.sx + k.rx * l + k.fx * d, k.sz + k.rz * l + k.fz * d); }
  return (x, z) => {
    const dx = x - k.sx, dz = z - k.sz, l = dx * k.rx + dz * k.rz, d = dx * k.fx + dz * k.fz;
    const fi = clamp(l - l0, 0, nl - 1.001), fj = clamp(d - d0, 0, nd - 1.001), i = fi | 0, j = fj | 0, u = fi - i, v = fj - j, o = j * nl + i;
    return (grid[o] * (1 - u) + grid[o + 1] * u) * (1 - v) + (grid[o + nl] * (1 - u) + grid[o + nl + 1] * u) * v;
  };
}
function addKickerMesh(k) {
  const dye = new THREE.Color(0x2f8cff), knuckle = new THREE.Color(0xff6b2c), rock = new THREE.Color(R.bd.rock), natural = new THREE.Color(.93, .96, 1);
  {
    const half = k.w / 2 + k.taper;
    const ls = range(-half, half, k.style === 'onramp' ? .2 : k.style === 'pipe' ? .25 : .35);
    const ds = range(0, k.len, k.style === 'pipe' ? .6 : .25); if (k.lipDrop > 0 || k.style === 'cliff' || k.style === 'onramp' || k.shape === 'stepup') { ds.push(k.Lr - .01, k.Lr + .01); }
    ds.sort((a, b) => a - b);
    // on the big maps the ground under a feature is smooth over ~5 m, so sample it on a 1 m lattice in the feature's own frame
    // and interpolate: addKickers was the biggest slice of the build after the terrain bake (a 200 m pipe is ~70k vertices)
    const base = R.big ? latticeBase(k, half) : baseH;
    const g = gridMesh(ls, ds, (x, z) => base(x, z) + kickH(k, x, z) + .03, (x, z, y, c, l, d) => {
      const ax = Math.abs(l) - k.w / 2;
      c.setRGB(.93, .95, .98);
      if (k.style === 'pipe') {
        const u = Math.abs(l) - k.flatW / 2;
        if (u >= k.r && u < k.r + .45) c.copy(dye); // coping line along the deck edge
        else if (u > 0 && u < k.r) c.setRGB(.88, .92, .98);
        else if (u <= 0) c.setRGB(.86, .89, .94);
      } else if (k.style === 'park' || k.style === 'onramp') {
        if (d > k.Lr - .6 && d <= k.Lr + .02 && ax < .25) c.copy(dye);
        else if (k.style === 'park' && d > k.Lr + k.T && d < k.Lr + k.T + .5 && ax < .25 && Math.floor(l * 1.2) % 2 === 0) c.copy(knuckle);
        else if (ax > 0) c.setRGB(.82, .86, .93);
      } else if (k.style === 'cliff') {
        const p = kickProfile(k, d);
        const face = (d > k.Lr + k.T - .05 && p > .15) || (ax > .1 && p > .8);
        if (face) { const n = .75 + .35 * vnoise(x * 1.3, y * 1.3, 8); c.setRGB(rock.r * n, rock.g * n, rock.b * n); }
      } else c.copy(natural);
      return k.style === 'natural' || k.style === 'cliff' ? .3 : .7; // shaped features are smooth, natural hits wind-blown
    }, 1 / 3, (l, d) => [k.sx + k.rx * l + k.fx * d, k.sz + k.rz * l + k.fz * d]);
    const m = new THREE.Mesh(g, snowMat); m.receiveShadow = true; m.castShadow = k.H > .8; worldGroup.add(m);
    if (k.style === 'park') dressKicker(k);
  }
}
// park dressing: flags either side of the lip and a size sign on the approach
const flagCols = [0xff6b2c, 0x3aa6ff, 0xffd34d];
function dressKicker(k) {
  const pole = new THREE.MeshStandardMaterial({ color: 0x2a2e38, roughness: .6 });
  const flagM = new THREE.MeshStandardMaterial({ color: flagCols[Math.abs(Math.round(k.sz)) % 3], roughness: .7, side: THREE.DoubleSide });
  for (const side of [-1, 1]) {
    const l = side * (k.w / 2 + k.taper + .6), d = k.Lr, x = k.sx + k.rx * l + k.fx * d, z = k.sz + k.rz * l + k.fz * d, y = H(x, z);
    const p = new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, 2.2, 5), pole); p.position.set(x, y + 1.1, z); worldGroup.add(p);
    const f = new THREE.Mesh(new THREE.PlaneGeometry(.7, .45), flagM); f.position.set(x + k.rx * side * .35, y + 1.95, z + k.rz * side * .35); f.rotation.y = -k.a; worldGroup.add(f);
  }
  if (R.big) return;
  const label = k.size === 'XXL' ? 'XXL' : k.size;
  const tex = canvasTex(256, 256, (g, w) => { g.fillStyle = '#0d1826'; g.fillRect(0, 0, w, w); g.fillStyle = '#ff6b2c'; g.fillRect(10, 10, w - 20, w - 20); g.fillStyle = '#0d1826'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `900 ${label.length > 3 ? 66 : 150}px "Big Shoulders Display", Impact, sans-serif`; g.fillText(label, w / 2, w / 2 + 8); });
  const l = -(k.w / 2 + k.taper + 2), d = -14, x = k.sx + k.rx * l + k.fx * d, z = k.sz + k.rz * l + k.fz * d, y = H(x, z);
  const s = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
  s.position.set(x, y + 2.2, z); s.rotation.y = -k.a; worldGroup.add(s);
  const p = new THREE.Mesh(new THREE.CylinderGeometry(.05, .05, 1.6, 6), pole); p.position.set(x, y + .8, z); worldGroup.add(p);
}
function addRails() {
  const metal = new THREE.MeshStandardMaterial({ color: 0xc9d2dc, metalness: .75, roughness: .32 });
  const boxTop = new THREE.MeshStandardMaterial({ color: 0xe8edf2, metalness: .3, roughness: .4 });
  const boxSide = new THREE.MeshStandardMaterial({ color: R.night ? 0x2bd1ff : 0x1f6fd6, roughness: .6 });
  const leg = new THREE.MeshStandardMaterial({ color: 0x3a4250, roughness: .7, metalness: .3 });
  const cyl = new THREE.CylinderGeometry(.05, .05, 1, 10); cyl.rotateX(Math.PI / 2);
  const legG = new THREE.CylinderGeometry(.045, .045, 1, 6); legG.translate(0, .5, 0);
  railKit = { metal, boxTop, boxSide, leg, cyl, legG };
  for (const r of rails) addRailMesh(r);
}
let railKit = null;
function addRailMesh(r) {
  const { metal, boxTop, boxSide, leg, cyl, legG } = railKit;
  {
    for (let i = 0; i < r.pts.length - 1; i++) {
      const a = r.pts[i], b = r.pts[i + 1];
      const A = new THREE.Vector3(r.sx + r.fx * a.s, a.y, r.sz + r.fz * a.s), B = new THREE.Vector3(r.sx + r.fx * b.s, b.y, r.sz + r.fz * b.s);
      const len = A.distanceTo(B), mid = A.clone().add(B).multiplyScalar(.5);
      if (r.box) {
        const top = new THREE.Mesh(new THREE.BoxGeometry(.5, .05, len + .02), boxTop);
        top.position.copy(mid); top.position.y -= .025; top.lookAt(B.x, B.y - .025, B.z); top.castShadow = true; worldGroup.add(top);
        const side = new THREE.Mesh(new THREE.BoxGeometry(.46, .3, len + .02), boxSide);
        side.position.copy(mid); side.position.y -= .2; side.lookAt(B.x, B.y - .2, B.z); side.castShadow = true; worldGroup.add(side);
      } else {
        const m = new THREE.Mesh(cyl, metal); m.position.copy(mid); m.lookAt(B); m.scale.z = len; m.castShadow = true; worldGroup.add(m);
      }
    }
    const n = Math.max(2, Math.ceil(r.len / 2.6));
    for (let i = 0; i <= n; i++) {
      const s = r.len * i / n, x = r.sx + r.fx * s, z = r.sz + r.fz * s, y = railAt(r, s).y - (r.box ? .3 : .05), g = baseH(x, z) - .2;
      if (y - g < .1) continue;
      const m = new THREE.Mesh(legG, leg); m.position.set(x, g, z); m.scale.y = y - g; m.castShadow = true; worldGroup.add(m);
    }
  }
}
function surroundColor() {
  const land = new THREE.Color(R.bd.land), rock = new THREE.Color(R.bd.rock), snow = new THREE.Color(R.night ? 0xc4cde0 : 0xf4f7fb), beach = new THREE.Color(R.night ? 0x111317 : 0x6c6a5e);
  return (x, z, y, c) => {
    const e = 6, sx = surroundH(x + e, z) - surroundH(x - e, z), sz = surroundH(x, z + e) - surroundH(x, z - e);
    const steep = Math.hypot(sx, sz) / (2 * e);
    const n = vnoise(x / 70, z / 70, 21);
    const snowAmt = smooth(snowY - 60, snowY + 60, y + n * 140) * (1 - smooth(.7, 1.3, steep) * .75);
    c.copy(steep > .9 ? rock : land).lerp(snow, snowAmt);
    if (R.bd.lake != null && y < lakeY + 6) c.copy(beach);
    const v = 1 + vnoise(x / 25, z / 25, 5) * .06; c.multiplyScalar(v);
  };
}
function addSurround() {
  const inner = W / 2 + 70;
  const xs = [...range(-2400, -inner, 60).slice(0, -1), ...range(-inner, -(W / 2 + 24), 4).slice(0, -1), ...range(-(W / 2 + 24), W / 2 + 24, 8).slice(0, -1), ...range(W / 2 + 24, inner, 4).slice(0, -1), ...range(inner, 2400, 60)];
  const zs = [...range(1600, 60, -40).slice(0, -1), ...range(60, -(L + 140), -10).slice(0, -1), ...range(-(L + 140), -(L + 3600), -40)];
  const g = gridMesh(xs, zs, surroundH, surroundColor(), 0);
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95 }));
  m.receiveShadow = false; worldGroup.add(m);
}
function addRing() {
  const NA = 240, NR = 9, R0 = R.big ? 3200 : 2800, R1 = R.big ? 5200 : 4800, cx = 0, cz = R.big ? 0 : -L / 2;
  const pos = [], col = [], idx = [];
  const style = R.bd.style;
  const rock = new THREE.Color(style === 'night' ? 0x0d1220 : R.bd.rock), land = new THREE.Color(style === 'night' ? 0x0f1424 : R.bd.land), snow = new THREE.Color(style === 'night' ? 0x3a4766 : 0xf3f6fa);
  const peak = style === 'rounded' ? 950 : style === 'alps' ? 1700 : style === 'jagged' ? 1500 : 1300;
  const c = new THREE.Color();
  for (let i = 0; i <= NA; i++) {
    const a = i / NA * TAU;
    for (let j = 0; j <= NR; j++) {
      const r = R0 + (R1 - R0) * j / NR, t = j / NR;
      const env = Math.pow(Math.sin(Math.PI * t), .7);
      const nx = Math.cos(a) * r / 900, nz = Math.sin(a) * r / 900;
      let h;
      if (style === 'rounded') h = (.45 + .55 * (fbm(nx, nz, 4, 3) * .5 + .5)) * peak;
      else if (style === 'alps') h = Math.pow(ridged(nx * .75, nz * .75, 5, 7), 1.3) * peak + 150;
      else if (style === 'jagged') h = Math.pow(ridged(nx * 1.3, nz * 1.3, 6, 11), 1.2) * peak + 80;
      else h = ridged(nx * 1.2, nz * 1.2, 5, 13) * peak;
      h *= env;
      const y = valleyY - 60 + h;
      pos.push(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r);
      const sl = smooth(peak * (style === 'rounded' ? .55 : .26), peak * (style === 'rounded' ? .7 : .4), h + vnoise(nx * 6, nz * 6, 4) * peak * .12);
      c.copy(h > peak * .25 && style !== 'rounded' ? rock : land).lerp(snow, sl);
      col.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < NA; i++) for (let j = 0; j < NR; j++) {
    const a = i * (NR + 1) + j, b = a + 1, c2 = a + NR + 1, d = c2 + 1;
    idx.push(a, c2, b, b, c2, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  // smooth-shaded under the graphics FX so the far ranges don't stripe through the aerial haze
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: !FX(), roughness: 1, side: THREE.DoubleSide }));
  worldGroup.add(m);
}
function addLake() {
  const g = new THREE.PlaneGeometry(20000, 20000); g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: R.bd.lake, roughness: .22, metalness: .35 }));
  m.position.set(0, lakeY, -L - 2500); worldGroup.add(m);
}
function addLift() {
  const xL = W / 2 + 36, gy = surroundH;
  const towerMat = new THREE.MeshStandardMaterial({ color: 0x59606b, metalness: .5, roughness: .5 });
  const chairMat = new THREE.MeshStandardMaterial({ color: R.night ? 0x2a3140 : 0x30353f, roughness: .6 });
  const seatMat = new THREE.MeshStandardMaterial({ color: R.jacket, roughness: .7 });
  const tops = [];
  for (const z of range(90, -(L + 40), -70)) {
    const y0 = gy(xL, z);
    const t = new THREE.Mesh(new THREE.CylinderGeometry(.3, .4, 12, 8), towerMat); t.position.set(xL, y0 + 6, z); t.castShadow = true; worldGroup.add(t);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(4, .3, .4), towerMat); arm.position.set(xL, y0 + 12, z); worldGroup.add(arm);
    tops.push(new THREE.Vector3(xL, y0 + 11.8, z));
  }
  tops.reverse(); // bottom → top
  const lineMat = new THREE.LineBasicMaterial({ color: 0x20242b });
  for (const off of [-1.6, 1.6]) {
    const pts = tops.map(p => new THREE.Vector3(p.x + off, p.y, p.z));
    worldGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lineMat));
    const seg = []; let total = 0; for (let i = 0; i < pts.length - 1; i++) { const l = pts[i].distanceTo(pts[i + 1]); seg.push(l); total += l; }
    const count = Math.floor(total / 32);
    for (let i = 0; i < count; i++) {
      const ch = new THREE.Group();
      const hang = new THREE.Mesh(new THREE.BoxGeometry(.06, 2.2, .06), chairMat); hang.position.y = -1.1; ch.add(hang);
      const seat = new THREE.Mesh(new THREE.BoxGeometry(2.2, .14, .6), seatMat); seat.position.y = -2.2; ch.add(seat);
      const back = new THREE.Mesh(new THREE.BoxGeometry(2.2, .7, .1), chairMat); back.position.set(0, -1.9, off < 0 ? .3 : -.3); ch.add(back);
      worldGroup.add(ch);
      chairs.push({ obj: ch, pts, seg, total, u: total * i / count, dir: off < 0 ? 1 : -1 });
    }
  }
}
function polyAt(line, u, out) {
  u = clamp(u, 0, line.total); let i = 0;
  while (i < line.seg.length - 1 && u > line.seg[i]) { u -= line.seg[i]; i++; }
  return out.lerpVectors(line.pts[i], line.pts[i + 1], clamp(u / line.seg[i], 0, 1));
}
// polyAt for chairs that move a little each frame: starts from the segment found last time instead of walking from the start
function polyAtHint(line, u, out, i) {
  const cum = line.cum || (line.cum = line.seg.reduce((a, l) => (a.push(a[a.length - 1] + l), a), [0])), last = line.seg.length - 1;
  u = clamp(u, 0, line.total); if (i > last) i = last;
  while (i > 0 && u < cum[i]) i--;
  while (i < last && u > cum[i + 1]) i++;
  out.lerpVectors(line.pts[i], line.pts[i + 1], clamp((u - cum[i]) / line.seg[i], 0, 1));
  return i;
}
function chairPos(c) {
  let u = ((c.u % c.total) + c.total) % c.total, i = 0;
  while (i < c.seg.length - 1 && u > c.seg[i]) { u -= c.seg[i]; i++; }
  const t = clamp(u / c.seg[i], 0, 1);
  c.obj.position.lerpVectors(c.pts[i], c.pts[i + 1], t);
}
// the course edge is lined with tussock (and wilding pines lower down at Coronet and Treble Cone);
// riding into it ends the run
function addEdgeScrub() {
  const r = rng(R.code.charCodeAt(0) * 17), tuss = [], trees = [];
  const pines = R.key === 'coronet' || R.key === 'treble';
  for (let z = 30; z > -(L + 60); z -= 1.6) for (const side of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const ax = 2.6 + Math.pow(r(), 1.4) * 22, x = side * (W / 2 + ax), zz = z + (r() - .5) * 1.6;
      tuss.push([x, zz, .55 + r() * .7, r()]);
    }
    if (pines && r() < .16) { const ax = 6 + r() * 18; trees.push([side * (W / 2 + ax), z + (r() - .5) * 3, 5 + r() * 7]); }
  }
  const tg = new THREE.ConeGeometry(.5, 1, 7, 1, true); tg.translate(0, .5, 0);
  const tm = new THREE.InstancedMesh(tg, new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide }), tuss.length);
  const o = new THREE.Object3D(), c = new THREE.Color(), gold = new THREE.Color(R.night ? 0x5c5136 : 0xb8994e), olive = new THREE.Color(R.night ? 0x3d3f2b : 0x8a8a4a);
  tuss.forEach(([x, z, sz, v], i) => {
    o.position.set(x, H(x, z) - .05, z); o.rotation.set((v - .5) * .3, v * 6, 0); o.scale.set(sz * 1.3, sz * (.8 + v * .5), sz * 1.3); o.updateMatrix(); tm.setMatrixAt(i, o.matrix);
    tm.setColorAt(i, c.copy(gold).lerp(olive, v).multiplyScalar(.85 + v * .3));
  });
  tm.castShadow = true; tm.receiveShadow = true; worldGroup.add(tm);
  if (FX()) sway(tm, 2.2, .08);
  if (!trees.length) return;
  const crown = new THREE.ConeGeometry(1, 1, 8); crown.translate(0, .5, 0);
  const trunk = new THREE.CylinderGeometry(.12, .18, 1, 6); trunk.translate(0, .5, 0);
  const cm = new THREE.InstancedMesh(crown, new THREE.MeshStandardMaterial({ color: R.night ? 0x10241a : 0x24402c, roughness: .9, flatShading: true }), trees.length);
  const km = new THREE.InstancedMesh(trunk, new THREE.MeshStandardMaterial({ color: 0x4a3626, roughness: 1 }), trees.length);
  trees.forEach(([x, z, h], i) => {
    const y = H(x, z);
    o.rotation.set(0, i, 0);
    o.position.set(x, y + h * .22, z); o.scale.set(h * .32, h * .82, h * .32); o.updateMatrix(); cm.setMatrixAt(i, o.matrix);
    o.position.set(x, y - .2, z); o.scale.set(1, h * .3, 1); o.updateMatrix(); km.setMatrixAt(i, o.matrix);
  });
  cm.castShadow = true; km.castShadow = true; worldGroup.add(cm, km);
  if (FX()) sway(cm, .9, .03);
}
function addPoles() {
  const g = new THREE.CylinderGeometry(.035, .035, 1.8, 6);
  const m = new THREE.MeshStandardMaterial({ roughness: .6 });
  const list = [];
  for (let z = 0; z > -(L + 40); z -= 14) for (const sx of [-1, 1]) list.push([sx * (W / 2 + 1.2), z]);
  const im = new THREE.InstancedMesh(g, m, list.length);
  const mt = new THREE.Matrix4(), cA = new THREE.Color(0xff6b2c), cB = new THREE.Color(0x15171c);
  list.forEach(([x, z], i) => { mt.makeTranslation(x, H(x, z) + .9, z); im.setMatrixAt(i, mt); im.setColorAt(i, (i >> 1) % 2 ? cA : cB); });
  worldGroup.add(im);
}
function addRocks() {
  const r = rng(R.code.charCodeAt(0) * 7);
  const g = new THREE.DodecahedronGeometry(1, 0);
  const m = new THREE.MeshStandardMaterial({ color: R.bd.rock, flatShading: true, roughness: 1 });
  const items = [];
  for (let i = 0; i < R.rocks; i++) {
    const side = r() < .5 ? -1 : 1, ax = 5 + r() * 18, x = side * (W / 2 + ax), z = 30 - r() * (L + 80);
    items.push([x, H(x, z), z, .6 + r() * 2.2]);
  }
  for (const k of kicks) if (k.style === 'cliff') {
    const zFace = k.z - (k.Lr + k.T) - .4;
    for (let x = k.x - k.w / 2; x <= k.x + k.w / 2; x += 1.6 + r() * 1.5) items.push([x, baseH(x, zFace), zFace, .5 + r() * .8]);
  }
  const im = new THREE.InstancedMesh(g, m, items.length);
  const o = new THREE.Object3D();
  items.forEach(([x, y, z, s], i) => { o.position.set(x, y - s * .25, z); o.rotation.set(r() * 3, r() * 3, r() * 3); o.scale.set(s * (.8 + r() * .6), s * (.5 + r() * .4), s * (.8 + r() * .6)); o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
  im.castShadow = true; im.receiveShadow = true; worldGroup.add(im);
}
function addBanners() {
  const post = new THREE.MeshStandardMaterial({ color: 0x23272f, roughness: .6 });
  const make = (z, text, sub, bg, fg, half) => {
    const tex = canvasTex(1024, 160, (g, w, h) => {
      g.fillStyle = bg; g.fillRect(0, 0, w, h);
      g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '900 96px "Big Shoulders Display", Impact, sans-serif'; g.fillText(text, w / 2, 70);
      g.font = '700 28px "Barlow Semi Condensed", Arial, sans-serif'; g.fillText(sub, w / 2, 135);
    });
    const y = H(0, z);
    const b = new THREE.Mesh(new THREE.PlaneGeometry(half * 2, half * 2 * 160 / 1024), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, fog: true }));
    b.position.set(0, y + 7, z); worldGroup.add(b);
    for (const sx of [-1, 1]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(.18, .18, 8, 8), post); p.position.set(sx * half, H(sx * half, z) + 4, z); p.castShadow = true; worldGroup.add(p); }
  };
  make(-22, 'DROP IN', R.name.toUpperCase() + ' · PARK LAP', '#ff6b2c', '#1b0c04', 11);
  make(finishZ, 'FINISH', 'BANK YOUR COMBO', '#f2f6fa', '#0d1826', 13);
}
function addNight() {
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2a2e38, roughness: .6 });
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff2d0 });
  const spriteMat = new THREE.SpriteMaterial({ map: glowTex, color: 0xffd9a0, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  lampMat.userData.hdr = 6; spriteMat.userData.hdr = 1.15; // HDR boost under the graphics FX, so the floodlights bloom
  if (R.big) { addBigNightLamps(poleMat, lampMat, spriteMat); return; }
  let side = 1;
  for (let z = -10; z > -(L + 40); z -= 48) {
    const x = side * (W / 2 + 4), y0 = H(x, z);
    const p = new THREE.Mesh(new THREE.CylinderGeometry(.15, .2, 15, 6), poleMat); p.position.set(x, y0 + 7.5, z); worldGroup.add(p);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.4, .5, .9), lampMat); lamp.position.set(x - side * .6, y0 + 15, z); worldGroup.add(lamp);
    const s = new THREE.Sprite(spriteMat); s.scale.set(11, 11, 1); s.position.copy(lamp.position); worldGroup.add(s);
    nightPoles.push(new THREE.Vector3(x - side * 1.2, y0 + 14.5, z));
    side = -side;
  }
  for (let i = 0; i < 8; i++) { const l = new THREE.PointLight(0xffe2b0, 1.7, 80, 1.3); l.position.set(0, -9999, 0); worldGroup.add(l); nightLights.push(l); }
  // Queenstown lights down by the lake
  const N = 1400, p = new Float32Array(N * 3), r = rng(31); let n = 0;
  for (let tries = 0; tries < N * 6 && n < N; tries++) {
    const x = -1500 + r() * 1700, z = -(L + 1500) - r() * 1300, y = surroundH(x, z);
    if (y < lakeY + 4 || y > lakeY + 160) continue;
    p[n * 3] = x; p[n * 3 + 1] = y + 3; p[n * 3 + 2] = z; n++;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p.slice(0, n * 3), 3));
  const town = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffc777, size: 2.2, sizeAttenuation: false, fog: false }));
  town.material.userData.hdr = 3; worldGroup.add(town);
  addSnowfall(R.snowing ? (R.snowAmt || 1.6) : 1);
}
function addBigNightLamps(poleMat, lampMat, glowMat) {
  // floodlights every 75 m down each named run, alternating sides; the nearest few carry real point lights
  const spots = [];
  for (const r of R.runs) {
    if (!r.name || r.w.length < 2) continue;
    let acc = 0, next = 25, side = 1;
    for (let i = 1; i < r.w.length && spots.length < 560; i++) {
      const [ax, az] = r.w[i - 1], [bx, bz] = r.w[i], Ls = Math.hypot(bx - ax, bz - az); if (!Ls) continue;
      const ux = (bx - ax) / Ls, uz = (bz - az) / Ls;
      while (next <= acc + Ls && spots.length < 560) { const s0 = next - acc; spots.push([ax + ux * s0 - uz * side * 13, az + uz * s0 + ux * side * 13, side, ux, uz]); side = -side; next += 75; }
      acc += Ls;
    }
  }
  const poleG = new THREE.CylinderGeometry(.15, .2, 12, 6); poleG.translate(0, 6, 0);
  const poles = new THREE.InstancedMesh(poleG, poleMat, spots.length), lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(1.4, .5, .9), lampMat, spots.length);
  const o = new THREE.Object3D(), gp = new Float32Array(spots.length * 3);
  spots.forEach(([x, z, side, ux, uz], i) => {
    const y = baseH(x, z); o.position.set(x, y, z); o.rotation.set(0, 0, 0); o.updateMatrix(); poles.setMatrixAt(i, o.matrix);
    const lx = x + uz * side * .6, lz = z - ux * side * .6; o.position.set(lx, y + 12, lz); o.rotation.y = Math.atan2(ux, uz); o.updateMatrix(); lamps.setMatrixAt(i, o.matrix);
    gp.set([lx, y + 12, lz], i * 3); nightPoles.push(new THREE.Vector3(lx, y + 11.5, lz));
  });
  poles.castShadow = true; worldGroup.add(poles, lamps);
  const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.BufferAttribute(gp, 3));
  const glow = new THREE.Points(gg, new THREE.PointsMaterial({ map: glowMat.map, color: 0xffd9a0, size: 12, sizeAttenuation: true, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  glow.material.userData.hdr = 1.15; worldGroup.add(glow);
  for (let i = 0; i < 10; i++) { const l = new THREE.PointLight(0xffe2b0, 1.8, 90, 1.3); l.position.set(0, -9999, 0); worldGroup.add(l); nightLights.push(l); }
  addSnowfall(R.snowing ? (R.snowAmt || 1.6) : 1);
}
let flakeTex = null;
function addSnowfall(k) {
  const F = Math.round(1800 * k * (qualityKey === 'low' ? .5 : 1)), fp = new Float32Array(F * 3), fr = rng(5);
  for (let i = 0; i < F; i++) { fp[i * 3] = (fr() - .5) * 70; fp[i * 3 + 1] = (fr() - .5) * 40; fp[i * 3 + 2] = (fr() - .5) * 70; }
  const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.BufferAttribute(fp, 3));
  if (!flakeTex) flakeTex = keepRes(canvasTex(64, 64, (g, w) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.45, 'rgba(255,255,255,.7)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, w); }));
  flakes = new THREE.Points(fg, new THREE.PointsMaterial({ map: flakeTex, color: 0xdfe6ff, size: k > 1 ? .14 : .1, transparent: true, opacity: .9, depthWrite: false }));
  flakes.frustumCulled = false; worldGroup.add(flakes);
}

