// Game state and physics.
'use strict';
/* ============================================================
   Game state & physics
   Orientation in the air is a quaternion driven by an angular-velocity vector, so
   off-axis rotations (corks, rodeos, flatspins) come out of the maths rather than
   being faked from separate spin and flip angles.
   ============================================================ */
const G = 9.8;
const POP_V = 2.65, POP_CHARGE_V = 2.4; // pop launch speed (m/s) and the extra a full charge adds: about 0.36 m tapped, 1.3 m fully charged
const COMBO_WINDOW = 5; // seconds on the ground before a combo banks
const LIP_WINDOW = .22; // the rotation axis is set in this window after takeoff; later input only tilts it
let mode = 'menu';
const P = {};
let run = null, runRng = rng(1);
let challenge = null; // { resort, score, tag, code, id? }
const UP = new THREE.Vector3(0, 1, 0), XA = new THREE.Vector3(1, 0, 0);
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const yawQ = (a, out = new THREE.Quaternion()) => out.setFromAxisAngle(UP, a);

function resetPlayer() {
  barPrev = null; // no barrier check across a respawn
  Object.assign(P, {
    x: 0, z: -2, y: 0, vx: 0, vy: 0, vz: 0, s: 6, th: 0, hv: 0, edge: 0, lean: 0, state: 'ground', sw: false,
    q: new THREE.Quaternion(), w: new THREE.Vector3(), crouch: 0, charge: 0, windup: 0, air: null, rail: null, butter: null,
    bailT: 0, pitch: 0, finished: false, finishT: 0, sq: 0, sqv: 0, vyPrev: 0, skid: 0, skidSide: 1,
    railCool: null, railCoolT: 0, shake: 0, pipe: null, pu: 0, pv: 0, oob: null, bounce: 0, bounceV: 0, mogY: 0, mogC: 0
  });
  if (R.big && R.spawn) { P.x = R.spawn.x; P.z = R.spawn.z; P.th = fallHeading(P.x, P.z, 20); P.s = 2; }
  P.y = H(P.x, P.z);
  trails.reset();
}
function newRun() {
  run = { score: 0, combo: { pts: 0, mult: 0, timer: 0, list: [] }, tricks: [], bails: 0, maxAir: 0, done: false, seen: {}, laps: 0, time: 0, bestCombo: 0, bestMult: 0 };
  runRng = rng(R.code.charCodeAt(0) * 1013);
}
// Board/ski frame: +y is up through the rider, +z runs along the gear. Identity = riding regular.
function landErr(q) {
  const up = _v.set(0, 1, 0).applyQuaternion(q), f = _v2.set(0, 0, 1).applyQuaternion(q);
  const fh = Math.hypot(f.x, f.z) || 1e-6;
  return { tilt: Math.acos(clamp(up.y, -1, 1)), yaw: Math.acos(clamp(Math.abs(f.z) / fh, 0, 1)), fz: f.z, psi: Math.atan2(f.x, f.z) };
}
function nearestLandable(q, out) { return yawQ(Math.round(landErr(q).psi / Math.PI) * Math.PI, out); }
function newAir(extra) {
  return Object.assign({ t: 0, lip: null, yaw: 0, rot: 0, inv: 0, inverted: false, flips: [], maxTilt: 0, grab: null, grabs: new Set(), grabT: 0, sw: P.sw, fromRail: false, popped: false, settle: null, prewound: false }, extra);
}
function takeoff(vy, y) {
  const dx = Math.sin(P.th), dz = -Math.cos(P.th), b = P.butter;
  P.state = 'air'; P.vx = dx * P.s; P.vz = dz * P.s; P.vy = vy; if (y != null) P.y = y;
  P.air = newAir();
  // rolling off a bump or roller (not a kicker): a tuck or carve held from riding mustn't throw a flip or spin
  // until it's let go and pressed again; a pop or a kicker lip keeps the hold-to-set-up controls
  if (!kicks.some(k => P.x > k.bx0 - 3 && P.x < k.bx1 + 3 && P.z > k.bz0 - 3 && P.z < k.bz1 + 3)) P.air.hold = [Math.sign(input.pitch), Math.sign(input.steer)];
  // carry ground rotation into the air: a wound-up body or a spinning butter keeps turning
  P.q.copy(yawQ((P.sw ? Math.PI : 0) + (b ? b.yaw : 0)));
  P.w.set(0, P.windup * 6.5 + (b ? b.spinV : 0), 0);
  if (b) P.air.yaw = b.yaw;
  P.air.prewound = Math.abs(P.windup) > .3;
  P.butter = null; P.windup = 0; P.charge = 0; P.skid = 0;
  trails.cut();
}
function groundStep(dt, released) {
  if (pipes.length) { const pp = pipeAt(P.x, P.z); if (pp) return pipeStep(dt, released, pp); P.pipe = null; }
  const steerIn = clamp(input.steer + input.arrows, -1, 1), loading = input.jump;
  // pre-wind: hold a direction while loading the pop and the shoulders coil up
  if (loading && steerIn) P.windup = clamp(P.windup + steerIn * dt * 2.4, -1, 1);
  else if (!loading) P.windup = lerp(P.windup, 0, damp(8, dt));
  // butters: press the nose (or tail) and pivot on the snow
  if (input.butter && !P.butter && P.s > 2.5 && !P.finished) P.butter = { yaw: 0, spinV: 0, press: input.brake ? 'tail' : 'nose', t: 0 };
  if (P.butter) {
    const b = P.butter; b.t += dt;
    b.spinV = lerp(b.spinV, steerIn * 5.5, damp(steerIn ? 5 : 2.5, dt));
    b.yaw += b.spinV * dt;
    if ((!input.butter && !released) || b.t > 2.2) finishButter();
  }
  // carving: the edge sets the arc radius, so turns are arcs rather than heading snaps
  P.edge = lerp(P.edge, (P.butter ? 0 : steerIn) * (loading ? .4 : 1), damp(6, dt));
  const Rmin = gear === 'ski' ? 8.5 : 9.5;
  let hvT = clamp(P.edge * Math.max(1.1, P.s / Rmin), -2.3, 2.3);
  if (R.big) {
    // no course to follow: drift gently toward the local fall line when the rider lets go
    if (!steerIn && P.s > 3) { let d = fallHeading(P.x, P.z, 4) - P.th; d = Math.atan2(Math.sin(d), Math.cos(d)); hvT += d * .25; }
  } else {
    if (!steerIn) hvT -= P.th * .5;
    const ax = Math.abs(P.x) - W / 2; if (ax > 0) hvT -= Math.sign(P.x) * Math.min(ax, 10) * .14;
  }
  P.hv = lerp(P.hv, hvT, damp(5, dt));
  P.th = R.big ? Math.atan2(Math.sin(P.th + P.hv * dt), Math.cos(P.th + P.hv * dt)) : clamp(P.th + P.hv * dt, -1.3, 1.3);
  const dx = Math.sin(P.th), dz = -Math.cos(P.th), e = .25;
  const slpC = (H(P.x + dx * e, P.z + dz * e) - H(P.x - dx * e, P.z - dz * e)) / (2 * e);
  const slpB = (H(P.x, P.z) - H(P.x - dx * .3, P.z - dz * .3)) / .3;
  const brake = input.brake && !P.butter && !loading;
  P.skid = lerp(P.skid, brake ? 1 : 0, damp(brake ? 6 : 4, dt));
  if (brake && Math.abs(P.hv) > .2) P.skidSide = Math.sign(P.hv);
  const drag = .0062 * (input.tuck && !P.butter ? .45 : 1);
  let a = -G * 1.15 * slpC / Math.sqrt(1 + slpC * slpC) - drag * P.s * P.s - .09 - (R.snowK || 0) - Math.abs(P.edge) * .35 * Math.min(1, P.s / 15) - P.skid * 6;
  P.mogY = 0; P.mogC = 0;
  if (R.big) { // ungroomed snow holds you back, more so when it's deep
    const off = 1 - groomedAt(P.x, P.z);
    if (off > 0) a -= off * ((R.snowing || R.powder ? .75 : .4) * Math.min(1, P.s / 6) + .0016 * P.s * P.s);
    const mg = pisteAt(P.x, P.z, 1);
    if (mg > .02) { // moguls: slower, and the legs work: compressed over each crest, extended through the troughs
      const mh = mg * mogulH(P.x, P.z);
      P.mogY = mh; P.mogC = mh * 1.6;
      a -= mg * (.6 + .006 * P.s * P.s);
      P.shake = Math.max(P.shake, mg * Math.min(1, P.s / 12) * .04);
    }
  }
  if (input.tuck && P.s < 5) a += 4;
  if (P.butter) a -= 1.2;
  if (P.finished) a -= 4.5;
  P.s = clamp(P.s + a * dt, 0, 28);
  // body leans into the turn by the real centripetal angle
  P.lean = lerp(P.lean, clamp(Math.atan2(P.s * P.hv, G), -.95, .95), damp(10, dt));
  if (loading) P.charge = Math.min(1, P.charge + dt * 2.2);
  P.crouch = lerp(P.crouch, clamp((loading ? .95 : input.tuck ? .6 : brake ? .45 : .12 + Math.abs(P.lean) * .35) + P.mogC, 0, 1), damp(12, dt));
  P.pitch = lerp(P.pitch, Math.atan(slpC), damp(14, dt));
  const vyT = P.s * slpC, ay = (vyT - P.vyPrev) / dt; P.vyPrev = vyT;
  if (ay > 4) P.sqv += Math.min(ay, 80) * dt * .06; // transitions load the legs
  const nx = P.x + dx * P.s * dt, nz = P.z + dz * P.s * dt;
  const hN = H(nx, nz), yBall = P.y + vyT * dt - .5 * G * dt * dt;
  P.x = nx; P.z = nz;
  if (R.big) { keepInBounds(); hitBuildings(); hitBarriers(); }
  else if (Math.abs(P.x) > W / 2 + 18) P.x = Math.sign(P.x) * (W / 2 + 18);
  if (released && !P.finished) {
    takeoff(Math.max(P.s * slpB, 0) + POP_V + POP_CHARGE_V * P.charge, Math.max(P.y, hN)); P.air.popped = true; Sfx.pop(P.charge); return;
  }
  if (hN < yBall - 1e-5) { takeoff(P.s * slpB - G * dt, yBall); return; }
  P.y = hN;
}
function finishButter() {
  const b = P.butter; P.butter = null;
  const n = Math.round(b.yaw / Math.PI), err = Math.abs(b.yaw - n * Math.PI);
  if (Math.abs(n) % 2 === 1) P.sw = !P.sw;
  const end = b.press === 'nose' ? 'Nose' : 'Tail';
  if (err > .75) { P.s *= .7; showTrick('Washed out', 'Square it up before you let go', 'sketchy'); return; }
  if (n !== 0) { const deg = Math.abs(n) * 180; scoreTrick({ name: `${end} Butter ${deg}`, pts: 150 + deg * 1.2, counts: true, cats: ['butter'], info: { butter: deg } }, err < .4 ? 'clean' : 'sketchy'); }
  else if (b.t > .6) scoreTrick({ name: `${end} Press`, pts: 80 + b.t * 60, counts: false }, 'clean');
}
function planSettle() {
  const wm = P.w.length(); if (wm < .01) return null;
  // walk forward along the current rotation and stop at the first landable angle ahead (a local
  // minimum of the landing error), so a fresh spin is carried round instead of stopping where it began
  const axis = P.w.clone().divideScalar(wm), step = Math.PI / 90, err = [];
  for (let k = 0; k <= 181; k++) { _q.setFromAxisAngle(axis, k * step).multiply(P.q); const e = landErr(_q); err.push(e.tilt + e.yaw); }
  for (let k = 1; k < 181; k++) if (err[k] <= err[k - 1] && err[k] <= err[k + 1] && err[k] < .5) return { axis, rem: k * step, rem0: k * step, w0: wm };
  return null;
}
function timeToLand() { // seconds until the current arc meets the snow, sampled ahead
  for (let t = .04; t < 4; t += .04) { if (P.y + P.vy * t - .5 * G * t * t <= H(P.x + P.vx * t, P.z + P.vz * t)) return t; }
  return 4;
}
function airStep(dt, released) {
  const a = P.air; a.t += dt;
  let sIn = input.steer, fIn = input.pitch; const rIn = input.roll;
  if (a.hold && !a.popped) {
    if (a.hold[0] && Math.sign(fIn) === a.hold[0]) fIn = 0; else a.hold[0] = 0;
    if (a.hold[1] && Math.sign(sIn) === a.hold[1]) sIn = 0; else a.hold[1] = 0;
  }
  const anyIn = Math.abs(sIn) + Math.abs(fIn) + Math.abs(rIn) > .15;
  let wm = P.w.length();
  if (anyIn) {
    a.settle = null;
    const raw = [fIn * 1.3, sIn, -rIn * 1.3];
    if (a.t < LIP_WINDOW || !a.lip) a.lip = raw.slice();
    else {
      // after the lip, only a direction that wasn't part of the lip input tilts the axis
      for (let k = 0; k < 3; k++) raw[k] = (Math.abs(a.lip[k]) > .1 && Math.sign(a.lip[k]) === Math.sign(raw[k])) || raw[k] === 0 ? a.lip[k] + (Math.abs(a.lip[k]) > .1 ? 0 : raw[k]) : a.lip[k] + raw[k];
    }
    const want = _v3.set(raw[0], raw[1], raw[2]);
    if (want.lengthSq() < 1e-4) want.set(fIn, sIn, -rIn);
    want.normalize();
    const cur = wm > .2 ? _v.copy(P.w).divideScalar(wm) : null;
    let countering = false;
    if (!cur || a.t < LIP_WINDOW) P.w.copy(want).multiplyScalar(Math.max(wm, 1.5));
    else if (want.dot(cur) < -.3) { countering = true; wm = Math.max(0, wm - 22 * dt); P.w.copy(cur).multiplyScalar(wm); }
    else { cur.lerp(want, clamp(1.6 * dt, 0, 1)).normalize(); P.w.copy(cur).multiplyScalar(wm); }
    wm = P.w.length();
    if (!countering && wm > 0) {
      const axis = _v.copy(P.w).divideScalar(wm), maxR = lerp(7.2, 10.5, Math.abs(axis.y));
      P.w.copy(axis).multiplyScalar(Math.min(maxR, wm + 24 * dt));
    }
  } else {
    // hands off the movement keys: the rider rights themself so they always touch down on their feet.
    // A spin or flip in progress is carried round to the next landable angle if it can finish before the
    // snow; otherwise it eases out and they roll smoothly upright the short way
    const left = Math.max(.1, timeToLand() - .12);
    if (!a.settle) a.settle = (wm > .35 && planSettle()) || { nearest: true };
    const s = a.settle;
    if (!s.nearest && s.rem > 0) {
      const need = s.rem / left;
      if (need > 11) s.nearest = true; // can't make it round in time
      else {
        const d = s.w0 * s.w0 / (2 * Math.max(s.rem0, .05));
        const sp = Math.max(Math.min(s.w0, Math.sqrt(2 * d * s.rem) + .9), need * 1.05);
        P.w.copy(s.axis).multiplyScalar(sp); s.rem -= sp * dt;
        if (s.rem <= 0) P.w.set(0, 0, 0);
      }
    }
    if (s.nearest || s.rem <= 0) {
      P.w.multiplyScalar(1 - clamp(5 * dt, 0, 1));
      const tgt = nearestLandable(P.q, _q2), ang = P.q.angleTo(tgt);
      // the closer to upright, the gentler the correction, so it eases in rather than snapping
      if (ang > .002) P.q.rotateTowards(tgt, Math.min(ang, Math.max(2.4, 1.7 * ang / left) * dt));
    }
  }
  wm = P.w.length();
  if (wm > 1e-4) { _q.setFromAxisAngle(_v.copy(P.w).divideScalar(wm), wm * dt); P.q.premultiply(_q).normalize(); }
  a.yaw += P.w.y * dt; a.rot += wm * dt;
  const upY = _v.set(0, 1, 0).applyQuaternion(P.q).y;
  a.maxTilt = Math.max(a.maxTilt, Math.acos(clamp(upY, -1, 1)));
  if (!a.inverted && upY < -.15) {
    a.inverted = true; a.inv++;
    const hx = Math.abs(P.w.x), hz = Math.abs(P.w.z);
    a.flips.push({ type: hx >= hz ? (P.w.x > 0 ? 'back' : 'front') : 'side', off: wm > 0 && Math.abs(P.w.y) / wm > .3 });
  } else if (a.inverted && upY > .3) a.inverted = false;
  if (input.grab) { a.grab = a.grab || input.grab; a.grabs.add(input.grab); a.grabT += dt; }
  if (released && a.t < .15 && !a.popped) { P.vy += POP_V; a.popped = true; }
  P.vy -= G * dt;
  const hs = Math.hypot(P.vx, P.vz), f = 1 - .0016 * hs * dt;
  P.vx *= f; P.vz *= f;
  P.x += P.vx * dt; P.y += P.vy * dt; P.z += P.vz * dt;
  if (R.big) { keepInBounds(); hitBuildings(); hitBarriers(); }
  else if (Math.abs(P.x) > W / 2 + 18) { P.x = Math.sign(P.x) * (W / 2 + 18); P.vx = 0; }
  P.pitch = lerp(P.pitch, 0, damp(3, dt));
  // last-moment landing magnet for small misses, only when the rider has let go
  if (!anyIn && P.vy < 0) {
    const hA = H(P.x + P.vx * .12, P.z + P.vz * .12);
    if (P.y - hA < -P.vy * .16) { const tgt = nearestLandable(P.q, _q2); if (P.q.angleTo(tgt) < .6) P.q.rotateTowards(tgt, 3 * dt); }
  }
  if (railCheck()) return;
  const h = H(P.x, P.z);
  if (P.y <= h) land(h);
}
function land(h) {
  if (freeroam && P.air && P.air.t >= 3) unlock('cliff');
  const a = P.air; P.y = h;
  const e = landErr(P.q), hs = Math.hypot(P.vx, P.vz);
  P.th = R.big ? Math.atan2(P.vx, -P.vz) : clamp(Math.atan2(P.vx, -P.vz), -1.25, 1.25); P.hv = 0;
  run.maxAir = Math.max(run.maxAir, a.t);
  let q = 'bail';
  if (e.tilt < .8 && e.yaw < .75) q = (e.tilt < .45 && e.yaw < .42) ? 'clean' : 'sketchy';
  if (q === 'bail') return doBail();
  P.sketchT = q === 'sketchy' ? .55 : 0; // the arms windmill to save it
  P.sw = e.fz < 0;
  P.q.copy(yawQ(P.sw ? Math.PI : 0)); P.w.set(0, 0, 0);
  P.s = hs * (q === 'clean' ? .98 : .85);
  if (pipes.length) { const pp = pipeAt(P.x, P.z); if (pp) pipeEnter(pp.k, pp.l, P.vx, P.vy, P.vz); }
  P.state = 'ground'; P.air = null; P.vyPrev = 0;
  const impact = clamp(-P.vy / 12, 0, 1);
  const n = 18 + Math.floor(impact * 40);
  for (let i = 0; i < n; i++) { const ang = Math.random() * TAU, sp = 2 + Math.random() * 4 * (.5 + impact); emit(P.x, P.y, P.z, Math.cos(ang) * sp + P.vx * .25, 1 + Math.random() * 2.5 * (.5 + impact), Math.sin(ang) * sp + P.vz * .25, 1, .6, .35 + impact * .3); }
  Sfx.land(impact, q === 'clean');
  P.shake = Math.max(P.shake, impact * .22); P.sqv += 1.5 + impact * 5;
  if (a.t > .8 || a.grab || a.rot > 1.2) scoreTrick(airTrick(a), q);
}
function doBail() {
  P.state = 'bail'; P.bailT = BAIL_T; P.air = null; P.rail = null; P.butter = null; P.bounce = 0; P.bounceV = Math.min(5, 1.5 + Math.abs(P.vy) * .35);
  P.s = Math.min(Math.hypot(P.vx, P.vz) || P.s, 11);
  // tumble mostly head over heels in the direction of travel, with some twist
  P.w.set(5 + Math.random() * 5, (Math.random() - .5) * 6, (Math.random() - .5) * 6);
  run.bails++; P.shake = .5; profBail(); // profile hook
  emit(P.x, P.y, P.z, 0, 3, -P.s * .4, 50, 5, .5);
  Sfx.bail();
  trails.cut();
  const lost = run.combo.pts;
  run.combo = { pts: 0, mult: 0, timer: 0, list: [] };
  showTrick('Bail!', lost > 0 ? `Combo lost · −${fmt(lost)}` : 'Shake it off', 'bad');
}
// a fall in three beats: tumble and bounce, slide to a stop on your back, then get up
const BAIL_T = 2.4;
function bailStep(dt) {
  P.bailT -= dt;
  const t = BAIL_T - P.bailT;
  P.s = Math.max(0, P.s - (t < .6 ? 5 : 9) * dt);
  const dx = Math.sin(P.th), dz = -Math.cos(P.th);
  P.x += dx * P.s * dt; P.z += dz * P.s * dt;
  if (R.big) { const ox = P.x, oz = P.z; hitBuildings(); hitBarriers(); if (ox !== P.x || oz !== P.z) P.s *= .3; }
  P.y = H(P.x, P.z);
  // bounces: the body is thrown up off the snow and lands again, a little lower each time
  P.bounceV -= G * dt; P.bounce += P.bounceV * dt;
  if (P.bounce <= 0) {
    P.bounce = 0;
    if (P.bounceV < -1.5 && t < 1.1) {
      P.bounceV = -P.bounceV * .42; P.w.multiplyScalar(.7);
      emit(P.x, P.y, P.z, dx * P.s * .3, 2.2, dz * P.s * .3, 22, 3.5, .5); Sfx.thud(.6); P.shake = Math.max(P.shake, .25);
    } else P.bounceV = 0;
  }
  P.w.multiplyScalar(1 - (t < .7 ? 1.2 : 4) * dt);
  const wm = P.w.length();
  if (wm > 1e-3) { _q.setFromAxisAngle(_v.copy(P.w).divideScalar(wm), wm * dt); P.q.premultiply(_q).normalize(); }
  if (t > .7 && t < 1.7) P.q.rotateTowards(_q2.setFromAxisAngle(XA, 1.45), 3.5 * dt); // settle flat on your back
  if (t >= 1.7) P.q.rotateTowards(yawQ(0, _q2), 3.2 * dt); // push back up onto your feet
  if (P.s > 2 && Math.random() < .7) emit(P.x, P.y, P.z, 0, 1.2, 0, 3, 2.5, .45);
  if (P.bailT <= 0) { P.state = 'ground'; P.q.identity(); P.w.set(0, 0, 0); P.sw = false; P.s = Math.max(P.s, 4); if (!R.big) P.th *= .3; P.hv = 0; }
}
function railCheck() {
  const a = P.air;
  for (const r of rails) {
    if (P.railCool === r && P.railCoolT > 0) continue;
    const ox = P.x - r.sx, oz = P.z - r.sz, s = ox * r.fx + oz * r.fz;
    if (s < -.4 || s > r.len - .8) continue;
    const latS = ox * r.rx + oz * r.rz, lat = Math.abs(latS); if (lat > (r.box ? .85 : .72)) continue;
    const ry = railAt(r, Math.max(0, s)).y, dy = P.y - ry;
    if (dy < -.5 || dy > .55) continue;
    if (P.vx * r.fx + P.vz * r.fz < 2 || P.vy > 4.5) continue;
    const e = landErr(P.q); if (e.tilt > 1.0) continue;
    // board angle relative to the rail (rails run straight down the hill)
    const psiW = e.psi - Math.atan2(P.vx, -P.vz) + r.a, m4 = ((Math.round(psiW / (Math.PI / 2)) % 4) + 4) % 4;
    const perp = m4 % 2 === 1;
    if (!perp) P.sw = m4 === 2;
    P.q.copy(yawQ(m4 * Math.PI / 2)); P.w.set(0, 0, 0);
    const onDeg = Math.round(Math.abs(a.yaw) / (Math.PI / 2)) * 90;
    P.state = 'rail';
    P.rail = { r, s: Math.max(0, s), sp: Math.max(P.vx * r.fx + P.vz * r.fz, 5), bal: (runRng() - .5) * .2, drift: 0, driftT: 0, t: 0, perp, onDeg, sw: P.sw, lat0: latS, startS: Math.max(0, s) };
    P.th = r.a; P.air = null; P.crouch = .4; P.sqv += 2;
    Sfx.railOn(r.kind);
    return true;
  }
  return false;
}
function railStep(dt, released) {
  const g = P.rail, r = g.r;
  const ra = railAt(r, g.s);
  g.sp += (-G * ra.slope / Math.sqrt(1 + ra.slope * ra.slope) - .9) * dt; g.sp = Math.max(g.sp, 3);
  g.s += g.sp * dt; g.t += dt;
  // balance: the lean slowly grows on its own and a random drift nudges it; steering pushes it back. Boxes are wider and
  // more forgiving than rails, and steering fades in over the first moment so a turn held from the approach can't
  // throw you straight off
  const easy = r.box ? .65 : 1;
  g.driftT -= dt; if (g.driftT <= 0) { g.drift = (runRng() - .5) * (.7 + g.t * .3) * easy; g.driftT = .5 + runRng() * .5; }
  const bIn = clamp(input.steer + input.arrows, -1, 1) * clamp(g.t / .3, 0, 1);
  g.bal += (g.bal * .9 * easy + g.drift) * dt - bIn * 2.2 * dt;
  const lat = lerp(g.lat0, 0, clamp(g.t * 8, 0, 1)) + g.bal * .06;
  P.x = r.sx + r.fx * g.s + r.rx * lat; P.z = r.sz + r.fz * g.s + r.rz * lat; P.y = railAt(r, g.s).y;
  P.pitch = lerp(P.pitch, Math.atan(ra.slope), damp(14, dt));
  P.crouch = lerp(P.crouch, .4, damp(6, dt));
  if (Math.abs(g.bal) > 1.15) return exitRail('fall');
  if (released) return exitRail('pop');
  if (g.s >= r.len) return exitRail('end');
}
function exitRail(how) {
  const g = P.rail, r = g.r, ra = railAt(r, Math.min(g.s, r.len - .01));
  const side = how === 'fall' ? Math.sign(g.bal) : 0;
  P.state = 'air'; P.vx = r.fx * g.sp + r.rx * side * 2.5; P.vz = r.fz * g.sp + r.rz * side * 2.5; P.vy = g.sp * ra.slope + (how === 'pop' ? POP_V + .55 : how === 'fall' ? 0 : .6);
  P.x += r.rx * side * .3; P.z += r.rz * side * .3;
  P.th = r.a; P.w.set(0, 0, 0);
  P.air = newAir({ fromRail: true, popped: true });
  P.railCool = r; P.railCoolT = .5; P.rail = null; Sfx.railOff();
  const dist = Math.max(0, Math.min(g.s, r.len) - g.startS);
  let name = (g.sw ? 'Switch ' : '') + (g.onDeg >= 180 ? g.onDeg + ' On ' : '') + (g.perp ? (gear === 'ski' ? 'Slide' : 'Boardslide') : '50-50');
  let pts = 200 + dist * 55 + (g.onDeg / 90) * 120 + (g.perp ? 150 : 0);
  if (g.sw) pts *= 1.2;
  if (how === 'fall') pts *= .5;
  scoreTrick({ name: name + ' · ' + KIND_NAME[r.kind], pts: Math.round(pts / 10) * 10, counts: how !== 'fall', info: { rail: how !== 'fall' ? r.kind : null, perp: g.perp && how !== 'fall' }, cats: ['rail-' + r.kind, g.perp ? 'slide' : 'fifty', ...(g.sw ? ['switch'] : [])] }, how === 'fall' ? 'sketchy' : 'clean');
}
function airTrick(a) {
  const inv = a.inv, off = a.flips.some(f => f.off), kind = a.flips.length ? a.flips[0].type : null;
  let spinDeg;
  if (!inv) spinDeg = Math.round(Math.abs(a.yaw) / (Math.PI / 2)) * 90;
  else if (off) spinDeg = Math.round(a.rot / Math.PI) * 180;
  else spinDeg = Math.round(Math.abs(a.yaw) / Math.PI) * 180;
  let fs = a.yaw > 0; if (a.sw) fs = !fs;
  const side = gear === 'ski' ? (a.yaw > 0 ? 'Right' : 'Left') : fs ? 'Frontside' : 'Backside';
  const mult = ['', '', 'Double ', 'Triple ', 'Quad ', 'Quint '][Math.min(inv, 5)];
  let name = '';
  if (inv > 0) {
    if (off && spinDeg >= 360) name = `${side} ${mult}${kind === 'back' ? 'Cork' : kind === 'front' ? (gear === 'ski' ? 'Bio' : 'Rodeo') : 'Flatspin'} ${spinDeg}`;
    else name = `${mult}${kind === 'back' ? 'Backflip' : kind === 'front' ? 'Frontflip' : 'Sideflip'}${spinDeg >= 180 ? ' ' + spinDeg : ''}`;
  } else if (spinDeg >= 180) name = `${side} ${spinDeg}${a.fromRail ? ' Out' : ''}`;
  else if (spinDeg === 90 && a.fromRail) name = '90 Out';
  const key = (a.sw ? 'S' : '') + name;
  const gl = [...a.grabs];
  if (gl.length) {
    const tw = a.grabT > .8 ? 'Tweaked ' : '', gn = gl.length > 1 ? `${gl[0]} to ${gl[gl.length - 1]}` : gl[0];
    name = name ? `${name} ${tw}${gn}` : `${tw}${gn} Grab`;
  }
  if (!name) name = a.fromRail ? 'Pop Out' : 'Straight Air';
  if (a.sw && name !== 'Straight Air') name = 'Switch ' + name;
  const n = spinDeg / 180;
  let pts = 120 * n + 80 * n * n + inv * (500 + 300 * inv) + (gl.length ? 150 + Math.min(a.grabT, 2) * 250 + Math.max(...gl.map(g => GRAB_BONUS[g] || 0)) : 0) + a.t * 90;
  if (off && spinDeg >= 360) pts *= 1.25;
  if (gl.length > 1) pts *= 1.15;
  if (a.sw) pts *= 1.2;
  const cats = [];
  if (spinDeg >= 180) cats.push(a.yaw > 0 ? 'spinR' : 'spinL');
  if (inv) cats.push(off ? 'off-' + kind : 'flip-' + kind);
  if (a.sw) cats.push('switch');
  gl.forEach(g => cats.push('grab-' + g));
  return { name, key: key || name, pts: Math.round(pts / 10) * 10, counts: spinDeg >= 180 || inv > 0 || gl.length > 0, cats, info: { spinDeg, inv, off, kind, grabs: gl, sw: a.sw, air: a.t, tweak: a.grabT > .8 } };
}
function scoreTrick(t, q) {
  const key = t.key || t.name, seen = run.seen[key] || 0;
  run.seen[key] = seen + 1;
  const fresh = t.counts ? [1, .8, .6, .45][Math.min(seen, 3)] : 1; // the same trick again pays less
  const pts = Math.round(t.pts * (q === 'sketchy' ? .6 : 1) * fresh / 10) * 10;
  const c = run.combo;
  c.pts += pts; if (t.counts) c.mult += 1; c.timer = COMBO_WINDOW; c.list.push(t.name);
  if (t.counts) { c.kinds = c.kinds || new Set(); (t.cats && t.cats.length ? t.cats : [key]).forEach(k => c.kinds.add(k)); }
  run.tricks.push({ name: t.name, pts, q });
  achTrick(t, q);
  showTrick(t.name, `+${fmt(pts)}${fresh < 1 ? ' · repeat' : ''}`, q);
  if (t.counts && q === 'clean') Sfx.chime(true, run.combo.mult || 0);
}
function bankCombo() {
  const c = run.combo; if (c.pts <= 0) { run.combo = { pts: 0, mult: 0, timer: 0, list: [] }; return; }
  // a line that mixes it up (directions, flips, grabs, rails, switch) pays more
  const kinds = c.kinds ? c.kinds.size : 0, variety = 1 + Math.min(.5, .08 * Math.max(0, kinds - 1));
  const total = Math.round(c.pts * Math.max(1, c.mult) * variety / 10) * 10;
  run.score += total; run.bestCombo = Math.max(run.bestCombo || 0, total); run.bestMult = Math.max(run.bestMult || 0, c.mult);
  if (c.mult > 1) Sfx.bank(c.mult);
  if (c.mult > 1) showTrick(`Combo ×${c.mult}`, `+${fmt(total)} banked${variety > 1.001 ? ` · variety +${Math.round((variety - 1) * 100)}%` : ''}`, 'combo');
  if (typeof onCombo === 'function') onCombo(total, c);
  run.combo = { pts: 0, mult: 0, timer: 0, list: [] };
}
function step(dt) {
  const released = jumpReleased; jumpReleased = false;
  if (P.railCoolT > 0) P.railCoolT -= dt;
  if (!P.finished) run.time += dt;
  const sub = 3, h = dt / sub;
  for (let i = 0; i < sub; i++) {
    const rel = i === 0 && released;
    if (P.state === 'ground') groundStep(h, rel);
    else if (P.state === 'air') airStep(h, rel);
    else if (P.state === 'rail') railStep(h, rel);
    else if (P.state === 'bail') bailStep(h);
  }
  if (P.state !== 'ground') P.charge = input.jump && P.state === 'rail' ? P.charge : 0;
  const c = run.combo;
  if (P.state === 'ground' && (c.pts > 0)) { c.timer -= dt; if (c.timer <= 0) bankCombo(); }
  if (freeroam) {
    let near = null, nd = 1e9;
    for (const lf of bigLifts) { const d = Math.hypot(P.x - lf.mat.x, P.z - lf.mat.z); if (d < nd) { nd = d; near = lf; } }
    P.nearLift = nd < 40 && P.state !== 'air' ? near : null;
    const btn = $('liftBtn'); btn.hidden = !P.nearLift;
    if (P.nearLift && btn.dataset.lift !== P.nearLift.name) { btn.dataset.lift = P.nearLift.name; btn.textContent = 'Load the ' + P.nearLift.name; }
    if (near && nd < 4 && P.state === 'ground') startLift(near);
    return;
  }
  if (P.oob == null && !P.finished && Math.abs(P.x) > W / 2 + 2.5) {
    P.oob = 0; run.combo = { pts: 0, mult: 0, timer: 0, list: [] }; run.outOfBounds = true; hudNote('Out of bounds. This lap won’t be ranked.', 'oob', 0);
    showTrick(R.key === 'coronet' || R.key === 'treble' ? 'Into the trees' : 'Into the tussock', 'Run over', 'bad'); Sfx.oob();
  }
  if (P.oob != null) {
    P.oob += dt; P.s *= 1 - Math.min(1, 3 * dt); P.vx *= 1 - Math.min(1, 3 * dt); P.vz *= 1 - Math.min(1, 3 * dt);
    $('fade').style.opacity = String(Math.min(1, P.oob / .7));
    if (P.oob > .95) endRun();
    return;
  }
  if (!P.finished && P.z < finishZ) { P.finished = true; showTrick('Finish', 'Bank it', 'combo'); }
  if (P.finished) {
    P.finishT += dt;
    if (P.state === 'ground' && c.pts > 0) bankCombo();
    if ((P.state === 'ground' && (P.s < 3 || P.finishT > 4)) || P.finishT > 8 || P.z < -(L + 55)) endRun();
  }
  if (P.z < -(L + 60)) { P.z = -(L + 60); P.s = 0; }
}

