// Replays and ghosts.
'use strict';
/* ============================================================
   Replays and ghosts: the rider's pose is sampled 30 times a second, so a run
   can be watched back from any camera, and your best lap rides alongside you.
   ============================================================ */
const REC_HZ = 30, REC_MAX = REC_HZ * 240;
let rec = null, lastReplay = null, ghost = null, replay = null;
let ghostOn = store.get('slpl-ghost') !== '0';
const _rctx = {}, _ra = new THREE.Quaternion(), _rb = new THREE.Quaternion();
function recStart() { rec = { frames: [], next: 0, resort: R.key, gear, kit: kitKey, style: riderStyle }; }
// the frame's flag word also carries the newer pose cues (rail, sketchy landing, slide, tuck, idle, pipe, press, switch) and two 4-bit values; old replays simply lack the high bits
function packFlags(c) {
  return (c.air ? 1 : 0) | (c.tuck ? 2 : 0) | (c.open ? 4 : 0) | (c.bail ? 8 : 0) | (c.rail ? 16 : 0) | (c.sketch > 0 ? 32 : 0) | (c.perp ? 64 : 0) | (c.gtuck ? 128 : 0) | (c.idle ? 256 : 0) | (c.pipe ? 512 : 0)
    | (c.press === 'nose' ? 1024 : 0) | (c.press === 'tail' ? 2048 : 0) | (c.sw ? 4096 : 0) | (Math.round(clamp(c.rail ? c.bal : c.pw || 0, -1, 1) * 7) + 7) * 8192 | Math.round(clamp((c.flip || 0) * 2, 0, 15)) * 131072;
}
function recCapture(c, grab, ctx) {
  if (!rec || mode !== 'play') return;
  const t = run.time; if (t < rec.next) return; rec.next = t + 1 / REC_HZ;
  const r = rider.root, q = rider.trick.quaternion, f = v => Math.round(v * 1000) / 1000;
  const frame = [f(t), f(r.position.x), f(r.position.y), f(r.position.z), f(r.rotation.x), f(r.rotation.y), f(rider.lean.rotation.z), f(q.x), f(q.y), f(q.z), f(q.w), f(c), grab ? GRABS[gear].indexOf(grab) : -1, packFlags(ctx), f(ctx.carve || 0), f(ctx.spin || 0)];
  rec.frames.push(frame); mpSendFrame(frame);
  if (rec.frames.length > REC_MAX) rec.frames.splice(0, rec.frames.length - REC_MAX); // freeroam keeps the last four minutes
}
function frameAt(frames, t) {
  let lo = 0, hi = frames.length - 1;
  if (t <= frames[0][0]) return [frames[0], frames[0], 0, 0];
  if (t >= frames[hi][0]) return [frames[hi], frames[hi], 0, hi];
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (frames[m][0] <= t) lo = m; else hi = m; }
  const a = frames[lo], b = frames[hi]; return [a, b, (t - a[0]) / Math.max(1e-6, b[0] - a[0]), lo];
}
function applyFrame(rd, frames, t, dt, gearType) {
  const [a, b, u, ix] = frameAt(frames, t), L = i => a[i] + (b[i] - a[i]) * u, fl = a[13], RC = _rctx;
  let dy = b[5] - a[5]; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  rd.root.position.set(L(1), L(2), L(3)); rd.root.rotation.set(L(4), a[5] + dy * u, 0);
  rd.lean.rotation.z = L(6);
  _ra.set(a[7], a[8], a[9], a[10]); _rb.set(b[7], b[8], b[9], b[10]); rd.trick.quaternion.copy(_ra).slerp(_rb, u);
  // the pose layer gets the same cues the live game gives it; speed, vertical speed and time to touchdown come from the frames themselves
  const fdt = b[0] - a[0], air = !!(fl & 1), v7 = (fl >> 13) & 15, nb = (fl >> 17) & 15;
  RC.air = air; RC.tuck = !!(fl & 2); RC.open = !!(fl & 4); RC.bail = !!(fl & 8); RC.carve = L(14); RC.spin = L(15);
  RC.rail = !!(fl & 16); RC.sketch = fl & 32 ? .3 : 0; RC.perp = !!(fl & 64); RC.gtuck = !!(fl & 128); RC.idle = !!(fl & 256); RC.pipe = !!(fl & 512); RC.sw = !!(fl & 4096);
  RC.press = fl & 1024 ? 'nose' : fl & 2048 ? 'tail' : null; RC.bal = RC.rail ? (v7 - 7) / 7 : 0; RC.pw = RC.pipe && !RC.rail ? (v7 - 7) / 7 : 0; RC.flip = nb * .5;
  RC.speed = fdt > 1e-4 ? Math.hypot(b[1] - a[1], b[3] - a[3]) / fdt : 0; RC.vy = air && fdt > 1e-4 ? (b[2] - a[2]) / fdt : 0;
  RC.ttl = 9; if (air) for (let k = ix; k < frames.length && k < ix + 24; k++) if (!(frames[k][13] & 1)) { RC.ttl = Math.max(0, frames[k][0] - t); break; }
  rd.pose(L(11), a[12] >= 0 ? GRABS[gearType][a[12]] : null, dt, RC);
}
function ghostKey(k) { return 'slpl-ghostrun-' + k; }
function loadGhost() {
  dropGhost();
  if (!ghostOn || freeroam) return;
  const g = store.json(ghostKey(R.key), null);
  if (!g || !Array.isArray(g.frames) || g.frames.length < 10) return;
  const rd = makeRider(g.gear === 'ski' ? 'ski' : 'board', (typeof g.kit === 'string' && Object.hasOwn(KITS, g.kit) && KITS[g.kit]) || KITS.tussock, g.style);
  rd.root.traverse(o => { if (o.material) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = .38; o.material.depthWrite = false; o.castShadow = false; } });
  linearize(rd.root); scene.add(rd.root);
  ghost = { rd, frames: g.frames, gear: g.gear === 'ski' ? 'ski' : 'board', score: g.score };
  run.ghostScore = g.score;
}
function dropGhost() {
  if (!ghost) return;
  scene.remove(ghost.rd.root); disposeObject(ghost.rd.root);
  ghost = null;
}
function updateGhost(dt) {
  if (!ghost || mode !== 'play') return;
  const end = ghost.frames[ghost.frames.length - 1][0];
  ghost.rd.root.visible = run.time <= end + .5;
  if (ghost.rd.root.visible) applyFrame(ghost.rd, ghost.frames, run.time, dt, ghost.gear);
}
function saveRun(score, isBest) {
  if (!rec || rec.frames.length < 10) return;
  lastReplay = { frames: rec.frames, gear: rec.gear, kit: rec.kit, style: rec.style, resort: rec.resort, score };
  if (isBest && !freeroam && !run.outOfBounds) { try { store.set(ghostKey(R.key), JSON.stringify(lastReplay)); } catch (e) {} }
  rec = null;
}
const RP_CAMS = ['Chase', 'Side', 'Drone', 'Trackside'];
function startReplay() {
  if (!lastReplay) return;
  unlock('replay');
  dropGhost();
  if (lastReplay.gear !== gear || lastReplay.kit !== kitKey || (lastReplay.style || 'park') !== riderStyle) { const g0 = gear, k0 = kitKey, s0 = riderStyle; gear = lastReplay.gear; kitKey = lastReplay.kit; riderStyle = riderStyleKey(lastReplay.style); rebuildRider(); gear = g0; kitKey = k0; riderStyle = s0; replay = { restore: true }; } else replay = {};
  Object.assign(replay, { t: 0, playing: true, cam: 0, fixed: null, end: lastReplay.frames[lastReplay.frames.length - 1][0] });
  mode = 'replay'; trails.reset();
  $('results').hidden = true; $('hud').hidden = true; $('replayBar').hidden = false;
  $('rpSeek').max = replay.end.toFixed(2); $('rpCam').textContent = 'Camera: ' + RP_CAMS[0];
  $('rpPlay').focus();
}
function endReplay() {
  if (!replay || contest.on) return; // a contest's replays end on its own buttons
  const restore = replay.restore; replay = null;
  if (restore) rebuildRider();
  $('replayBar').hidden = true; $('results').hidden = false; mode = 'results'; $('replayBtn').focus();
}
function replayStep(dt) {
  const r = replay;
  if (r.playing) { r.t += dt; if (r.t >= r.end) { r.t = r.end; r.playing = false; $('rpPlay').textContent = 'Play'; } }
  applyFrame(rider, lastReplay.frames, r.t, dt, lastReplay.gear);
  $('rpSeek').value = r.t.toFixed(2); $('rpTime').textContent = `${fmtTime(r.t)} / ${fmtTime(r.end)}`;
  const p = rider.root.position, hd = -rider.root.rotation.y, fx = Math.sin(hd), fz = -Math.cos(hd);
  let want, look = new THREE.Vector3(p.x, p.y + .9, p.z);
  if (r.cam === 0) want = new THREE.Vector3(p.x - fx * 7, p.y + 2.8, p.z - fz * 7);
  else if (r.cam === 1) want = new THREE.Vector3(p.x + fz * 9, p.y + 1.6, p.z - fx * 9);
  else if (r.cam === 2) want = new THREE.Vector3(p.x - fx * 18, p.y + 16, p.z - fz * 18);
  else {
    if (!r.fixed || r.fixed.distanceTo(p) > 55) { r.fixed = new THREE.Vector3(p.x + fx * 35 + fz * 12, 0, p.z + fz * 35 - fx * 12); r.fixed.y = H(r.fixed.x, r.fixed.z) + 2.5; }
    want = r.fixed;
  }
  const gh = H(want.x, want.z) + 1; if (want.y < gh) want.y = gh;
  if (r.cam === 3 || cam.pos.lengthSq() === 0 || r.snap) { cam.pos.copy(want); r.snap = false; } else cam.pos.lerp(want, damp(5, dt));
  camera.position.copy(cam.pos); camera.lookAt(look);
}
function seekReplay(t) { if (!replay) return; replay.t = clamp(t, 0, replay.end); replay.snap = true; }

