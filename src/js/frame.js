// Main frame loop.
'use strict';
/* ============================================================
   Main loop
   ============================================================ */
let lastDraw = 0;
const nightSort = { poles: null, lights: null, menu: false, x: 0, z: 0, pz: 0 };
let lastT = performance.now();
let fpsOn = S.fps, fpsAcc = 0, fpsN = 0, fpsWorst = 0;
let frameFails = 0;
function frame(now) {
  try { frameStep(now); frameFails = 0; }
  catch (e) {
    reportError(e);
    if (++frameFails >= 10) { // the same failure every frame: stop riding and go back to a known-good screen
      frameFails = 0;
      try { freeroam = false; lift = null; goMenu(); } catch (e2) { reportError(e2, true); }
    }
  }
  finally { requestAnimationFrame(frame); }
}
function frameStep(now) {
  const rawDt = (now - lastT) / 1000;
  const dt = clamp(rawDt, 0, .05) * (slowmo && mode === 'play' ? .35 : 1); lastT = now; // never negative, even if the clock steps back
  if (mode === 'loading') return; // (frame() re-arms rAF) the world is being built in pieces; nothing to simulate or draw yet
  if (slowmo && mode === 'play') { run.slowmo = true; hudNote('Slow-mo is on. This lap won’t be ranked.', 'slowmo', 1e9); }
  if (fpsOn) { fpsAcc += rawDt; fpsN++; fpsWorst = Math.max(fpsWorst, rawDt); if (fpsAcc > .5) { $('fps').textContent = `${Math.round(fpsN / fpsAcc)} fps · worst ${Math.round(fpsWorst * 1000)} ms · ${renderer.info.render.triangles.toLocaleString()} tris · ${qualityKey}${FX() && !post ? ' (no post-fx)' : ''}`; fpsAcc = 0; fpsN = 0; fpsWorst = 0; } }
  if (mode === 'play') { readInput(); step(dt); updateGhost(dt); if (tut.on) tutTick(dt); }
  else if (mode === 'lift') readInput();
  else if (mode === 'replay') replayStep(dt);
  if (contest.on) contestTick(dt);
  updatePeers(dt);
  if (R.big && liftSets.length) updateBigChairs(dt);
  if (mode === 'lift') liftStep(dt); // your own chair, on top of the animated ones
  for (const c of chairs) { c.u += c.dir * 4.5 * dt; chairPos(c); }
  if (nightLights.length) {
    // the nearest poles only change as the rider travels, so re-sort when they've moved 6 m (or the scene changed), not every frame
    const ref = mode === 'menu' ? -150 : P.z - 25, ns = nightSort;
    if (ns.poles !== nightPoles || ns.lights !== nightLights || ns.menu !== (mode === 'menu') || Math.abs(ns.x - P.x) + Math.abs(ns.z - ref) > 6 || (R.big && Math.abs(ns.pz - P.z) > 6)) {
      const d2 = a => (a.x - P.x) * (a.x - P.x) + (a.z - P.z) * (a.z - P.z);
      const near = nightPoles.slice().sort(R.big ? (a, b) => d2(a) - d2(b) : (a, b) => Math.abs(a.z - ref) - Math.abs(b.z - ref)).slice(0, nightLights.length);
      nightLights.forEach((l, i) => near[i] ? l.position.copy(near[i]) : l.position.set(0, -9999, 0));
      Object.assign(ns, { poles: nightPoles, lights: nightLights, menu: mode === 'menu', x: P.x, z: ref, pz: P.z });
    }
  }
  if (flakes) {
    flakes.position.copy(camera.position);
    const p = flakes.geometry.attributes.position.array;
    const fall = R.storm ? 3.4 : 1.3, gust = R.storm ? 7 + Math.sin(now * .0007) * 3 : 0;
    for (let i = 0; i < p.length; i += 3) { p[i + 1] -= fall * dt; p[i] += (Math.sin(now * .0005 + i) * .2 + gust) * dt; if (p[i + 1] < -20) p[i + 1] += 40; if (p[i] > 35) p[i] -= 70; }
    flakes.geometry.attributes.position.needsUpdate = true;
  }
  if (mode !== 'lift' && !(mode === 'paused' && pausedFrom === 'lift') && mode !== 'map' && mode !== 'loading' && mode !== 'replay') updateRiderVisual(dt);
  if (mode === 'photo') photoStep(rawDt > 0 ? Math.min(rawDt, .05) : 0);
  else if (mode !== 'replay') updateCamera(dt);
  updateSpray(dt);
  if (mode === 'play') {
    updateHUD(dt);
    const surf = R.big && P.state === 'ground' && groomedAt(P.x, P.z) < .5 ? (R.snowing ? 'powder' : 'offpiste') : 'groomed', surfW = R.powder && P.state === 'ground' ? 'powder' : surf;
    Sfx.update(P.state === 'rail' ? P.rail.sp : P.s, P.state === 'air', P.state === 'ground' ? Math.abs(P.edge) * clamp(P.s / 12, 0, 1) + P.skid * .6 : 0, P.state === 'rail', surfW, false, P.state === 'air' ? P.w.length() : 0);
  } else if (Sfx.ctx) Sfx.update(0, false, 0, false, 'groomed', mode === 'lift');
  const fp = mode === 'menu' ? new THREE.Vector3(0, H(0, -150), -150) : rider.root.position;
  const sd = new THREE.Vector3(...R.sunDir).normalize();
  sun.position.copy(fp).addScaledVector(sd, 120); sunTarget.position.copy(fp); sunTarget.updateMatrixWorld();
  skyMesh.position.copy(camera.position);
  // behind the menu, pause and results overlays the scene only needs ~30 fps
  if (!((mode === 'menu' || mode === 'paused' || mode === 'results') && now - lastDraw < 30)) { lastDraw = now; renderScene(now, dt); }
}

