// Snow spray particles and tracks in the snow.
'use strict';
/* ============================================================
   Snow spray: soft round particles that puff out as they fade
   ============================================================ */
const PN = 1200;
const pPos = new Float32Array(PN * 3).fill(-1e5), pVel = new Float32Array(PN * 3), pLife = new Float32Array(PN), pMax = new Float32Array(PN).fill(1), pBase = new Float32Array(PN), pSize = new Float32Array(PN), pAlpha = new Float32Array(PN);
let pI = 0;
const sprGeo = new THREE.BufferGeometry();
sprGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
sprGeo.setAttribute('aSize', new THREE.BufferAttribute(pSize, 1));
sprGeo.setAttribute('aAlpha', new THREE.BufferAttribute(pAlpha, 1));
const sprayMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  uniforms: { uColor: { value: new THREE.Color(1, 1, 1) }, uScale: { value: 500 } },
  vertexShader: 'attribute float aSize; attribute float aAlpha; varying float vA; uniform float uScale; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = aSize * uScale / max(0.1, -mv.z); vA = aAlpha; gl_Position = projectionMatrix * mv; }',
  fragmentShader: 'uniform vec3 uColor; varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.05, d); gl_FragColor = vec4(uColor, a * vA); }'
});
const spray = new THREE.Points(sprGeo, sprayMat); spray.frustumCulled = false; spray.renderOrder = 2; scene.add(spray);
function emit(x, y, z, vx, vy, vz, n, spread, size = .3) {
  const want = n * Q().particles * (R.sprayK || 1); n = Math.floor(want) + (Math.random() < want % 1 ? 1 : 0);
  for (let k = 0; k < n; k++) {
    const i = pI++ % PN;
    pPos[i * 3] = x + (Math.random() - .5) * .35; pPos[i * 3 + 1] = y + Math.random() * .12; pPos[i * 3 + 2] = z + (Math.random() - .5) * .35;
    pVel[i * 3] = vx + (Math.random() - .5) * spread; pVel[i * 3 + 1] = vy + Math.random() * spread * .6; pVel[i * 3 + 2] = vz + (Math.random() - .5) * spread;
    pMax[i] = pLife[i] = .45 + Math.random() * .6; pBase[i] = size * (.6 + Math.random() * .8);
  }
}
function updateSpray(dt) {
  for (let i = 0; i < PN; i++) {
    if (pLife[i] <= 0) { pAlpha[i] = 0; continue; }
    pLife[i] -= dt;
    if (pLife[i] <= 0) { pPos[i * 3 + 1] = -1e5; pAlpha[i] = 0; continue; }
    const k = pLife[i] / pMax[i];
    pVel[i * 3 + 1] -= 5.5 * dt; const f = 1 - 2.2 * dt;
    pVel[i * 3] *= f; pVel[i * 3 + 2] *= f;
    pPos[i * 3] += pVel[i * 3] * dt; pPos[i * 3 + 1] += pVel[i * 3 + 1] * dt; pPos[i * 3 + 2] += pVel[i * 3 + 2] * dt;
    pSize[i] = pBase[i] * (1 + (1 - k) * 1.8); pAlpha[i] = k * k * .75;
  }
  sprGeo.attributes.position.needsUpdate = true; sprGeo.attributes.aSize.needsUpdate = true; sprGeo.attributes.aAlpha.needsUpdate = true;
  sprayMat.uniforms.uScale.value = renderer.domElement.height / (2 * Math.tan(camera.fov * Math.PI / 360));
}

/* ============================================================
   Tracks in the snow: ribbons laid down behind the board or skis
   ============================================================ */
const trailMat = new THREE.MeshBasicMaterial({ color: 0x4f6788, transparent: true, opacity: .14, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide });
trailMat.userData.lin = true;
const trails = (() => {
  const N = 1400; // ring buffer: each new sample overwrites the oldest slot and fixes up only its own quad
  const make = () => {
    const pos = new Float32Array(N * 2 * 3), idx = new Uint32Array(N * 6);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(idx, 1).setUsage(THREE.DynamicDrawUsage)); g.setDrawRange(0, 0);
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(N * 2 * 3).map((v, i) => i % 3 === 1 ? 1 : 0), 3));
    const m = new THREE.Mesh(g, trailMat); m.frustumCulled = false; m.receiveShadow = true; m.renderOrder = 1; scene.add(m);
    return { g, pos, idx, segs: new Int32Array(N), head: 0, count: 0 };
  };
  const tracks = [make(), make()];
  let seg = 0, last = null;
  const clear = t => { t.count = 0; t.head = 0; t.g.setDrawRange(0, 0); };
  function push(t, lx, ly, lz, ux, uy, uz) {
    const h = t.head, p = (h + N - 1) % N, i = h * 6, id = t.idx;
    t.pos[i] = lx; t.pos[i + 1] = ly; t.pos[i + 2] = lz; t.pos[i + 3] = ux; t.pos[i + 4] = uy; t.pos[i + 5] = uz;
    t.segs[h] = seg;
    id.fill(0, i, i + 6); // the quad from the slot being overwritten to its successor no longer exists
    if (t.count > 0 && t.segs[p] === seg) { const o = p * 6, a = p * 2, b = h * 2; id[o] = a; id[o + 1] = b; id[o + 2] = a + 1; id[o + 3] = a + 1; id[o + 4] = b; id[o + 5] = b + 1; }
    t.head = (h + 1) % N; if (t.count < N) t.count++;
    t.g.attributes.position.needsUpdate = true; t.g.index.needsUpdate = true; t.g.setDrawRange(0, t.count * 6);
  }
  return {
    reset() { for (const t of tracks) clear(t); last = null; seg++; },
    cut() { if (last) { seg++; last = null; } },
    add(x, z, th, offsets, width) {
      if (last && Math.hypot(x - last.x, z - last.z) < .45) return;
      last = { x, z };
      const rx = Math.cos(th), rz = Math.sin(th), hw = width / 2;
      for (let k = 0; k < offsets.length; k++) {
        const o = offsets[k], cx = x + rx * o, cz = z + rz * o;
        const lx = cx - rx * hw, lz = cz - rz * hw, ux = cx + rx * hw, uz = cz + rz * hw;
        push(tracks[k], lx, H(lx, lz) + .02, lz, ux, H(ux, uz) + .02, uz);
      }
      for (let k = offsets.length; k < tracks.length; k++) if (tracks[k].count) clear(tracks[k]);
    }
  };
})();

