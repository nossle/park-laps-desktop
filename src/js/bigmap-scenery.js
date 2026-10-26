// Big-map scenery: lifts, real buildings, barriers and backcountry features.
'use strict';
/* ----- big-map scenery ----- */
let bigLifts = [], liftSets = [];
const SUN_BIG = [-.35, .62, -.7]; // north-north-west winter afternoon sun, about 38° up
const bakeCache = new Map(); // baked terrain geometry per mountain + quality + lighting, so goMenu / Ride again / re-entry skip the bake
function* addBigTerrain() {
  const T = TOPO, sun = new THREE.Vector3(...R.sunDir).normalize();
  // topoLin with the grid constants hoisted: this runs ~50 times per vertex
  const th = T.h, tnx = T.nx, tx0 = T.xMin, tzM = T.zMax, idx_ = 1 / T.dx, idz_ = 1 / T.dz, mx = T.nx - 1.001, mz = T.ny - 1.001;
  const tl = (x, z) => {
    let fi = (x - tx0) * idx_, fj = (tzM - z) * idz_;
    fi = fi < 0 ? 0 : fi > mx ? mx : fi; fj = fj < 0 ? 0 : fj > mz ? mz : fj;
    const i = fi | 0, j = fj | 0, u = fi - i, v = fj - j, k = j * tnx + i;
    return (th[k] * (1 - u) + th[k + 1] * u) * (1 - v) + (th[k + tnx] * (1 - u) + th[k + tnx + 1] * u) * v;
  };
  const snow = new THREE.Color(.92, .94, .97), shade = new THREE.Color(.62, .68, .82), tussock = new THREE.Color(0x9a8657), rock = new THREE.Color(0x6e6658);
  const c2 = new THREE.Color(), dirs = [0, 1, 2, 3, 4, 5, 6, 7].map(k => [Math.cos(k * Math.PI / 4), Math.sin(k * Math.PI / 4)]);
  const bakeKey = [R.key, qualityKey, Q().bigStep, R.sunDir.join(), R.shadowK ?? 1, snowMat === snowMatFx ? 1 : 0].join('|');
  let g = bakeCache.get(bakeKey);
  if (g) { bakeCache.delete(bakeKey); bakeCache.set(bakeKey, g); const m = new THREE.Mesh(g, snowMat); m.receiveShadow = true; worldGroup.add(m); return; }
  const gen = gridMeshGen(range(T.xMin, T.xMax, Q().bigStep), range(T.zMax, T.zMin, -Q().bigStep), baseH, (x, z, y, c) => {
    const gr = groomedAt(x, z), e = 8;
    const steep = Math.hypot(tl(x + e, z) - tl(x - e, z), tl(x, z + e) - tl(x, z - e)) / (2 * e);
    // snow cover: the valley floors are tussock, the resort and everything above ~1300 m is snow
    const n = vnoise(x / 80, z / 80, 21);
    const snowAmt = Math.max(gr, smooth(1170, 1330, y + n * 90)) * (1 - smooth(.85, 1.4, steep) * .7);
    c.copy(steep > .95 ? rock : tussock).lerp(snow, snowAmt);
    if (gr > 0) c.offsetHSL(0, 0, .02 * gr); // groomed runs read a touch brighter
    c.multiplyScalar(1 + vnoise(x / 9, z / 9, 3) * .03 * snowAmt);
    const l0 = c.r * .2126 + c.g * .7152 + c.b * .0722;
    // baked terrain shadow: march toward the sun over the height grid
    // (starts 24 m out so only ridges and landforms cast, not the grid's own small bumps)
    let lit = 1, t = 24, y0 = tl(x, z) + 3;
    while (t < 1600) {
      const px = x + sun.x * t, pz = z + sun.z * t;
      if (!inBig(px, pz)) break;
      const clear = y0 + sun.y * t - tl(px, pz);
      if (clear < 0) { lit = 0; break; }
      lit = Math.min(lit, clear / (t * .07));
      t += 6 + t * .07;
    }
    lit = clamp(lit, 0, 1);
    // ambient occlusion from the surrounding horizon
    let occ = 0;
    for (const [dx, dz] of dirs) { let m = 0; for (const r of [40, 100, 220]) m = Math.max(m, (tl(x + dx * r, z + dz * r) - y0) / r); occ += clamp(m, 0, .7); }
    const ao = 1 - occ / dirs.length * .3;
    c2.copy(c).multiply(shade);
    c.lerp(c2, (1 - lit) * .7 * (R.shadowK ?? 1)).multiplyScalar(1 - (1 - ao) * (R.shadowK ?? 1));
    if (!snowMatFx || snowMat !== snowMatFx) return;
    // FX snow: groomed, hollows (concave ground keeps its snow on rocky faces), and the baked shade as a linear factor
    const lap = (tl(x + 20, z) + tl(x - 20, z) + tl(x, z + 20) + tl(x, z - 20) - 4 * tl(x, z)) / 400;
    return [gr, clamp(lap * 40, 0, 1), Math.pow((c.r * .2126 + c.g * .7152 + c.b * .0722) / Math.max(l0, 1e-3), 2.2)];
  }, 1 / 3);
  let r; while (!(r = gen.next()).done) yield r.value;
  g = r.value; bakeCache.set(bakeKey, g);
  if (bakeCache.size > 4) bakeCache.delete(bakeCache.keys().next().value);
  const m = new THREE.Mesh(g, snowMat); m.receiveShadow = true; worldGroup.add(m);
}
function addBigSurround() {
  const T = TOPO;
  const axis = (lo, hi) => [...range(-4200, lo - 160, 80).slice(0, -1), ...range(lo - 160, lo + 40, 10).slice(0, -1), ...range(lo + 40, hi - 40, 80).slice(0, -1), ...range(hi - 40, hi + 160, 10).slice(0, -1), ...range(hi + 160, 4200, 80)];
  const xs = axis(T.xMin, T.xMax), zs = axis(T.zMin, T.zMax).reverse();
  // matches the play area at its edge, then sinks well out of sight under it (its 80 m triangles would poke up through gullies)
  const hf = (x, z) => { const inside = Math.min(x - T.xMin, T.xMax - x, z - T.zMin, T.zMax - z); return bigRaw(x, z) - 3 * smooth(0, 16, inside) - 80 * smooth(40, 160, inside); };
  const land = new THREE.Color(R.bd.land), rock = new THREE.Color(R.bd.rock), snow = new THREE.Color(0xf0f4f9);
  const g = gridMesh(xs, zs, hf, (x, z, y, c) => {
    const e = 12, steep = Math.hypot(bigRaw(x + e, z) - bigRaw(x - e, z), bigRaw(x, z + e) - bigRaw(x, z - e)) / (2 * e);
    const snowAmt = smooth(1170, 1330, y + vnoise(x / 70, z / 70, 21) * 120) * (1 - smooth(.85, 1.4, steep) * .7);
    c.copy(steep > .95 ? rock : land).lerp(snow, snowAmt).multiplyScalar(1 + vnoise(x / 25, z / 25, 5) * .06);
  }, 0);
  worldGroup.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95 })));
}
function addBigLifts() {
  bigLifts = []; liftSets = [];
  const towerMat = new THREE.MeshStandardMaterial({ color: 0x59606b, metalness: .5, roughness: .5 });
  const hutMat = new THREE.MeshStandardMaterial({ color: 0x3b4350, roughness: .7 });
  const fenceMat = new THREE.MeshStandardMaterial({ color: 0xff6b2c, roughness: .6 });
  const lineMat = new THREE.LineBasicMaterial({ color: 0x20242b });
  const towerG = new THREE.CylinderGeometry(.3, .45, 1, 8); towerG.translate(0, .5, 0);
  const armG = new THREE.BoxGeometry(4.4, .3, .4);
  const towerSpots = [], chairs = [], bars = [];
  for (const def of R.liftDefs) {
    const surface = /t-bar|platter|drag|rope/.test(def.type), hgt = surface ? 6 : 11.8, off = surface ? .9 : 1.6;
    // towers at the mapped pylons, plus extras wherever a long span would sag into the slope
    let pts = def.w.map(([x, z]) => new THREE.Vector3(x, 0, z));
    const dense = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], n = Math.max(1, Math.ceil(a.distanceTo(b) / (surface ? 50 : 75)));
      for (let k = 1; k <= n; k++) dense.push(a.clone().lerp(b, k / n));
    }
    pts = dense;
    const tops = pts.map(p => new THREE.Vector3(p.x, baseH(p.x, p.z) + hgt, p.z));
    const dir = pts[1].clone().sub(pts[0]).normalize(), topDir = pts[pts.length - 1].clone().sub(pts[pts.length - 2]).normalize();
    const perps = pts.map((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], d = b.clone().sub(a).normalize(); return new THREE.Vector3(-d.z, 0, d.x); });
    tops.forEach((p, i) => towerSpots.push({ x: p.x, y: p.y - hgt, z: p.z, h: hgt, yaw: Math.atan2(-perps[i].z, perps[i].x), surface }));
    const mk = (ps) => { const seg = []; let total = 0; for (let i = 0; i < ps.length - 1; i++) { const l = ps[i].distanceTo(ps[i + 1]); seg.push(l); total += l; } return { pts: ps, seg, total }; };
    const up = mk(tops.map((p, i) => p.clone().addScaledVector(perps[i], -off))), down = mk(tops.map((p, i) => p.clone().addScaledVector(perps[i], off)).reverse());
    for (const ln of [up, down]) worldGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(ln.pts), lineMat));
    const heading = Math.atan2(dir.x, -dir.z), perp = perps[0];
    const b = pts[0], t = pts[pts.length - 1];
    for (const [end, d, sign] of [[b, dir, -1], [t, topDir, 1]]) {
      const hp = end.clone().addScaledVector(d, sign * (surface ? 3 : 5)), sz = surface ? 3 : 6;
      const hut = new THREE.Mesh(new THREE.BoxGeometry(sz, sz * .7, sz), hutMat);
      hut.position.set(hp.x, baseH(hp.x, hp.z) + sz * .35, hp.z); hut.rotation.y = -Math.atan2(d.x, -d.z); hut.castShadow = true; worldGroup.add(hut);
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(off, .14, 8, 24), towerMat); wheel.rotation.x = Math.PI / 2;
      wheel.position.set(end.x, baseH(end.x, end.z) + hgt, end.z); worldGroup.add(wheel);
    }
    // loading mat in a short orange maze, with a sign facing riders coming in
    const mat = b.clone().addScaledVector(dir, surface ? -3 : -7).addScaledVector(perp, -off);
    const mY = baseH(mat.x, mat.z);
    const matGeo = new THREE.PlaneGeometry(3, 4); matGeo.rotateX(-Math.PI / 2);
    const matMesh = new THREE.Mesh(matGeo, new THREE.MeshBasicMaterial({ color: 0x3aa6ff, transparent: true, opacity: .75, depthWrite: false }));
    matMesh.rotation.y = -heading; matMesh.position.set(mat.x, mY + .08, mat.z); worldGroup.add(matMesh);
    for (const side of [-2.4, 2.4]) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(.08, .9, 12), fenceMat), fp = mat.clone().addScaledVector(dir, -6).addScaledVector(perp, side);
      f.position.set(fp.x, baseH(fp.x, fp.z) + .45, fp.z); f.rotation.y = Math.atan2(dir.x, dir.z); worldGroup.add(f);
    }
    const tex = canvasTex(1024, 220, (g2, w) => {
      g2.fillStyle = '#3aa6ff'; g2.fillRect(0, 0, w, 220); g2.fillStyle = '#06121f'; g2.textAlign = 'center'; g2.textBaseline = 'middle';
      g2.font = '900 104px "Big Shoulders Display", Impact, sans-serif'; g2.fillText('LOAD HERE', w / 2, 80);
      g2.font = '700 46px "Barlow Semi Condensed", Arial, sans-serif'; g2.fillText(def.name.toUpperCase(), w / 2, 175);
    });
    const sp = mat.clone().addScaledVector(dir, -12);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(8, 8 * 220 / 1024), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
    sign.position.set(sp.x, baseH(sp.x, sp.z) + 4, sp.z); sign.rotation.y = Math.atan2(-dir.x, -dir.z); worldGroup.add(sign);
    bigLifts.push({ name: def.name, surface, b, t, dir, topDir, perp, heading, up, down, mat: new THREE.Vector3(mat.x, mY, mat.z) });
    for (const [ln, sgn] of [[up, 1], [down, -1]]) {
      const gap = surface ? 14 : 30, count = Math.floor(ln.total / gap);
      for (let i = 0; i < count; i++) (surface ? bars : chairs).push({ ln, u: ln.total * i / count, sgn });
    }
  }
  const towers = new THREE.InstancedMesh(towerG, towerMat, towerSpots.length), arms = new THREE.InstancedMesh(armG, towerMat, towerSpots.length), o = new THREE.Object3D();
  towerSpots.forEach((s, i) => {
    o.position.set(s.x, s.y, s.z); o.rotation.set(0, 0, 0); o.scale.set(s.surface ? .6 : 1, s.h + .2, s.surface ? .6 : 1); o.updateMatrix(); towers.setMatrixAt(i, o.matrix);
    o.position.y = s.y + s.h + .2; o.rotation.y = s.yaw; o.scale.set(s.surface ? .45 : 1, 1, 1); o.updateMatrix(); arms.setMatrixAt(i, o.matrix);
  });
  towers.castShadow = true; arms.castShadow = true; worldGroup.add(towers, arms); bigTowers = towerSpots;
  // chairs and T-bars: instanced parts moved along the cables every frame
  const chairMat = new THREE.MeshStandardMaterial({ color: 0x30353f, roughness: .6 }), seatMat = new THREE.MeshStandardMaterial({ color: 0x2f7fd6, roughness: .7 });
  const set = (list, parts) => {
    if (!list.length) return;
    const mk = ([geo, m, x, y, z]) => { const mesh = new THREE.InstancedMesh(geo, m, list.length); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false; mesh.castShadow = true; worldGroup.add(mesh); return { mesh, off: new THREE.Matrix4().makeTranslation(x, y, z) }; };
    liftSets.push({ list, parts: parts.map(mk) });
  };
  set(chairs, [[new THREE.BoxGeometry(.06, 2.2, .06), chairMat, 0, -1.1, 0], [new THREE.BoxGeometry(2.2, .14, .6), seatMat, 0, -2.2, 0], [new THREE.BoxGeometry(2.2, .7, .1), chairMat, 0, -1.9, .3]]);
  set(bars, [[new THREE.BoxGeometry(.04, 4.6, .04), chairMat, 0, -2.3, 0], [new THREE.BoxGeometry(1, .06, .06), seatMat, 0, -4.6, 0]]);
  updateBigChairs(0);
}
const _lo = new THREE.Object3D(), _lm = new THREE.Matrix4(), _lp = new THREE.Vector3(), _lq = new THREE.Vector3();
function updateBigChairs(dt) {
  for (const S of liftSets) {
    S.list.forEach((c, i) => {
      c.u = (c.u + 4.5 * dt) % c.ln.total;
      c.si = polyAtHint(c.ln, c.u, _lp, c.si | 0); polyAtHint(c.ln, Math.min(c.ln.total, c.u + 1), _lq, c.si);
      _lo.position.copy(_lp); _lo.rotation.set(0, -Math.atan2(_lq.x - _lp.x, -(_lq.z - _lp.z)), 0); _lo.updateMatrix();
      for (const pt of S.parts) { _lm.multiplyMatrices(_lo.matrix, pt.off); pt.mesh.setMatrixAt(i, _lm); }
    });
    for (const pt of S.parts) pt.mesh.instanceMatrix.needsUpdate = true;
  }
}
/* ----- real base buildings, cafés, patrol huts and car parks, built on their OpenStreetMap footprints ----- */
let bigBuildings = [];
const BLD_LOOK = { // cladding per mountain: stained timber at Cardrona, grey-green at Treble Cone, charcoal at The Remarkables
  cardrona: { wall: '#5b4636', board: '#4b3a2c', trim: '#24272c', stone: '#8d867b' },
  treble: { wall: '#66716b', board: '#58625d', trim: '#272b31', stone: '#7f7b73' },
  remarks: { wall: '#3b3e44', board: '#32353a', trim: '#1c1f24', stone: '#6f6c66' },
};
function bldTextures(lk) {
  // one texture tile = one 4 m bay by two 3.2 m storeys (wall uvs are laid out in those units)
  const rep = t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t; };
  const WIN = big => [big ? [16, 240, 290, 456] : [84, 172, 326, 424], [84, 172, 70, 168]]; // [ground floor, upper floor] panes; canvas y runs top-down
  const clad = big => rep(canvasTex(256, 512, (g, w, h) => {
    g.fillStyle = lk.wall; g.fillRect(0, 0, w, h);
    g.strokeStyle = lk.board; g.lineWidth = 3; for (let x = 10; x < w; x += 21) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    g.fillStyle = lk.trim; g.fillRect(0, 252, w, 8); // floor band
    WIN(big).forEach(([x0, x1, y0, y1], k) => {
      g.fillStyle = lk.trim; g.fillRect(x0 - 6, y0 - 6, x1 - x0 + 12, y1 - y0 + 12);
      const gr = g.createLinearGradient(0, y0, 0, y1); gr.addColorStop(0, '#b4cfe4'); gr.addColorStop(.45, '#56728c'); gr.addColorStop(1, '#1d2b3a');
      g.fillStyle = gr; g.fillRect(x0, y0, x1 - x0, y1 - y0);
      g.fillStyle = lk.trim; if (big && !k) for (let x = x0 + 56; x < x1 - 10; x += 56) g.fillRect(x - 2, y0, 4, y1 - y0);
    });
  }));
  const glow = big => { const t = rep(canvasTex(256, 512, (g, w, h) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.fillStyle = '#ffb35a';
    for (const [x0, x1, y0, y1] of WIN(big)) g.fillRect(x0, y0, x1 - x0, y1 - y0);
  })); t.encoding = THREE.sRGBEncoding; return t; };
  const stone = rep(canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = lk.stone; g.fillRect(0, 0, w, h); const r = rng(7);
    for (let y = 0; y < h; y += 26) for (let x = (y / 26 % 2) * -22; x < w; x += 44) {
      const v = 70 + r() * 50; g.fillStyle = `rgba(${v},${v - 4},${v - 10},.45)`; g.fillRect(x + 2, y + 2, 40, 22);
    }
  }));
  return { big: clad(true), small: clad(false), glowBig: glow(true), glowSmall: glow(false), stone };
}
function obb(w) { // oriented box along the footprint's longest wall
  let bi = 0, bl = 0;
  for (let i = 0; i < w.length; i++) { const [ax, az] = w[i], [bx, bz] = w[(i + 1) % w.length], l = Math.hypot(bx - ax, bz - az); if (l > bl) { bl = l; bi = i; } }
  const [ax, az] = w[bi], [bx, bz] = w[(bi + 1) % w.length], a = Math.atan2(bz - az, bx - ax), ux = Math.cos(a), uz = Math.sin(a);
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const [x, z] of w) { const u = x * ux + z * uz, v = -x * uz + z * ux; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  const uc = (u0 + u1) / 2, vc = (v0 + v1) / 2;
  return { a, cx: uc * ux - vc * uz, cz: uc * uz + vc * ux, hu: (u1 - u0) / 2, hv: (v1 - v0) / 2 };
}
function wallGeo(w, y0, y1, vFloor) { // walls around a footprint; uv in bays (4 m) and pairs of storeys (6.4 m)
  const pos = [], uv = [], idx = []; let s = 0;
  for (let i = 0, n = w.length; i < n; i++) {
    const [ax, az] = w[i], [bx, bz] = w[(i + 1) % n], L = Math.hypot(bx - ax, bz - az), k = pos.length / 3, va = (y0 - vFloor) / 6.4, vb = (y1 - vFloor) / 6.4;
    pos.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y1, az);
    uv.push(s / 4, va, (s + L) / 4, va, (s + L) / 4, vb, s / 4, vb);
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3); s += L;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
function footShape(w) { return new THREE.Shape(w.map(([x, z]) => new THREE.Vector2(x, -z))); }
function flatPiece(w, y, mat) { const g = new THREE.ShapeGeometry(footShape(w)); g.rotateX(-Math.PI / 2); const m = new THREE.Mesh(g, mat); m.position.y = y; return m; }
function gableRoof(o, rh, over, snowMat, wallMat) {
  // pitched roof over an oriented box: ridge along the long side, gable ends in the wall cladding
  let { a, hu, hv } = o; if (hv > hu) { a += Math.PI / 2; [hu, hv] = [hv, hu]; }
  const U = hu + over, V = hv + over, roof = [], gab = [], ctr = new THREE.Vector3(0, rh * .3, 0);
  const tri = (arr, A, B, C) => {
    const n = new THREE.Vector3().subVectors(B, A).cross(new THREE.Vector3().subVectors(C, A)), out = new THREE.Vector3().addVectors(A, B).add(C).multiplyScalar(1 / 3).sub(ctr);
    (n.dot(out) >= 0 ? [A, B, C] : [A, C, B]).forEach(p => arr.push(p.x, p.y, p.z));
  };
  const v = (x, y, z) => new THREE.Vector3(x, y, z), r0 = v(-U, rh, 0), r1 = v(U, rh, 0);
  for (const sz of [-1, 1]) { const e0 = v(-U, 0, sz * V), e1 = v(U, 0, sz * V); tri(roof, e0, e1, r1); tri(roof, e0, r1, r0); }
  for (const sx of [-1, 1]) tri(gab, v(sx * hu, 0, -hv), v(sx * hu, 0, hv), v(sx * hu, rh, 0));
  const mk = (arr, mat) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); g.computeVertexNormals(); const m = new THREE.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true; return m; };
  const grp = new THREE.Group(); grp.add(mk(roof, snowMat), mk(gab, wallMat)); grp.rotation.y = -a; return grp;
}
function nameTex(text, bg, fg) {
  return canvasTex(1024, 220, (g, w) => { g.fillStyle = bg; g.fillRect(0, 0, w, 220); g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '900 120px "Big Shoulders Display", Impact, sans-serif'; g.fillText(text.toUpperCase(), w / 2, 116, w - 60); });
}
function addBigBuildings() {
  const lk = BLD_LOOK[R.mtnKey] || BLD_LOOK.cardrona, tx = bldTextures(lk), dusk = timeOfDay === 'sunset';
  const cladM = big => new THREE.MeshStandardMaterial({ map: big ? tx.big : tx.small, roughness: .8, emissive: 0xffffff, emissiveMap: big ? tx.glowBig : tx.glowSmall, emissiveIntensity: dusk ? .55 : 0 });
  const M = { big: cladM(true), small: cladM(false), stone: new THREE.MeshStandardMaterial({ map: tx.stone, roughness: .95 }),
    snow: new THREE.MeshStandardMaterial({ color: 0xf3f6fa, roughness: .9 }), trim: new THREE.MeshStandardMaterial({ color: lk.trim, roughness: .7, side: THREE.DoubleSide }),
    post: new THREE.MeshStandardMaterial({ color: 0x4a3a2c, roughness: .85 }) };
  const SIGN = { base: ['#ff6b2c', '#1b0c04'], cafe: ['#f2f6fa', '#0d1826'], patrol: ['#c8202f', '#f2f6fa'], hut: ['#f2f6fa', '#0d1826'], shed: ['#f2f6fa', '#0d1826'], clocktower: ['#f2f6fa', '#0d1826'] };
  const add = m => { m.castShadow = true; m.receiveShadow = true; worldGroup.add(m); return m; };
  for (const b of R.bld) {
    let w = b.w.slice();
    { const [ax, az] = w[0], [bx2, bz2] = w[1], L = Math.hypot(bx2 - ax, bz2 - az) || 1, mx = (ax + bx2) / 2 - (bz2 - az) / L * .05, mz = (az + bz2) / 2 + (bx2 - ax) / L * .05; if (inPoly(mx, mz, w)) w.reverse(); } // walls face outwards
    const gs = w.map(([x, z]) => baseH(x, z)).concat(baseH(b.cx, b.cz)), gMin = Math.min(...gs), gMax = Math.max(...gs);
    const o = obb(w), rect = b.area / (4 * o.hu * o.hv + 1e-6) > .85;
    if (b.kind === 'shelter') { // open-sided roof on posts
      const top = gMax + 3.2;
      for (const [x, z] of w) { const p = new THREE.Mesh(new THREE.CylinderGeometry(.13, .13, top - baseH(x, z) + .3, 6), M.post); p.position.set(x, (top + baseH(x, z)) / 2 - .15, z); add(p); }
      add(flatPiece(w, top, M.trim)); add(flatPiece(w, top + .22, M.snow));
      continue;
    }
    const floor = gMax - .15, y0 = gMin - 1.4, top = floor + b.h, big = b.kind === 'base' || (b.kind === 'cafe' && b.area > 250);
    if (b.kind === 'clocktower') {
      add(new THREE.Mesh(wallGeo(w, y0, top, floor), M.stone));
      const rh = Math.max(o.hu, o.hv) * 1.6, pg = new THREE.ConeGeometry(Math.SQRT2, 1, 4); pg.rotateY(Math.PI / 4); pg.scale(o.hu * 1.15, rh, o.hv * 1.15);
      const py = add(new THREE.Mesh(pg, M.trim)); py.position.set(o.cx, top + rh / 2, o.cz); py.rotation.y = -o.a;
      const now = new Date(), face = canvasTex(256, 256, (g) => {
        g.fillStyle = '#f4efe2'; g.beginPath(); g.arc(128, 128, 120, 0, 7); g.fill(); g.lineWidth = 10; g.strokeStyle = '#1c1f24'; g.stroke();
        for (let i = 0; i < 12; i++) { const an = i / 12 * Math.PI * 2; g.fillStyle = '#1c1f24'; g.fillRect(128 + Math.sin(an) * 96 - 5, 128 - Math.cos(an) * 96 - 5, 10, 10); }
        const hand = (an, len, wd) => { g.lineWidth = wd; g.lineCap = 'round'; g.beginPath(); g.moveTo(128, 128); g.lineTo(128 + Math.sin(an) * len, 128 - Math.cos(an) * len); g.stroke(); };
        hand(((now.getHours() % 12) + now.getMinutes() / 60) / 12 * Math.PI * 2, 58, 12); hand(now.getMinutes() / 60 * Math.PI * 2, 88, 7);
      });
      const cm = new THREE.MeshStandardMaterial({ map: face, roughness: .6 }), ux = Math.cos(o.a), uz = Math.sin(o.a);
      for (const [dx, dz, ext] of [[ux, uz, o.hu], [-ux, -uz, o.hu], [-uz, ux, o.hv], [uz, -ux, o.hv]]) {
        const c = new THREE.Mesh(new THREE.CircleGeometry(Math.min(o.hu, o.hv) * .72, 32), cm);
        c.position.set(o.cx + dx * (ext + .06), top - 1.9, o.cz + dz * (ext + .06)); c.rotation.y = Math.atan2(dx, dz); worldGroup.add(c);
      }
    } else {
      add(new THREE.Mesh(wallGeo(w, y0, floor + .5, floor), M.stone));
      const gable = rect && b.kind !== 'base' && b.area < 700;
      add(new THREE.Mesh(wallGeo(w, floor + .5, top + (gable ? 0 : .6), floor), big ? M.big : M.small));
      if (gable) { const rf = gableRoof(o, Math.min(3.6, Math.min(o.hu, o.hv) * .62), .55, M.snow, big ? M.big : M.small); rf.position.set(o.cx, top, o.cz); worldGroup.add(rf); }
      else { add(flatPiece(w, top, M.trim)); add(flatPiece(w, top + .35, M.snow)); }
    }
    // name board on the longest wall that faces up the hill, where riders come from
    if (b.name && b.kind !== 'clocktower') {
      let best = null;
      for (let i = 0, n = w.length; i < n; i++) {
        const [ax, az] = w[i], [bx2, bz2] = w[(i + 1) % n], L = Math.hypot(bx2 - ax, bz2 - az); if (L < 3) continue;
        const nx = -(bz2 - az) / L, nz = (bx2 - ax) / L, ux = R.spawn.x - b.cx, uz = R.spawn.z - b.cz, ul = Math.hypot(ux, uz) || 1, sc = L * (1.3 + (nx * ux + nz * uz) / ul);
        if (!best || sc > best.sc) best = { sc, L, nx, nz, mx: (ax + bx2) / 2, mz: (az + bz2) / 2 };
      }
      if (best) {
        const [bg, fg] = SIGN[b.kind] || SIGN.shed, sw = Math.min(best.L * .7, b.kind === 'base' ? 14 : 7);
        const s = new THREE.Mesh(new THREE.PlaneGeometry(sw, sw * 220 / 1024), new THREE.MeshBasicMaterial({ map: nameTex(b.name, bg, fg) }));
        s.position.set(best.mx + best.nx * .12, Math.min(top - .9, floor + 3.6), best.mz + best.nz * .12); s.rotation.y = Math.atan2(best.nx, best.nz); worldGroup.add(s);
      }
    }
    // a floating label so landmarks read from up the hill; fades in as you get closer
    if (b.name && b.kind !== 'shed') {
      const lt = canvasTex(1024, 200, (g, cw) => { g.font = '900 120px "Big Shoulders Display", Impact, sans-serif'; const tw = Math.min(cw - 20, g.measureText(b.name.toUpperCase()).width + 80); g.fillStyle = 'rgba(10,20,34,.72)'; g.fillRect((cw - tw) / 2, 20, tw, 160); g.fillStyle = '#f2f6fa'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(b.name.toUpperCase(), cw / 2, 104, cw - 60); });
      const sm = new THREE.SpriteMaterial({ map: lt, transparent: true, depthWrite: false, opacity: 0 }), sp = new THREE.Sprite(sm);
      sp.scale.set(15, 15 * 200 / 1024, 1); sp.position.set(b.cx, top + (b.kind === 'clocktower' ? 8 : 5), b.cz);
      sp.onBeforeRender = (r, sc, cam) => { const d = cam.position.distanceTo(sp.position); sm.opacity = clamp((420 - d) / 160, 0, 1) * clamp((d - 18) / 20, 0, 1); };
      worldGroup.add(sp);
    }
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const [x, z] of w) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    bigBuildings.push({ name: b.name, w, cx: b.cx, cz: b.cz, r: b.r, top: top + 1, x0, x1, z0, z1 });
  }
  // car parks: gravel draped on the ground, with rows of parked cars
  const gravel = new THREE.MeshStandardMaterial({ color: 0x77736b, roughness: 1 }), cars = [], cr = rng(41);
  for (const lot of R.lots) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const [x, z] of lot) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const pos = [], st = 3;
    for (let x = x0; x < x1; x += st) for (let z = z0; z < z1; z += st) {
      if (!inPoly(x + st / 2, z + st / 2, lot)) continue;
      const q = [[x, z], [x + st, z], [x + st, z + st], [x, z + st]].map(([qx, qz]) => [qx, baseH(qx, qz) + .1, qz]);
      for (const k of [0, 2, 1, 0, 3, 2]) pos.push(...q[k]);
    }
    if (pos.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); const m = new THREE.Mesh(g, gravel); m.receiveShadow = true; worldGroup.add(m); }
    const o = obb(lot), ux = Math.cos(o.a), uz = Math.sin(o.a), vx = -uz, vz = ux;
    for (let v = -o.hv + 3, row = 0; v < o.hv - 3; row++) {
      for (let u = -o.hu + 1.6; u < o.hu - 1.6; u += 2.7) {
        const x = o.cx + ux * u + vx * v, z = o.cz + uz * u + vz * v;
        if (cr() > .62 || ![[1.1, 2.3], [-1.1, 2.3], [1.1, -2.3], [-1.1, -2.3]].every(([a, c]) => inPoly(x + ux * a + vx * c, z + uz * a + vz * c, lot))) continue;
        cars.push([x, z, -o.a + (row % 2 ? Math.PI / 2 : -Math.PI / 2)]);
      }
      v += row % 2 ? 7.5 : 5.2;
    }
  }
  if (cars.length) {
    const PAINT = [0xf2f2f0, 0x1c1f24, 0x8c9198, 0xb3261e, 0x23467a, 0x2f5d3a, 0xd9d2c3, 0x5a5f66];
    const body = new THREE.InstancedMesh(new THREE.BoxGeometry(1.8, .75, 4.4).translate(0, .6, 0), new THREE.MeshStandardMaterial({ roughness: .35, metalness: .3 }), cars.length);
    const cab = new THREE.InstancedMesh(new THREE.BoxGeometry(1.62, .62, 2.4).translate(0, 1.28, .15), new THREE.MeshStandardMaterial({ color: 0x1e2a36, roughness: .15, metalness: .5 }), cars.length);
    const cap = new THREE.InstancedMesh(new THREE.BoxGeometry(1.5, .1, 2.2).translate(0, 1.64, .15), M.snow, cars.length), ob = new THREE.Object3D(), col = new THREE.Color();
    cars.forEach(([x, z, h], i) => { ob.position.set(x, baseH(x, z), z); ob.rotation.set(0, h, 0); ob.updateMatrix(); body.setMatrixAt(i, ob.matrix); cab.setMatrixAt(i, ob.matrix); cap.setMatrixAt(i, ob.matrix); body.setColorAt(i, col.setHex(PAINT[Math.floor(cr() * PAINT.length)])); });
    for (const m of [body, cab, cap]) { m.castShadow = true; m.receiveShadow = true; worldGroup.add(m); }
  }
}
function hitBuildings() { // solid walls: slide along them, or bail if you hit one square at speed
  for (const b of bigBuildings) {
    if (P.x < b.x0 || P.x > b.x1 || P.z < b.z0 || P.z > b.z1 || P.y > b.top || !inPoly(P.x, P.z, b.w)) continue;
    let best = Infinity, px = 0, pz = 0, nx = 0, nz = 0;
    for (let i = 0, n = b.w.length; i < n; i++) {
      const [ax, az] = b.w[i], [bx, bz] = b.w[(i + 1) % n], ex = bx - ax, ez = bz - az, L2 = ex * ex + ez * ez || 1;
      const t = clamp(((P.x - ax) * ex + (P.z - az) * ez) / L2, 0, 1), qx = ax + ex * t, qz = az + ez * t, d = Math.hypot(P.x - qx, P.z - qz);
      if (d < best) { best = d; px = qx; pz = qz; const L = Math.sqrt(L2); nx = -ez / L; nz = ex / L; }
    }
    P.x = px + nx * .6; P.z = pz + nz * .6;
    if (P.state === 'air') { const vn = P.vx * nx + P.vz * nz; if (vn < 0) { P.vx -= 1.3 * vn * nx; P.vz -= 1.3 * vn * nz; } }
    else if (P.state === 'ground') {
      const hx = Math.sin(P.th), hz = -Math.cos(P.th), into = -(hx * nx + hz * nz);
      if (into > .6 && P.s > 11) { doBail(); P.s *= .25; }
      else { const tx = -nz, tz = nx, sg = hx * tx + hz * tz >= 0 ? 1 : -1; P.th = Math.atan2(tx * sg, -tz * sg); P.s *= 1 - .45 * Math.max(0, into); }
    }
    return;
  }
}
/* ----- barriers: the boundary rope line, safety nets and farm fences are solid. Each drawn span is a segment in a
   50 m grid; a move that crosses one is stopped on the side it came from (gate openings have no span, so they stay open) ----- */
let barGrid = new Map(), barPrev = null, barMsgT = 0;
const BAR_CELL = 50;
function addBarrier(a, b, h, kind) {
  const seg = { ax: a.x, az: a.z, bx: b.x, bz: b.z, ay: a.y, by: b.y, h, kind };
  const i0 = Math.floor(Math.min(a.x, b.x) / BAR_CELL), i1 = Math.floor(Math.max(a.x, b.x) / BAR_CELL), j0 = Math.floor(Math.min(a.z, b.z) / BAR_CELL), j1 = Math.floor(Math.max(a.z, b.z) / BAR_CELL);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = i * 100003 + j; let l = barGrid.get(k); if (!l) barGrid.set(k, l = []); l.push(seg); }
}
function hitBarriers() {
  const p0 = barPrev; barPrev = { x: P.x, z: P.z };
  if (!p0 || !barGrid.size || P.state === 'rail') return;
  const mx = P.x - p0.x, mz = P.z - p0.z; if (mx * mx + mz * mz > 64 || (!mx && !mz)) return; // a respawn or lift unload, not a move
  const seen = new Set();
  const i0 = Math.floor(Math.min(p0.x, P.x) / BAR_CELL), i1 = Math.floor(Math.max(p0.x, P.x) / BAR_CELL), j0 = Math.floor(Math.min(p0.z, P.z) / BAR_CELL), j1 = Math.floor(Math.max(p0.z, P.z) / BAR_CELL);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const s of barGrid.get(i * 100003 + j) || []) {
    if (seen.has(s)) continue; seen.add(s);
    const ex = s.bx - s.ax, ez = s.bz - s.az, den = mx * ez - mz * ex; if (Math.abs(den) < 1e-9) continue;
    const t = ((s.ax - p0.x) * ez - (s.az - p0.z) * ex) / den, u = ((s.ax - p0.x) * mz - (s.az - p0.z) * mx) / den;
    if (t < 0 || t > 1 || u < 0 || u > 1) continue;
    const top = s.ay + (s.by - s.ay) * u + s.h + .3; if (P.y > top) continue; // cleared it in the air
    // stop on the side we came from, then slide along it (or bail into it, hitting it square and fast)
    const L = Math.hypot(ex, ez); let nx = -ez / L, nz = ex / L; if ((p0.x - s.ax) * nx + (p0.z - s.az) * nz < 0) { nx = -nx; nz = -nz; }
    P.x = p0.x + mx * t + nx * .45; P.z = p0.z + mz * t + nz * .45; barPrev = { x: P.x, z: P.z };
    if (P.state === 'air') { const vn = P.vx * nx + P.vz * nz; if (vn < 0) { P.vx -= 1.4 * vn * nx; P.vz -= 1.4 * vn * nz; } }
    else if (P.state === 'ground') {
      const hx = Math.sin(P.th), hz = -Math.cos(P.th), into = -(hx * nx + hz * nz);
      if (into > .75 && P.s > 14) { doBail(); P.s *= .2; }
      else { const tx = -nz, tz = nx, sg = hx * tx + hz * tz >= 0 ? 1 : -1; P.th = Math.atan2(tx * sg, -tz * sg); P.s *= 1 - .55 * Math.max(0, into); }
    } else P.s *= .3;
    if (s.kind === 'rope' && run.time > barMsgT) { barMsgT = run.time + 4; showTrick('Ski area boundary', 'Use a backcountry gate to leave', 'combo'); }
    if (typeof Sfx.burst === 'function') Sfx.burst(.25, 400);
    return;
  }
}
/* ----- the rest of the hill from the map: boundary rope lines and the real backcountry gates, fences, access roads,
   power lines, frozen lakes and tarns, boulders and snow guns; plus the safety gear every field has, where it would be:
   padding on lift towers that stand on runs, and trail-marker poles along the groomers ----- */
let bigTowers = [];
function addBigFeatures() {
  barGrid = new Map(); barPrev = null;
  const F = LAYOUT.features || {}, W2 = p => ll2w(p[0], p[1]), ok = (x, z) => inBig(x, z, 25);
  const o = new THREE.Object3D(), col = new THREE.Color(), rr = rng(53);
  const M = (c, extra = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: .8, ...extra });
  const inst = (geo, mat, list, place, colorOf) => {
    if (!list.length) return null;
    const m = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((it, i) => { o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); place(it, o); o.updateMatrix(); m.setMatrixAt(i, o.matrix); if (colorOf) m.setColorAt(i, col.setHex(colorOf(it))); });
    m.castShadow = true; m.receiveShadow = true; worldGroup.add(m); return m;
  };
  const lines = (segs, color) => { if (!segs.length) return; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(segs, 3)); worldGroup.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color }))); };
  const sagSpan = (segs, a, b, sag, n = 4) => { // a cable between two points, hanging in a shallow curve
    for (let k = 0; k < n; k++) {
      const t0 = k / n, t1 = (k + 1) / n, y0 = a.y + (b.y - a.y) * t0 - sag * 4 * t0 * (1 - t0), y1 = a.y + (b.y - a.y) * t1 - sag * 4 * t1 * (1 - t1);
      segs.push(a.x + (b.x - a.x) * t0, y0, a.z + (b.z - a.z) * t0, a.x + (b.x - a.x) * t1, y1, a.z + (b.z - a.z) * t1);
    }
  };
  const along = (pts, step, start = 0) => { const pl = polyLine(pts), out = []; for (let d = start; d <= pl.total; d += step) out.push(alongLine(pl, d)); return out; };
  const label = (text, x, y, z, w = 14) => { // floating name for landmarks, fading in as you get closer
    const t = canvasTex(1024, 200, (g, cw) => { g.font = '900 120px "Big Shoulders Display", Impact, sans-serif'; const tw = Math.min(cw - 20, g.measureText(text.toUpperCase()).width + 80); g.fillStyle = 'rgba(10,20,34,.72)'; g.fillRect((cw - tw) / 2, 20, tw, 160); g.fillStyle = '#f2f6fa'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text.toUpperCase(), cw / 2, 104, cw - 60); });
    const sm = new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, opacity: 0 }), sp = new THREE.Sprite(sm);
    sp.scale.set(w, w * 200 / 1024, 1); sp.position.set(x, y, z);
    sp.onBeforeRender = (r, sc, cam) => { const d = cam.position.distanceTo(sp.position); sm.opacity = clamp((520 - d) / 180, 0, 1) * clamp((d - 18) / 20, 0, 1); };
    worldGroup.add(sp);
  };
  const bambooG = new THREE.CylinderGeometry(.028, .034, 1.55, 5).translate(0, .77, 0), bambooM = M(0xc9a46a);

  // ski-area boundary: a rope line on bamboo poles, with the real backcountry gates in it
  const gates = (F.gates || []).map(g => ({ name: g.name, w: W2(g.pt) })).filter(g => ok(g.w[0], g.w[1]));
  if (R.boundary) {
    // where a marked run or a lift actually crosses the boundary, the rope has an opening, as on the real hill
    const inB = p => inPoly(p[0], p[1], R.boundary), crosses = w => w.some(inB) && w.some(p => !inB(p));
    const crossing = [...R.runs.filter(r => crosses(r.w)).map(r => ({ w: r.w, half: 22 })), ...R.liftDefs.filter(l => crosses(l.w)).map(l => ({ w: l.w, half: 14 }))];
    const segD = (x, z, a, b) => { const vx = b[0] - a[0], vz = b[1] - a[1], t = clamp(((x - a[0]) * vx + (z - a[1]) * vz) / (vx * vx + vz * vz || 1), 0, 1); return Math.hypot(x - a[0] - vx * t, z - a[1] - vz * t); };
    const opening = (x, z) => crossing.some(c => c.w.some((p, i) => i && segD(x, z, c.w[i - 1], p) < c.half));
    const pts = along([...R.boundary, R.boundary[0]], 14).filter(p => ok(p.x, p.z) && !opening(p.x, p.z) && !gates.some(g => Math.hypot(g.w[0] - p.x, g.w[1] - p.z) < 6));
    pts.forEach(p => { p.y = baseH(p.x, p.z); });
    inst(bambooG, bambooM, pts, (p, ob) => ob.position.set(p.x, p.y - .05, p.z));
    inst(new THREE.BoxGeometry(.2, .13, .01).translate(.1, 1.42, 0), M(0xff6b2c), pts, (p, ob) => { ob.position.set(p.x, p.y - .05, p.z); ob.rotation.y = rr() * TAU; });
    const segs = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1]; if (Math.hypot(b.x - a.x, b.z - a.z) > 16) continue;
      addBarrier(a, b, 1.2, 'rope');
      sagSpan(segs, { x: a.x, y: a.y + 1.15, z: a.z }, { x: b.x, y: b.y + 1.15, z: b.z }, .22, 3);
    }
    lines(segs, 0xff6b2c);
  }
  for (const g of gates) { // yellow-and-black backcountry gate signs, facing into the ski area
    const [x, z] = g.w, y = baseH(x, z);
    // line the gate up with the fence or boundary it sits in (else across the fall line), sign facing the ski area:
    // whichever side has more runs and skier traffic
    let ax = 0, az = 0, bestD = 25;
    const near = pts => { for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1], vx = b[0] - a[0], vz = b[1] - a[1], vv = vx * vx + vz * vz || 1, t = clamp(((x - a[0]) * vx + (z - a[1]) * vz) / vv, 0, 1), d = Math.hypot(x - a[0] - vx * t, z - a[1] - vz * t); if (d < bestD) { bestD = d; const l = Math.sqrt(vv); ax = vx / l; az = vz / l; } } };
    for (const f of F.fences || []) near(f.pts.map(W2));
    if (R.boundary) near([...R.boundary, R.boundary[0]]);
    if (!ax && !az) { const fh = fallHeading(x, z); ax = Math.cos(fh); az = Math.sin(fh); }
    let nx = -az, nz = ax;
    const traffic = sg => [20, 45].reduce((t, d) => t + pisteAt(x + nx * sg * d, z + nz * sg * d, 0) + pisteAt(x + nx * sg * d, z + nz * sg * d, 1) + pisteAt(x + nx * sg * d, z + nz * sg * d, 2), 0);
    if (traffic(-1) > traffic(1)) { nx = -nx; nz = -nz; }
    const face = Math.atan2(nx, nz);
    const grp = new THREE.Group(); grp.position.set(x, y, z); grp.rotation.y = face; worldGroup.add(grp);
    const post = M(0xff6b2c), dark = M(0x15181e);
    for (const sx of [-1.6, 1.6]) { const pm = new THREE.Mesh(new THREE.CylinderGeometry(.07, .08, 2.8, 8).translate(0, 1.4, 0), post); pm.position.x = sx; pm.castShadow = true; grp.add(pm); }
    const bar = new THREE.Mesh(new THREE.BoxGeometry(3.4, .1, .1), dark); bar.position.y = 2.75; grp.add(bar);
    const tex = canvasTex(1024, 420, (c, w) => { c.fillStyle = '#f2c230'; c.fillRect(0, 0, w, 420); c.fillStyle = '#15181e'; c.fillRect(14, 14, w - 28, 10); c.fillRect(14, 396, w - 28, 10); c.textAlign = 'center'; c.textBaseline = 'middle';
      c.font = '900 110px "Big Shoulders Display", Impact, sans-serif'; c.fillText('BACKCOUNTRY GATE', w / 2, 110, w - 60);
      c.font = '800 66px "Big Shoulders Display", Impact, sans-serif'; c.fillText((g.name || 'Ski area boundary').toUpperCase(), w / 2, 220, w - 60);
      c.font = '700 40px "Barlow Semi Condensed", Arial, sans-serif'; c.fillText('You are leaving the ski area · beacon, probe, shovel and a partner', w / 2, 320, w - 60); });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 2.9 * 420 / 1024), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide })); sign.position.y = 2.15; grp.add(sign);
  }

  // fences from the map: orange safety netting inside the ski area, post-and-wire farm fence outside it
  const netTex = canvasTex(64, 64, (c) => { c.clearRect(0, 0, 64, 64); c.strokeStyle = '#ff6b2c'; c.lineWidth = 5; c.beginPath(); c.moveTo(0, 0); c.lineTo(64, 64); c.moveTo(64, 0); c.lineTo(0, 64); c.stroke(); c.fillStyle = '#ff6b2c'; c.fillRect(0, 0, 64, 6); });
  netTex.wrapS = netTex.wrapT = THREE.RepeatWrapping;
  const netPos = [], netUv = [], netPosts = [], farmPosts = [], wires = [];
  for (const f of F.fences || []) {
    const w = f.pts.map(W2), mid = w[w.length >> 1], safety = !R.boundary || inPoly(mid[0], mid[1], R.boundary);
    const ps = along(w, safety ? 3 : 4).filter(p => ok(p.x, p.z)); ps.forEach(p => { p.y = baseH(p.x, p.z); });
    (safety ? netPosts : farmPosts).push(...ps);
    for (let i = 0; i < ps.length - 1; i++) {
      const a = ps[i], b = ps[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z); if (L > 6) continue;
      if (gates.some(g => Math.hypot(g.w[0] - (a.x + b.x) / 2, g.w[1] - (a.z + b.z) / 2) < 2.2)) continue; // the opening at a gate
      addBarrier(a, b, safety ? 1.2 : 1.1, safety ? 'net' : 'fence');
      if (safety) {
        const u0 = i * 3 / 1.2, u1 = u0 + L / 1.2;
        netPos.push(a.x, a.y, a.z, b.x, b.y, b.z, b.x, b.y + 1.2, b.z, a.x, a.y, a.z, b.x, b.y + 1.2, b.z, a.x, a.y + 1.2, a.z);
        netUv.push(u0, 0, u1, 0, u1, 1, u0, 0, u1, 1, u0, 1);
      } else for (const h of [.45, .75, 1.05]) wires.push(a.x, a.y + h, a.z, b.x, b.y + h, b.z);
    }
  }
  if (netPos.length) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(netPos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(netUv, 2)); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: netTex, transparent: true, alphaTest: .35, side: THREE.DoubleSide, roughness: .8 })); m.castShadow = true; worldGroup.add(m);
  }
  inst(new THREE.CylinderGeometry(.035, .035, 1.35, 5).translate(0, .67, 0), M(0x2a2d33), netPosts, (p, ob) => ob.position.set(p.x, p.y - .05, p.z));
  inst(new THREE.CylinderGeometry(.06, .07, 1.25, 6).translate(0, .62, 0), M(0x6b5a44, { roughness: .95 }), farmPosts, (p, ob) => ob.position.set(p.x, p.y - .05, p.z));
  lines(wires, 0x8a8f96);

  // padding wrapped round lift towers that stand on a run
  const padded = bigTowers.filter(t => pisteAt(t.x, t.z, 0) > .3 || pisteAt(t.x, t.z, 1) > .3);
  inst(new THREE.CylinderGeometry(.78, .78, 2.1, 14).translate(0, 1.05, 0), M(R.mtnKey === 'coronet' ? 0xc8202f : 0x1f5fbf, { roughness: .6 }), padded, (t, ob) => { ob.position.set(t.x, t.y, t.z); if (t.surface) ob.scale.set(.6, 1, .6); });

  // trail-marker poles down both edges of every groomer, topped in the run's colour
  const DIFF_C = { novice: 0x2fae5c, easy: 0x2fae5c, intermediate: 0x2f6fd6, advanced: 0x15171c, expert: 0x15171c, extreme: 0x15171c };
  const markers = [];
  for (const r of R.runs) {
    if (r.kind !== 'groomed') continue;
    for (const p of along(r.w, 42, 12)) for (const side of [-1, 1]) {
      const x = p.x + Math.cos(p.a) * side * (r.half + 1.2), z = p.z + Math.sin(p.a) * side * (r.half + 1.2);
      if (!ok(x, z) || pisteAt(x, z, 0) > .9 || bigTowers.some(t => Math.abs(t.x - x) < 5 && Math.abs(t.z - z) < 5) || bigBuildings.some(b => inPoly(x, z, b.w))) continue;
      markers.push({ x, z, y: baseH(x, z), c: DIFF_C[r.diff] || 0x2f6fd6 });
    }
  }
  inst(bambooG, bambooM, markers, (m, ob) => ob.position.set(m.x, m.y - .05, m.z));
  inst(new THREE.CylinderGeometry(.04, .04, .42, 6).translate(0, 1.38, 0), new THREE.MeshStandardMaterial({ roughness: .5 }), markers, (m, ob) => ob.position.set(m.x, m.y - .05, m.z), m => m.c);

  // access roads and service roads: ploughed gravel with snow banked along both sides
  const roadPos = [], bankPos = [];
  const strip = (arr, a, b, off0, off1, lift0, lift1) => {
    const n0 = { x: Math.cos(a.a), z: Math.sin(a.a) }, n1 = { x: Math.cos(b.a), z: Math.sin(b.a) };
    const P = (p, n, off, lift) => [p.x + n.x * off, baseH(p.x + n.x * off, p.z + n.z * off) + lift, p.z + n.z * off];
    const a0 = P(a, n0, off0, lift0), a1 = P(a, n0, off1, lift1), b0 = P(b, n1, off0, lift0), b1 = P(b, n1, off1, lift1);
    arr.push(...a0, ...b0, ...b1, ...a0, ...b1, ...a1);
  };
  for (const r of F.roads || []) {
    const ps = along(r.pts.map(W2), 4); const hw = r.w / 2;
    for (let i = 0; i < ps.length - 1; i++) {
      const a = ps[i], b = ps[i + 1]; if (!ok(a.x, a.z) || !ok(b.x, b.z) || bigBuildings.some(q => inPoly(a.x, a.z, q.w))) continue;
      strip(roadPos, a, b, -hw, hw, .2, .2);
      for (const s2 of [-1, 1]) strip(bankPos, a, b, s2 * hw, s2 * (hw + 1.4), .2, .55);
    }
  }
  for (const [pos, mat] of [[roadPos, M(0x54514b, { roughness: .95 })], [bankPos, M(0xeef2f6, { roughness: .9 })]]) {
    if (!pos.length) continue;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
    Object.assign(mat, { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }); // drawn over the coarser terrain mesh
    const m = new THREE.Mesh(g, mat); m.receiveShadow = true; worldGroup.add(m);
  }

  // power lines: timber poles with a crossarm, three wires sagging between them
  const poles = (F.poles || []).map(W2).filter(([x, z]) => ok(x, z)).map(([x, z]) => ({ x, z, y: baseH(x, z) }));
  poles.forEach(p => { let best = 1e9; for (const q of poles) { const d = Math.hypot(q.x - p.x, q.z - p.z); if (q !== p && d < best) { best = d; p.dir = Math.atan2(q.z - p.z, q.x - p.x); } } });
  inst(new THREE.CylinderGeometry(.11, .15, 9, 7).translate(0, 4.5, 0), M(0x5d4a36, { roughness: .95 }), poles, (p, ob) => ob.position.set(p.x, p.y - .2, p.z));
  inst(new THREE.BoxGeometry(.12, .12, 1.8), M(0x5d4a36, { roughness: .95 }), poles, (p, ob) => { ob.position.set(p.x, p.y + 8.5, p.z); ob.rotation.y = -(p.dir || 0); });
  const pw = [];
  for (const ln of F.power || []) {
    const ps = ln.pts.map(W2).map(([x, z]) => poles.reduce((b, p) => { const d = Math.hypot(p.x - x, p.z - z); return d < b.d ? { d, p } : b; }, { d: 6, p: null }).p).filter(Boolean);
    for (let i = 0; i < ps.length - 1; i++) {
      const a = ps[i], b = ps[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z); if (L < 3 || L > 220) continue;
      for (const off of [-.8, 0, .8]) {
        const ox = (pp) => { const d = pp.dir || 0; return { x: pp.x - Math.sin(d) * off, y: pp.y + 8.6 + (off ? 0 : .35), z: pp.z + Math.cos(d) * off }; };
        sagSpan(pw, ox(a), ox(b), L * .018, 6);
      }
    }
  }
  lines(pw, 0x2a2d33);

  // lakes and tarns, frozen and snow-dusted in winter
  for (const wt of F.water || []) {
    const w = wt.pts.map(W2); if (!w.every(([x, z]) => ok(x, z))) continue;
    // the ice sits just above nearly all of the lake bed, so the terrain's small bumps don't poke through it
    const hs = []; let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const [x, z] of w) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    for (let x = x0; x <= x1; x += 5) for (let z = z0; z <= z1; z += 5) if (inPoly(x, z, w)) hs.push(baseH(x, z));
    hs.sort((a, b) => a - b);
    const y = (hs.length ? hs[Math.floor(hs.length * .9)] : Math.min(...w.map(([x, z]) => baseH(x, z)))) + .3;
    const g = new THREE.ShapeGeometry(new THREE.Shape(w.map(([x, z]) => new THREE.Vector2(x, -z)))); g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, M(0xd6e4ee, { roughness: .28 })); m.position.y = y; m.receiveShadow = true; worldGroup.add(m);
    if (wt.name) { const cx = w.reduce((s2, p) => s2 + p[0], 0) / w.length, cz = w.reduce((s2, p) => s2 + p[1], 0) / w.length; label(wt.name, cx, y + 6, cz, 12); }
  }

  // named boulders from the map
  const rocks = (F.rocks || []).map(W2).filter(([x, z]) => ok(x, z));
  inst(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: R.bd.rock, flatShading: true, roughness: 1 }), rocks, ([x, z], ob) => { const sz = 1.4 + rr() * 1.6; ob.position.set(x, baseH(x, z) + sz * .2, z); ob.rotation.set(rr() * 3, rr() * 3, rr() * 3); ob.scale.set(sz * 1.2, sz * .8, sz); });

  // snow guns: a fan gun on its carriage, aimed down the fall line
  for (const [x, z] of (F.snowguns || []).map(W2).filter(([x, z]) => ok(x, z))) {
    const grp = new THREE.Group(); grp.position.set(x, baseH(x, z), z); grp.rotation.y = -fallHeading(x, z); worldGroup.add(grp);
    const grey = M(0x3a3f47, { metalness: .4, roughness: .5 }), yellow = M(0xf2c230, { roughness: .5 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.4, .35, 1.2), grey); base.position.y = .45; grp.add(base);
    for (const sx of [-.6, .6]) { const wh = new THREE.Mesh(new THREE.CylinderGeometry(.3, .3, .18, 14), M(0x15181e)); wh.rotation.z = Math.PI / 2; wh.position.set(sx, .3, -.3); grp.add(wh); }
    const yoke = new THREE.Mesh(new THREE.BoxGeometry(.12, 1.1, .12), grey); yoke.position.set(0, 1.1, 0); grp.add(yoke);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(.62, .55, 1.3, 20, 1, true), yellow); barrel.material.side = THREE.DoubleSide;
    barrel.rotation.x = Math.PI / 2 - .45; barrel.position.set(0, 1.75, -.1); barrel.castShadow = true; grp.add(barrel);
  }
}
function addBigProps() {
  const wood = new THREE.MeshStandardMaterial({ color: 0x7a5a3c, roughness: .8 }), roof = new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: .7 }), glass = new THREE.MeshStandardMaterial({ color: 0x9fc4e8, roughness: .2, metalness: .4 });
  // base area buildings beside the bottom of the main lift
  const ch = bigLifts.find(l => R.mtn.baseLift.test(l.name)) || bigLifts[0];
  let bx = ch.b.x - ch.dir.x * 30 + ch.perp.x * 40, bz = ch.b.z - ch.dir.z * 30 + ch.perp.z * 40, plateX = bx + 6, plateZ = bz - 22;
  bigBuildings = [];
  if (R.bld && R.bld.length) {
    addBigBuildings();
    if (R.realBase) {
      bx = R.realBase.x; bz = R.realBase.z;
      const ux = R.spawn.x - bx, uz = R.spawn.z - bz, ul = Math.hypot(ux, uz) || 1;
      plateX = bx + ux / ul * (R.realBase.r + 10); plateZ = bz + uz / ul * (R.realBase.r + 10);
    }
  }
  R.base = { x: bx, z: bz };
  if (!(R.bld && R.bld.length)) [[-24, 10, 26, 9], [12, 26, 18, 7], [34, -4, 14, 6]].forEach(([ox, oz, w, h]) => {
    const x = bx + ox, z = bz + oz, y = baseH(x, z);
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h + 3, w * .6), wood); b.position.set(x, y + h / 2 - 1.5, z); b.castShadow = true; worldGroup.add(b);
    const r = new THREE.Mesh(new THREE.CylinderGeometry(.01, w * .62, 3.5, 4, 1), roof); r.rotation.y = Math.PI / 4; r.scale.set(1, 1, .6); r.position.set(x, y + h + 1.2, z); r.castShadow = true; worldGroup.add(r);
    const gl = new THREE.Mesh(new THREE.BoxGeometry(w * .8, h * .35, .1), glass); gl.position.set(x, y + h * .55, z + w * .3 + .06); worldGroup.add(gl);
  });
  const plate = (x, z, text, sub, bg, fg, face, wdt = 6) => {
    const tex = canvasTex(1024, 220, (g, w) => { g.fillStyle = bg; g.fillRect(0, 0, w, 220); g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '900 104px "Big Shoulders Display", Impact, sans-serif'; g.fillText(text, w / 2, 82); g.font = '700 46px "Barlow Semi Condensed", Arial, sans-serif'; g.fillText(sub, w / 2, 178); });
    const y = baseH(x, z), s = new THREE.Mesh(new THREE.PlaneGeometry(wdt, wdt * 220 / 1024), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
    s.position.set(x, y + 2.6, z); s.rotation.y = face; worldGroup.add(s);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(.07, .07, 2.4, 6), roof); post.position.set(x, y + 1.2, z); post.castShadow = true; worldGroup.add(post);
  };
  const a = fallHeading(R.spawn.x, R.spawn.z);
  plate(R.spawn.x - Math.cos(a) * 6, R.spawn.z - Math.sin(a) * 6, R.summitName.toUpperCase(), `${fmt(Math.round(baseH(R.spawn.x, R.spawn.z)))} M`, '#f2f6fa', '#0d1826', a + Math.PI);
  plate(plateX, plateZ, 'BASE AREA', 'LODGE · LIFTS', '#ff6b2c', '#1b0c04', Math.atan2(R.spawn.x - plateX, R.spawn.z - plateZ));
  // named spots on the map with no building of their own: lookouts, the Remarkables Ice Bar
  for (const sg of R.signs || []) {
    const [x, z] = sg.w, face = Math.atan2(R.spawn.x - x, R.spawn.z - z);
    plate(x + 3, z, sg.name.toUpperCase(), sg.kind === 'viewpoint' ? 'LOOKOUT' : sg.kind === 'bar' ? 'BAR' : 'CAFÉ', '#f2f6fa', '#0d1826', face, 4.6);
    if (sg.kind === 'bar') { // carved from snow and ice
      const ice = new THREE.MeshStandardMaterial({ color: 0xcfe8f5, roughness: .15, transparent: true, opacity: .88 }), y = baseH(x, z);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(5, 1.15, 1.1), ice); bar.position.set(x, y + .55, z); bar.rotation.y = face; bar.castShadow = true; worldGroup.add(bar);
      for (let k = -2; k <= 2; k += 2) { const st = new THREE.Mesh(new THREE.CylinderGeometry(.3, .34, .75, 10), ice); st.position.set(x + Math.cos(face) * k + Math.sin(face) * 1.4, y + .37, z - Math.sin(face) * k + Math.cos(face) * 1.4); worldGroup.add(st); }
    }
  }
  // a trail sign at the top of each named run, with its difficulty
  const DIFF = { novice: ['#2fae5c', 'BEGINNER'], easy: ['#2fae5c', 'EASY'], intermediate: ['#2f6fd6', 'INTERMEDIATE'], advanced: ['#15171c', 'ADVANCED'], expert: ['#15171c', 'EXPERT'], extreme: ['#15171c', 'EXTREME'], freeride: ['#ff6b2c', 'TERRAIN PARK'] };
  const seen = new Set();
  for (const r of R.runs) {
    if (!r.name || seen.has(r.name) || polyLine(r.w).total < 120) continue; seen.add(r.name);
    const [x0, z0] = r.w[0], [x1, z1] = r.w[1], h = Math.atan2(x1 - x0, -(z1 - z0)), rx = Math.cos(h), rz = Math.sin(h);
    const [col, label] = DIFF[r.diff] || DIFF.intermediate;
    plate(x0 + rx * 9, z0 + rz * 9, r.name.toUpperCase(), label, col, '#f2f6fa', -h + Math.PI, 4.2);
  }
  // rocks on the steep ground, kept off the runs and parks
  const rr = rng(29), geo = new THREE.DodecahedronGeometry(1, 0), items = [];
  for (let tries = 0; tries < 9000 && items.length < 260; tries++) {
    const x = TOPO.xMin + 40 + rr() * (TOPO.xMax - TOPO.xMin - 80), z = TOPO.zMin + 40 + rr() * (TOPO.zMax - TOPO.zMin - 80);
    const steep = Math.hypot(topoLin(x + 6, z) - topoLin(x - 6, z), topoLin(x, z + 6) - topoLin(x, z - 6)) / 12;
    if (steep < .45 || groomedAt(x, z) > .05) continue;
    if (kicks.some(k => x > k.bx0 - 8 && x < k.bx1 + 8 && z > k.bz0 - 8 && z < k.bz1 + 8)) continue;
    items.push([x, baseH(x, z), z, .7 + rr() * 2.6]);
  }
  const im = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: R.bd.rock, flatShading: true, roughness: 1 }), items.length), o = new THREE.Object3D();
  items.forEach(([x, y, z, s], i) => { o.position.set(x, y - s * .25, z); o.rotation.set(rr() * 3, rr() * 3, rr() * 3); o.scale.set(s * (.8 + rr() * .6), s * (.5 + rr() * .4), s * (.8 + rr() * .6)); o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
  im.castShadow = true; im.receiveShadow = true; worldGroup.add(im);
}
