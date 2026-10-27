// Rider visuals and camera.
'use strict';
/* ============================================================
   Rider visuals & camera
   ============================================================ */
const cam = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), look: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1), yaw: 0, t: 0 };
const riderAnim = { edgeSide: 0, plant: null, wasPipe: false }, poseCtx = {};
const AX_Y = UP;
function updateRiderVisual(dt) {
  const air = P.state === 'air', ground = P.state === 'ground';
  rider.root.position.set(P.x, P.y, P.z);
  const heading = air ? Math.atan2(P.vx, -P.vz) : P.th;
  rider.root.rotation.set(P.pitch, -heading, 0);
  rider.lean.rotation.z = lerp(rider.lean.rotation.z, ground ? -P.lean : 0, damp(10, dt));
  if (air || P.state === 'bail') rider.trick.quaternion.copy(P.q);
  else if (P.state === 'rail') rider.trick.quaternion.slerp(P.q, damp(22, dt));
  else {
    const b = P.butter;
    yawQ((P.sw ? Math.PI : 0) + (b ? b.yaw : 0) + P.skid * 1.05 * P.skidSide, _q);
    if (b) _q.multiply(_q2.setFromAxisAngle(XA, b.press === 'nose' ? -.24 : .24));
    rider.trick.quaternion.slerp(_q, damp(16, dt));
  }
  if (P.state === 'bail') { const upY = _v.set(0, 1, 0).applyQuaternion(P.q).y; rider.root.position.y += P.bounce - (1 - Math.abs(upY)) * .72 + (upY < 0 ? .5 : 0); }
  else if (ground && P.mogY) rider.root.position.y += P.mogY; // feet ride over the moguls
  // leg spring: landings and transitions compress, then rebound
  P.sqv += (-70 * P.sq - 10 * P.sqv) * dt; P.sq += P.sqv * dt;
  const wm = air ? P.w.length() : 0;
  const tuck = air && wm > 2.5, open = air && !tuck && P.air.t > .3;
  const bt = BAIL_T - P.bailT;
  let c = air ? (tuck ? .85 : open ? .15 : .35) : P.state === 'rail' ? .45 : P.state === 'bail' ? (bt < .7 ? .6 : bt < 1.7 ? .1 : .95 - (bt - 1.7) * 1.2) : P.crouch;
  c = clamp(c + Math.max(0, P.sq), 0, 1);
  // cues for the pose layer: landing absorption, pop wind-up and release, rail balance, pole plants, idling
  const RA = riderAnim;
  if (P.sketchT > 0) P.sketchT -= dt;
  if (gear === 'ski' && ground && P.s > 5 && Math.abs(P.edge) > .22) { const sg = Math.sign(P.edge); if (sg !== RA.edgeSide) { RA.edgeSide = sg; RA.plant = { side: sg, t: 0 }; } }
  if (RA.plant) { RA.plant.t += dt; if (RA.plant.t > .45) RA.plant = null; }
  if (ground) RA.wasPipe = !!P.pipe; else if (!air) RA.wasPipe = false; // pipe airs keep reaching over the coping
  const poseGrab = air && P.air.grab && input.grab ? input.grab : null, pc = poseCtx;
  pc.air = air; pc.bail = P.state === 'bail'; pc.carve = ground ? P.lean / .95 : 0; pc.spin = air ? P.w.y : P.state === 'bail' ? BAIL_T - P.bailT : 0; pc.windup = ground ? P.windup : 0; pc.tuck = tuck; pc.open = open; pc.press = P.butter ? P.butter.press : null;
  pc.absorb = ground ? clamp(P.sq * 2.2, 0, 1) : 0; pc.load = ground && P.charge > 0 ? P.charge : 0; pc.popT = air && P.air.popped ? P.air.t : null; pc.rail = P.state === 'rail'; pc.bal = P.state === 'rail' ? P.rail.bal : 0;
  pc.gtuck = ground && input.tuck && P.s > 4; pc.plant = RA.plant; pc.sketch = ground && P.sketchT > 0 ? P.sketchT : 0; pc.idle = ground && P.s < 1 && !P.charge;
  // richer cues: speed, vertical speed and time to touchdown, flip rate, switch, slide, pipe pump
  pc.speed = ground ? P.s : air ? Math.hypot(P.vx, P.vz) : P.state === 'bail' ? P.s : 0; pc.vy = air ? P.vy : 0; pc.flip = air ? Math.hypot(P.w.x, P.w.z) : P.state === 'bail' ? P.w.length() : 0;
  pc.ttl = air && P.vy < 0 ? clamp((P.y - H(P.x, P.z)) / -P.vy, 0, 9) : 9; pc.sw = ground && !!P.sw; pc.perp = P.state === 'rail' && !!P.rail.perp;
  pc.pipe = ground && !!P.pipe || air && RA.wasPipe; pc.pw = ground && P.pipe ? clamp(P.pv / 8, -1, 1) : 0;
  rider.pose(c, poseGrab, dt, poseCtx);
  recCapture(c, poseGrab, poseCtx);
  // snow FX from the gear
  if (ground && P.s > 1) {
    const d = { x: Math.sin(P.th), z: -Math.cos(P.th) }, rx = Math.cos(P.th), rz = Math.sin(P.th);
    trails.add(P.x, P.z, P.th, gear === 'ski' ? [-.13, .13] : [0], gear === 'ski' ? .09 + P.skid * .5 : .27 + P.skid * .9);
    const ed = Math.abs(P.edge);
    if (R.snowing && R.big && ed > .15 && P.s > 6 && groomedAt(P.x, P.z) < .5) emit(P.x, P.y, P.z, d.x * P.s * .3, 1.8, d.z * P.s * .3, 3, 2.4, .55);
    if (ed > .25 && P.s > 6) {
      const out = -Math.sign(P.hv || P.edge), n = Math.floor(P.s * ed * .22 + Math.random());
      emit(P.x, P.y, P.z, rx * out * (2 + 3 * ed) + d.x * P.s * .35, 1.4, rz * out * (2 + 3 * ed) + d.z * P.s * .35, n, 1.6, .26);
    }
    if (P.skid > .3 && P.s > 3) emit(P.x, P.y, P.z, -rx * P.skidSide * 4 + d.x * P.s * .5, 2.2, -rz * P.skidSide * 4 + d.z * P.s * .5, Math.floor(5 * P.skid), 2.5, .4);
    if (P.butter && Math.random() < .6) emit(P.x, P.y, P.z, 0, 1, 0, 2, 2, .3);
    if (input.tuck && P.s > 16 && Math.random() < .4) emit(P.x, P.y, P.z, d.x * P.s * .2, .6, d.z * P.s * .2, 1, 1, .2);
  } else trails.cut();
  if (P.state === 'rail' && Math.random() < .6) emit(P.x, P.y, P.z, (Math.random() - .5) * 2, 1, 1.2, 1, 1, .18);
}
function updateCamera(dt) {
  if (mode === 'lift' || (mode === 'paused' && pausedFrom === 'lift') || mode === 'map' || mode === 'loading') {
    if (!lift) return;
    const lf = lift.L;
    const lk = lift.look || 0, ca = Math.cos(lk), sa = Math.sin(lk);
    const bx = -lf.dir.x * 6.5 - lf.perp.x * 2.2, bz = -lf.dir.z * 6.5 - lf.perp.z * 2.2; // behind the chair, swung round by the look angle
    cam.pos.set(lift.pos.x + bx * ca - bz * sa, lift.pos.y - .6, lift.pos.z + bx * sa + bz * ca); camera.position.copy(cam.pos);
    cam.look.set(lift.pos.x - bx * ca + bz * sa, lift.pos.y - 2.6, lift.pos.z - bx * sa - bz * ca); camera.lookAt(cam.look);
    return;
  }
  if (mode === 'menu') {
    cam.t += dt * .12;
    const rp = rider.root.position, ang = .9 + Math.sin(cam.t) * .5, wide = camera.aspect > 1.1;
    camera.position.set(rp.x + Math.sin(ang) * 4.6, rp.y + 1.7, rp.z + Math.cos(ang) * 4.6);
    const right = new THREE.Vector3(Math.cos(ang), 0, -Math.sin(ang));
    camera.lookAt(rp.x - (wide ? right.x * 2.3 : 0), rp.y + (wide ? 1 : .2), rp.z - (wide ? right.z * 2.3 : 0));
    return;
  }
  const air = P.state === 'air';
  const heading = air ? Math.atan2(P.vx, -P.vz) : P.th;
  let dy = heading * (R.big ? 1 : .85) - cam.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  cam.yaw += dy * damp(air ? 1.6 : 3.2, dt);
  cam.dir.set(Math.sin(cam.yaw), 0, -Math.cos(cam.yaw));
  const sp = air ? Math.hypot(P.vx, P.vz) : P.s;
  const back = S.camDist + (air ? 1.4 : 0) + clamp(sp - 14, 0, 10) * .1, up = S.camHeight + (air ? .7 : 0);
  const want = _v3.set(P.x - cam.dir.x * back, P.y + up, P.z - cam.dir.z * back);
  const gh = H(want.x, want.z) + 1.3; if (want.y < gh) want.y = gh;
  if (cam.pos.lengthSq() === 0) { cam.pos.copy(want); cam.vel.set(0, 0, 0); }
  // critically damped spring: smooth without the rubber-band lag of a plain lerp
  const wn = 6.5, wy = air ? 3.8 : 6;
  cam.vel.x += (wn * wn * (want.x - cam.pos.x) - 2 * wn * cam.vel.x) * dt;
  cam.vel.z += (wn * wn * (want.z - cam.pos.z) - 2 * wn * cam.vel.z) * dt;
  cam.vel.y += (wy * wy * (want.y - cam.pos.y) - 2 * wy * cam.vel.y) * dt;
  cam.pos.addScaledVector(cam.vel, dt);
  const lk = _v.set(P.x + cam.dir.x * 5.5, P.y + .85 + (air ? -.3 : 0), P.z + cam.dir.z * 5.5);
  cam.look.lerp(lk, damp(9, dt));
  camera.position.copy(cam.pos);
  const reduce = reduceMotion();
  if (P.shake > 0 && !reduce && S.camShake) { camera.position.x += (Math.random() - .5) * P.shake; camera.position.y += (Math.random() - .5) * P.shake; }
  P.shake = Math.max(0, P.shake - dt * 1.5);
  camera.position.y -= Math.max(0, P.sq) * .5; // the camera sinks a touch with a landing
  if (!reduce && S.camShake && P.state === 'ground' && sp > 17) { // smooth high-speed buffet
    cam.t += dt; const k = Math.min(.05, (sp - 17) * .004);
    camera.position.x += (Math.sin(cam.t * 31) + Math.sin(cam.t * 47.3)) * k * .5; camera.position.y += (Math.sin(cam.t * 37.7) + Math.sin(cam.t * 19.1)) * k * .5;
  }
  camera.lookAt(cam.look);
  if (!reduce && P.state === 'ground') camera.rotateZ(-P.lean * .07);
  camera.fov = lerp(camera.fov, baseFov() + (reduce ? 0 : clamp(sp - 12, 0, 14) * .55 + (air ? 3 : 0)), damp(2, dt)); camera.updateProjectionMatrix();
}

