// VIP slow-mo, photo mode and park builder.
'use strict';
/* ----- VIP slow-mo: the world runs at about a third of normal speed; laps ridden with it aren't ranked ----- */
let slowmo = false;
function setSlowmo(on) { slowmo = on; $('slowPill').hidden = !on; if (on && run) run.slowmo = true; }

/* ----- VIP photo mode: time stops, the camera floats free around the rider, and you can save the shot ----- */
const PH_FILTERS = { none: '', warm: 'sepia(.22) saturate(1.18) contrast(1.04)', cool: 'hue-rotate(-10deg) saturate(.9) brightness(1.04)', mono: 'grayscale(1) contrast(1.18)', film: 'contrast(1.1) saturate(.82) sepia(.16) brightness(1.02)' };
const photo = { prev: 'play', yaw: 0, pitch: .25, dist: 6, target: new THREE.Vector3(), filter: 'none', baseFov: 62, drag: null };
function enterPhoto() {
  photo.prev = mode; mode = 'photo'; keys.clear();
  const rp = rider.root.position; photo.target.set(rp.x, rp.y + 1, rp.z);
  const d = camera.position.clone().sub(photo.target); photo.dist = clamp(d.length(), 2, 40);
  photo.yaw = Math.atan2(d.x, d.z); photo.pitch = Math.asin(clamp(d.y / (d.length() || 1), -.2, 1.4));
  photo.baseFov = camera.fov; $('phFov').value = String(Math.round(camera.fov));
  $('hud').hidden = true; $('touch').hidden = true; $('photoBar').hidden = false;
  setPhotoFilter(photo.filter);
}
function exitPhoto() {
  mode = photo.prev === 'photo' ? 'play' : photo.prev; keys.clear();
  camera.fov = photo.baseFov; camera.updateProjectionMatrix(); canvas.style.filter = '';
  $('photoBar').hidden = true; $('hud').hidden = false; $('touch').hidden = !isTouch;
  cam.pos.copy(camera.position); cam.vel.set(0, 0, 0); // the chase camera eases back from wherever the shot was
  canvas.focus({ preventScroll: true });
}
function photoStep(dt) {
  const k = c => keys.has(c), sp = 8 * dt * (photo.dist / 6 + .5);
  const fx = -Math.sin(photo.yaw), fz = -Math.cos(photo.yaw), rx = Math.cos(photo.yaw), rz = -Math.sin(photo.yaw);
  const mv = (a, b) => { photo.target.x += a * sp; photo.target.z += b * sp; };
  if (k('KeyW')) mv(fx, fz); if (k('KeyS')) mv(-fx, -fz); if (k('KeyD')) mv(rx, rz); if (k('KeyA')) mv(-rx, -rz);
  if (k('KeyE')) photo.target.y += sp; if (k('KeyQ')) photo.target.y -= sp;
  const cp = Math.cos(photo.pitch);
  camera.position.set(photo.target.x + Math.sin(photo.yaw) * cp * photo.dist, photo.target.y + Math.sin(photo.pitch) * photo.dist, photo.target.z + Math.cos(photo.yaw) * cp * photo.dist);
  const gy = H(camera.position.x, camera.position.z) + .4; if (camera.position.y < gy) camera.position.y = gy;
  camera.lookAt(photo.target);
}
canvas.addEventListener('pointerdown', e => { if (mode !== 'photo') return; photo.drag = { x: e.clientX, y: e.clientY }; try { canvas.setPointerCapture(e.pointerId); } catch (_) {} });
canvas.addEventListener('pointermove', e => {
  if (mode !== 'photo' || !photo.drag) return;
  photo.yaw -= (e.clientX - photo.drag.x) * .006; photo.pitch = clamp(photo.pitch + (e.clientY - photo.drag.y) * .005, -.2, 1.45);
  photo.drag = { x: e.clientX, y: e.clientY };
});
const endPhotoDrag = () => { photo.drag = null; };
canvas.addEventListener('pointerup', endPhotoDrag); canvas.addEventListener('pointercancel', endPhotoDrag);
canvas.addEventListener('wheel', e => { if (mode !== 'photo') return; e.preventDefault(); photo.dist = clamp(photo.dist * (e.deltaY > 0 ? 1.1 : 1 / 1.1), 1.2, 60); }, { passive: false });
function setPhotoFilter(f) {
  photo.filter = f; canvas.style.filter = PH_FILTERS[f] || '';
  document.querySelectorAll('[data-ph]').forEach(b => b.setAttribute('aria-pressed', b.dataset.ph === f ? 'true' : 'false'));
}
document.querySelectorAll('[data-ph]').forEach(b => b.addEventListener('click', () => setPhotoFilter(b.dataset.ph)));
$('phFov').addEventListener('input', e => { camera.fov = +e.target.value; camera.updateProjectionMatrix(); });
$('phExit').addEventListener('click', exitPhoto);
$('phSave').addEventListener('click', () => {
  renderScene(performance.now(), 0); // draw a fresh frame so the canvas holds it, then bake the filter into the PNG
  const src = renderer.domElement, out = document.createElement('canvas'); out.width = src.width; out.height = src.height;
  const g = out.getContext('2d'); g.filter = PH_FILTERS[photo.filter] || 'none'; g.drawImage(src, 0, 0);
  out.toBlob(b => {
    if (!b) return;
    const a = document.createElement('a'), d = new Date(), pad = n => String(n).padStart(2, '0');
    a.href = URL.createObjectURL(b); a.download = `park-laps-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.png`;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }, 'image/png');
});

/* ----- VIP park builder (freeroam): drop kickers, rails and pipes ahead of you, down the fall line.
   Your park is saved per mountain and can be shared as a PB1- code. ----- */
const BUILD_ITEMS = [
  { id: 'kS', name: 'Kicker S' }, { id: 'kM', name: 'Kicker M' }, { id: 'kL', name: 'Kicker L' }, { id: 'kXL', name: 'Kicker XL' },
  { id: 'box', name: 'Box' }, { id: 'rail', name: 'Rail' }, { id: 'down', name: 'Down rail' }, { id: 'pipe', name: 'Halfpipe' },
];
const BUILD_MAX = 60, builder = { open: false, items: [] }; // items: { t, x, z, a, objs, kicks, rails }
function toggleBuilder() {
  builder.open = !builder.open; $('buildPanel').hidden = !builder.open;
  if (builder.open && !$('buildItems').childElementCount) BUILD_ITEMS.forEach((it, i) => {
    const b = document.createElement('button'); b.type = 'button'; const kb = document.createElement('kbd'); kb.textContent = i + 1;
    b.append(kb, document.createTextNode(it.name)); b.addEventListener('click', () => { placeBuilt(i); canvas.focus({ preventScroll: true }); }); $('buildItems').append(b);
  });
  $('bMsg').textContent = builder.open ? 'Press 1–8 to place · Backspace to undo · F to close' : '';
  canvas.focus({ preventScroll: true });
}
function buildFeature(t, x, z, a) { // adds the piece's features to the world's lists; a rail also gets its on-ramp
  if (t[0] === 'k') { const f = { ...Kk(0, 0, t.slice(1)), sx: x, sz: z, a }; f.len = f.Lr + f.T + f.Ll; prepFeature(f); kicks.push(f); return { kicks: [f], rails: [] }; }
  if (t === 'pipe') {
    const r = 4.2, fw = 14, f = prepFeature({ t: 'kick', style: 'pipe', name: 'Your Halfpipe', sx: x, sz: z, a, flatW: fw, r, w: fw + 2 * r, taper: 1.2, H: r, len: 110, lat: 0 });
    f.fall = (baseH(f.sx, f.sz) - baseH(f.sx + f.fx * f.len, f.sz + f.fz * f.len)) / f.len; kicks.push(f); pipes.push(f);
    return { kicks: [f], rails: [] };
  }
  const nk = kicks.length; makeRailData({ t: 'rail', sx: x, sz: z, a, kind: t, len: t === 'box' ? 10 : t === 'rail' ? 12 : 11 });
  return { kicks: kicks.slice(nk), rails: [rails[rails.length - 1]] };
}
function addBuilt(t, x, z, a) {
  const n0 = worldGroup.children.length, f = buildFeature(t, x, z, a);
  for (const k of f.kicks) addKickerMesh(k);
  for (const r of f.rails) addRailMesh(r);
  const objs = worldGroup.children.slice(n0); for (const o of objs) linearize(o, true); // only the new pieces; the rest of the world is already converted
  if (FX()) for (const o of objs) applyEnv(o, false);
  builder.items.push({ t, x, z, a, objs, ...f });
}
function removeBuiltItem(it) {
  const shared = new Set(Object.values(railKit || {})); // the rail kit's materials and geometries serve every rail in the world
  for (const o of it.objs) { worldGroup.remove(o); disposeObject(o, shared); }
  kicks = kicks.filter(k => !it.kicks.includes(k)); pipes = pipes.filter(k => !it.kicks.includes(k)); rails = rails.filter(r => !it.rails.includes(r));
}
function placeBuilt(i) {
  const it = BUILD_ITEMS[i]; if (!it || !freeroam) return;
  if (builder.items.length >= BUILD_MAX) { $('bMsg').textContent = `That's the limit of ${BUILD_MAX} pieces. Undo or clear some first.`; return; }
  const spot = freeSpot(it.id);
  if (!spot) { $('bMsg').textContent = 'No clear spot ahead. Turn, move or undo a piece.'; return; }
  addBuilt(it.id, spot.x, spot.z, spot.a); saveBuilt(); $('bMsg').textContent = `Placed: ${it.name}`;
}
function freeSpot(t) { // the first spot from 22 m ahead whose footprint doesn't overlap a piece you've already built
  const ks = KS[t.slice(1)], len = t[0] === 'k' ? ks.Lr + ks.T + ks.Ll : t === 'pipe' ? 110 : 20, w = t[0] === 'k' ? ks.w + 3 : t === 'pipe' ? 24 : 4;
  for (let d = 22; d < 260; d += 8) {
    const x = P.x + Math.sin(P.th) * d, z = P.z - Math.cos(P.th) * d, a = fallHeading(x, z, 10);
    if (!inBig(x, z, 60)) return null;
    const back = t[0] === 'k' || t === 'pipe' ? 0 : 8, box = prepFeature({ sx: x - Math.sin(a) * back, sz: z + Math.cos(a) * back, a, w, len: len + back });
    const hit = builder.items.some(it => [...it.kicks, ...it.rails].some(f => box.bx0 < f.bx1 + 3 && box.bx1 > f.bx0 - 3 && box.bz0 < f.bz1 + 3 && box.bz1 > f.bz0 - 3));
    if (!hit) return { x, z, a };
  }
  return null;
}
function undoBuilt() { const it = builder.items.pop(); if (!it) return; removeBuiltItem(it); saveBuilt(); $('bMsg').textContent = 'Removed the last piece.'; }
function clearBuilt(quiet) { while (builder.items.length) removeBuiltItem(builder.items.pop()); if (!quiet) { saveBuilt(); $('bMsg').textContent = 'Cleared your park.'; } }
function saveBuilt() { store.set('slpl-park-' + freeMtn, JSON.stringify(builder.items.map(it => [it.t, +it.x.toFixed(1), +it.z.toFixed(1), +it.a.toFixed(3)]))); }
const validBuildRow = r => Array.isArray(r) && r.length === 4 && typeof r[0] === 'string' && BUILD_ITEMS.some(b => b.id === r[0]) && r.slice(1).every(v => typeof v === 'number' && isFinite(v));
function loadBuiltList(list) { // stored saves and imported codes are untrusted: skip anything malformed
  clearBuilt(true); if (!Array.isArray(list)) return;
  for (const r of list.slice(0, BUILD_MAX)) if (validBuildRow(r) && inBig(r[1], r[2], 40)) addBuilt(r[0], r[1], r[2], r[3]);
}
function parkCode() {
  const json = JSON.stringify({ m: freeMtn, i: builder.items.map(it => [it.t, +it.x.toFixed(1), +it.z.toFixed(1), +it.a.toFixed(3)]) });
  return 'PB1-' + btoa(json).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function readParkCode(code) {
  const c = String(code || '').trim(); if (!c.startsWith('PB1-')) return null;
  try {
    let b = c.slice(4).replace(/-/g, '+').replace(/_/g, '/'); while (b.length % 4) b += '=';
    const d = JSON.parse(atob(b));
    if (!isObj(d) || typeof d.m !== 'string' || !Object.prototype.hasOwnProperty.call(MOUNTAINS, d.m) || !Array.isArray(d.i) || d.i.length > BUILD_MAX) return null;
    const ok = d.i.every(validBuildRow);
    return ok ? d : null;
  } catch (e) { return null; }
}
$('bUndo').addEventListener('click', () => { undoBuilt(); canvas.focus({ preventScroll: true }); });
$('bClear').addEventListener('click', () => { clearBuilt(); canvas.focus({ preventScroll: true }); });
$('bCopy').addEventListener('click', async () => {
  const c = parkCode();
  try { await navigator.clipboard.writeText(c); $('bMsg').textContent = 'Park code copied. Send it to a mate.'; }
  catch (e) { $('bCode').value = c; $('bCode').select(); $('bMsg').textContent = 'Copy the code from the box.'; }
});
$('bLoad').addEventListener('click', () => {
  const d = readParkCode($('bCode').value);
  if (!d) { $('bMsg').textContent = "That isn't a park code."; return; }
  if (d.m !== freeMtn) { $('bMsg').textContent = `That park is for ${MOUNTAINS[d.m].name}. Load it there.`; return; }
  loadBuiltList(d.i); saveBuilt(); $('bCode').value = ''; $('bMsg').textContent = `Loaded ${builder.items.length} pieces.`; canvas.focus({ preventScroll: true });
});
$('bCode').addEventListener('keydown', e => { if (e.key === 'Enter') $('bLoad').click(); });

