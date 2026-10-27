// Freeroam Cardrona: one mountain, chairlifts.
'use strict';
/* ============================================================
   Freeroam Cardrona: one mountain, chairlifts carry you back up
   ============================================================ */
let lift = null;
const LOAD_TIPS = [
  'Hold A or D while you load a pop to pre-wind a spin.',
  'Spin plus S at the lip throws a cork; spin plus W, a rodeo or bio.',
  'Mix spins, flips, grabs and rails in one combo for up to +50% variety bonus.',
  'Hold a grab longer to tweak it for extra points.',
  'Roll onto any lift\u2019s blue loading mat to ride back up.',
  'R takes you back to the top of the last lift you rode.',
  'T toggles the music, M the sound effects.',
];
let freeMtn = 'cardrona', freeLift = null; // freeLift: the lift whose top you start at, then the last one you rode
async function startFreeroam(mk = freeMtn, liftName = store.get('slpl-lift-' + mk)) {
  if (MOUNTAINS[mk].vip && !vip) { needVip(); return; }
  freeMtn = mk; freeLift = liftName || null; const M = MOUNTAINS[mk];
  Sfx.init(); if (Sfx.ctx && Sfx.ctx.state === 'suspended') Sfx.ctx.resume();
  Music.start();
  challenge = null; freeroam = true; keys.clear(); prevJump = false; jumpReleased = false;
  $('menu').hidden = true; $('results').hidden = true; $('pause').hidden = true; $('frErr').textContent = '';
  setLoadingProgress('Building the mountain', 0); $('loadingName').textContent = M.name; $('loadTip').textContent = 'Tip: ' + LOAD_TIPS[Math.floor(Math.random() * LOAD_TIPS.length)]; $('loading').hidden = false; mode = 'loading';
  try {
    await loadTopo(mk);
    await new Promise(r => setTimeout(r, 30)); // let the loading screen paint before the heavy build
    var rebuilt = R.key !== mk + 'Big' || topoKey !== mk || R.tod !== timeOfDay + weather;
    if (rebuilt) await buildWorldAsync(mk + 'Big', setLoadingProgress);
  } catch (e) {
    $('loading').hidden = true; mode = 'menu'; freeroam = false; $('menu').hidden = false;
    $('frErr').textContent = `Couldn't load the ${M.name} terrain: ${e.message}.`;
    return;
  }
  newRun(); run.laps = 0; careerBegin(); resetPlayer();
  if (rebuilt) { builder.items = []; if (vip) { try { loadBuiltList(store.json('slpl-park-' + mk, [])); } catch (e) {} } }
  builder.open = false; $('buildPanel').hidden = true;
  const startL = bigLifts.find(l => l.name === freeLift) || bigLifts.find(l => !l.surface) || bigLifts[0];
  if (startL) placeAtLiftTop(startL);
  dropGhost(); recStart(); mpJoin(); MP.sendNext = 0;
  cam.pos.set(0, 0, 0); cam.look.set(P.x, P.y, P.z); cam.yaw = P.th;
  mode = 'play';
  $('loading').hidden = true; $('hud').hidden = false; $('touch').hidden = !isTouch; $('minimap').hidden = false;
  $('vsline').hidden = true; $('liftCap').hidden = true; $('prog').parentElement.hidden = true;
  $('restartBtn').textContent = 'Back to top of lift'; $('quitBtn').textContent = 'End session';
  $('trick').innerHTML = ''; hudReset(); hud.areaT = 0;
  buildMinimap();
  showTrick(M.name, startL ? `Top of ${startL.name} · ${fmt(Math.round(P.y))} m` : `${R.summitName} · ${fmt(Math.round(P.y))} m`, 'combo');
  achFreeStart(mk); frGoalsStart(mk);
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  canvas.focus({ preventScroll: true });
}
function respawnTop() {
  if (lift) { worldGroup.remove(lift.chair); lift = null; $('liftCap').hidden = true; $('touch').hidden = !isTouch; }
  pausedFrom = 'play'; if (mode !== 'paused') mode = 'play';
  run.combo = { pts: 0, mult: 0, timer: 0, list: [] };
  resetPlayer();
  const L = bigLifts.find(l => l.name === freeLift); if (L) placeAtLiftTop(L);
  cam.pos.set(0, 0, 0); cam.look.set(P.x, P.y, P.z); cam.yaw = P.th;
  showTrick(L ? L.name : 'Summit', `${fmt(Math.round(P.y))} m`, 'combo');
}
let _chairParts = null;
function chairParts() { // the player's chair is built from one shared set of parts, so riding lifts never allocates GPU resources
  if (_chairParts) return _chairParts;
  const m = keepRes(new THREE.MeshStandardMaterial({ color: 0x30353f, roughness: .6 })), sm = keepRes(new THREE.MeshStandardMaterial({ color: 0x2f7fd6, roughness: .7 }));
  m.color.convertSRGBToLinear(); sm.color.convertSRGBToLinear(); // colours are authored sRGB
  const bx = (a, b, c) => keepRes(new THREE.BoxGeometry(a, b, c));
  return _chairParts = { m, sm, rod: bx(.04, 4.6, .04), bar: bx(1, .06, .06), hang: bx(.06, 2.2, .06), seat: bx(2.2, .14, .6), back: bx(2.2, .7, .1) };
}
function startLift(L) {
  if (mode !== 'play' || !freeroam || !L) return;
  bankCombo();
  mode = 'lift'; $('liftBtn').hidden = true; $('air').hidden = true; $('balance').hidden = true; $('touch').hidden = true;
  $('liftCap').hidden = false; $('liftName').textContent = L.name; $('trick').innerHTML = ''; hud.trickT = 0;
  lift = { L, ti: 1, u: 0, pos: polyAt(L.up, 0, new THREE.Vector3()), ahead: new THREE.Vector3(), dur: L.surface ? clamp(L.up.total / 45, 6, 14) : clamp(L.up.total / 80, 8, 16), skip: false };
  const ch = new THREE.Group(), cp = chairParts(), m = cp.m, sm = cp.sm;
  if (L.surface) {
    const rod = new THREE.Mesh(cp.rod, m); rod.position.y = -2.3; ch.add(rod);
    const bar = new THREE.Mesh(cp.bar, sm); bar.position.y = -4.6; ch.add(bar);
  } else {
    const hang = new THREE.Mesh(cp.hang, m); hang.position.y = -1.1; ch.add(hang);
    const seat = new THREE.Mesh(cp.seat, sm); seat.position.y = -2.2; ch.add(seat);
    const back = new THREE.Mesh(cp.back, m); back.position.set(0, -1.9, .3); ch.add(back);
  }
  ch.rotation.y = -L.heading;
  worldGroup.add(ch); lift.chair = ch;
  P.state = 'ground'; P.air = null; P.rail = null; P.butter = null; P.q.identity(); P.w.set(0, 0, 0); P.sw = false; trails.cut();
  rider.trick.quaternion.identity(); rider.lean.rotation.z = 0;
  Sfx.liftLoad();
}
function liftStep(dt) {
  const L0 = lift.L.up.total;
  lift.u += (lift.skip ? L0 * .9 : L0 / lift.dur) * dt;
  { const sg = lift.L.up.seg; let acc = 0; for (let i = 0; i < lift.ti && i < sg.length; i++) acc += sg[i]; // towers sit at the line's points
    if (lift.ti < sg.length && lift.u >= acc) { lift.ti++; if (!lift.skip && !lift.L.surface) Sfx.liftClack(); } }
  // look around from the chair with A/D or the arrows
  const look = clamp(input.steer + input.arrows, -1, 1);
  lift.look = clamp((lift.look || 0) + look * 1.6 * dt, -2.4, 2.4);
  if (!look) lift.look *= 1 - Math.min(1, .8 * dt);
  $('liftProg').style.width = clamp(lift.u / L0, 0, 1) * 100 + '%';
  polyAt(lift.L.up, lift.u, lift.pos); polyAt(lift.L.up, Math.min(L0, lift.u + 2), lift.ahead);
  const hd = Math.atan2(lift.ahead.x - lift.pos.x, -(lift.ahead.z - lift.pos.z)) || lift.L.heading;
  lift.chair.position.copy(lift.pos); lift.chair.rotation.y = -hd;
  if (lift.L.surface) { // towed up the snow on a T-bar or platter
    rider.root.position.set(lift.pos.x, baseH(lift.pos.x, lift.pos.z), lift.pos.z);
    rider.root.rotation.set(Math.atan((lift.ahead.y - lift.pos.y) / 2), -hd, 0);
    rider.pose(.25, null, dt, {});
  } else {
    rider.root.position.set(lift.pos.x, lift.pos.y - 2.85, lift.pos.z);
    rider.root.rotation.set(0, -hd, 0);
    rider.pose(.6, null, dt, { lift: true, look: lift.look });
  }
  if (lift.u >= L0) unloadLift();
}
function placeAtLiftTop(L) {
  // step off near the top station, facing down the fall line. Of 32 spots around it, take one inside the ski area
  // whose camera view and first 30 m of riding are clear of lift huts and buildings, heading down the lift's own terrain
  const obst = [];
  for (const l of bigLifts) { const o = l.surface ? 3 : 5, r = l.surface ? 3.5 : 6; obst.push([l.t.x + l.topDir.x * o, l.t.z + l.topDir.z * o, r], [l.b.x - l.dir.x * o, l.b.z - l.dir.z * o, r]); }
  const blocked = (x, z) => obst.some(([ox, oz, r]) => Math.hypot(x - ox, z - oz) < r + 2.5) || bigBuildings.some(b => x > b.x0 - 4 && x < b.x1 + 4 && z > b.z0 - 4 && z < b.z1 + 4);
  let best = null;
  for (const r of L.surface ? [10, 16] : [17, 26]) for (let k = 0; k < 16; k++) {
    const a = k / 16 * Math.PI * 2, x = L.t.x + Math.cos(a) * r, z = L.t.z + Math.sin(a) * r, th = fallHeading(x, z, 20);
    const dx = Math.sin(th), dz = -Math.cos(th);
    let pen = 0; for (const d of [-9, -5, 0, 5, 10, 15, 20, 25, 30]) if (blocked(x + dx * d, z + dz * d)) pen += d < 0 ? 14 : 8;
    const sc = 6 * -(dx * L.dir.x + dz * L.dir.z) - pen - (R.boundary && !inPoly(x, z, R.boundary) ? 60 : 0) - r * .05;
    if (!best || sc > best.sc) best = { sc, x, z, th };
  }
  P.x = best.x; P.z = best.z; P.y = H(best.x, best.z); P.th = best.th; P.hv = 0; P.s = 3; P.state = 'ground'; P.vyPrev = 0;
  freeLift = L.name;
}
function unloadLift() {
  const L = lift.L;
  worldGroup.remove(lift.chair); lift = null;
  placeAtLiftTop(L);
  run.laps++;
  achLift(freeMtn, L.name);
  mode = 'play'; $('liftCap').hidden = true; $('touch').hidden = !isTouch;
  cam.pos.set(0, 0, 0); cam.yaw = P.th; hud.areaT = 0;
  showTrick(L.name, `Lap ${run.laps} done · drop in`, 'combo');
}

function renderPicker() {
  document.querySelectorAll('[data-gear]').forEach(b => b.setAttribute('aria-pressed', b.dataset.gear === gear ? 'true' : 'false'));
  document.querySelectorAll('[data-tod]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tod === timeOfDay ? 'true' : 'false'));
  document.querySelectorAll('[data-wx]').forEach(b => b.setAttribute('aria-pressed', b.dataset.wx === weather ? 'true' : 'false'));
  document.querySelectorAll('[data-ghost]').forEach(b => b.setAttribute('aria-pressed', (b.dataset.ghost === '1') === ghostOn ? 'true' : 'false'));
  const el = $('kits'); el.innerHTML = '';
  for (const k in KITS) {
    const kit = KITS[k], b = document.createElement('button'); b.type = 'button'; b.className = 'kit'; b.setAttribute('aria-pressed', k === kitKey ? 'true' : 'false');
    const sw = document.createElement('i'); const hx = c => '#' + c.toString(16).padStart(6, '0');
    sw.style.background = `linear-gradient(135deg, ${hx(kit.hoodie)} 0 50%, ${hx(kit.pants)} 50% 75%, ${hx(kit.hat)} 75%)`;
    const locked = kit.unlock && !achDone[kit.unlock], vipLocked = kit.vip && !vip;
    if (kit.vip) b.classList.add('vip-kit'); if (vipLocked) { b.classList.add('vip-locked'); b.title = 'VIP kit'; }
    b.append(sw, document.createTextNode(kit.name + (locked ? ' · locked' : '')));
    if (locked) { b.disabled = true; b.title = 'Unlock: ' + (ACH_LIST.find(a => a[0] === kit.unlock) || [, , careerKitHint(kit.unlock)])[2]; b.classList.add('locked'); }
    b.addEventListener('click', () => { if (locked) return; if (vipLocked) { needVip(); return; } kitKey = k; store.set('slpl-kit', k); rebuildRider(); renderPicker(); });
    el.append(b);
  }
  const rs = $('rstyles'); rs.innerHTML = '';
  for (const k in RIDER_STYLES) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'kit'; b.style.paddingLeft = '10px'; b.setAttribute('aria-pressed', k === riderStyle ? 'true' : 'false'); b.textContent = RIDER_STYLES[k].name;
    b.addEventListener('click', () => { riderStyle = k; store.set('slpl-rstyle', k); rebuildRider(); renderPicker(); });
    rs.append(b);
  }
  document.querySelectorAll('[data-mstyle]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mstyle === Music.style ? 'true' : 'false'));
  const hx6 = c => '#' + c.toString(16).padStart(6, '0');
  document.querySelectorAll('#customCols [data-col]').forEach(inp => { inp.value = hx6(KITS.custom[inp.dataset.col]); });
  document.querySelectorAll('[data-vip]').forEach(b => b.classList.toggle('vip-locked', !vip));
  renderLegends(); syncSettingsUI();
  $('frontLegend').textContent = gear === 'ski' ? 'bio' : 'rodeo';
  const tg = document.querySelector('#touch [data-k="grab"]'); if (tg) tg.textContent = GRABS[gear][0];
}
document.querySelectorAll('[data-ghost]').forEach(b => b.addEventListener('click', () => { ghostOn = b.dataset.ghost === '1'; store.set('slpl-ghost', ghostOn ? '1' : '0'); renderPicker(); }));
document.querySelectorAll('[data-wx]').forEach(b => b.addEventListener('click', () => {
  if (b.hasAttribute('data-vip') && !needVip()) return;
  if (weather === b.dataset.wx) return;
  weather = b.dataset.wx; store.set('slpl-weather', weather);
  if (!R.big) { buildWorld(R.key); resetPlayer(); updateRiderVisual(1); }
  renderPicker();
}));
$('replayBtn').addEventListener('click', () => startReplay()); // replay.js loads later
$('mpBtn').addEventListener('click', () => { if (mpOpen() || MP.want) { mpDisconnect(); mpStatus('Offline'); } else mpConnect($('mpUrl').value); });
$('mpUrl').addEventListener('keydown', e => { if (e.key === 'Enter') mpConnect($('mpUrl').value); });
$('achBtn').addEventListener('click', () => { renderAchievements(); $('menu').hidden = true; $('achList').hidden = false; $('achClose').focus(); });
$('achClose').addEventListener('click', () => { $('achList').hidden = true; $('menu').hidden = false; $('achBtn').focus(); });
$('rpExit').addEventListener('click', () => endReplay());
$('rpPlay').addEventListener('click', () => { if (!replay) return; if (replay.t >= replay.end) replay.t = 0; replay.playing = !replay.playing; $('rpPlay').textContent = replay.playing ? 'Pause' : 'Play'; });
$('rpCam').addEventListener('click', () => { if (!replay) return; replay.cam = (replay.cam + 1) % RP_CAMS.length; replay.snap = true; replay.fixed = null; $('rpCam').textContent = 'Camera: ' + RP_CAMS[replay.cam]; });
$('rpSeek').addEventListener('input', e => { seekReplay(+e.target.value); });
function setQuality(q) {
  qualityKey = q; store.set('slpl-quality', qualityKey);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, Q().ratio)); resize();
  if (FX()) loadPostLib();
  setupPost();
  R.tod = null; // forces the next world build at the new detail level
}
function chooseQuality(q) { // from Settings; mid-run (paused) the terrain detail waits for the next course load
  if (!QUALITY[q] || qualityKey === q) return;
  setQuality(q);
  if (mode === 'menu' && !R.big) { buildWorld(R.key); resetPlayer(); updateRiderVisual(1); }
  renderPicker();
}
document.querySelectorAll('[data-tod]').forEach(b => b.addEventListener('click', () => {
  if (b.hasAttribute('data-vip') && !needVip()) return;
  if (timeOfDay === b.dataset.tod) return;
  timeOfDay = b.dataset.tod; store.set('slpl-tod', timeOfDay);
  if (!R.big) { buildWorld(R.key); resetPlayer(); updateRiderVisual(1); }
  renderPicker();
}));
document.querySelectorAll('[data-gear]').forEach(b => b.addEventListener('click', () => { gear = b.dataset.gear; store.set('slpl-gear', gear); rebuildRider(); renderPicker(); }));
document.querySelectorAll('[data-mstyle]').forEach(b => b.addEventListener('click', () => { if (b.hasAttribute('data-vip') && !needVip()) return; Music.setStyle(b.dataset.mstyle); renderPicker(); }));
// custom kit colours (VIP): pick a colour and the rider updates as you drag
let customT = 0;
document.querySelectorAll('#customCols [data-col]').forEach(inp => {
  inp.addEventListener('click', e => { if (!vip) { e.preventDefault(); needVip(); } });
  inp.addEventListener('input', () => {
    if (!vip) return;
    KITS.custom[inp.dataset.col] = parseInt(inp.value.slice(1), 16);
    const c = {}; for (const k of ['hoodie', 'pants', 'hat', 'gear', 'mitt']) c[k] = KITS.custom[k];
    store.set('slpl-custom-kit', JSON.stringify(c)); kitKey = 'custom'; store.set('slpl-kit', 'custom');
    clearTimeout(customT); customT = setTimeout(() => { rebuildRider(); renderPicker(); }, 60);
  });
});
// VIP unlock
function renderVip() {
  $('vipState').textContent = vip ? 'Unlocked · thank you for supporting the game' : 'Locked';
  $('vipLede').textContent = vip ? 'Everything below is switched on. Look for the gold stars in the Rider tab, the Coronet Peak card in Freeroam, C and Z while riding, and F in freeroam.' : "Support the game and unlock the extras below. Get a VIP code from the game's itch.io page, then enter it here.";
  $('vipForm').hidden = vip; $('vipCard').classList.toggle('on', vip);
  document.querySelectorAll('[data-vip]').forEach(b => b.classList.toggle('vip-locked', !vip));
}
function needVip(inGame) {
  if (vip) return true;
  if (inGame) { showTrick('VIP feature', 'Unlock it in the VIP tab on the menu', 'combo'); return false; }
  showTab('vip'); setTimeout(() => $('vipCode').focus(), 60); return false;
}
$('vipBtn').addEventListener('click', () => {
  const c = vipCheck($('vipCode').value);
  if (!c) { $('vipErr').textContent = "That code doesn't look right. Check it against the one from itch.io."; return; }
  store.set('slpl-vip', c); vip = true; $('vipErr').textContent = ''; $('vipCode').value = '';
  renderVip(); renderPicker(); Sfx.init(); Sfx.chime(true);
});
$('vipCode').addEventListener('keydown', e => { if (e.key === 'Enter') $('vipBtn').click(); });

$('dropIn').addEventListener('click', () => { challenge = null; startRun(); });
$('acceptBtn').addEventListener('click', () => acceptChallenge($('codeInput').value));
$('codeInput').addEventListener('keydown', e => { if (e.key === 'Enter') acceptChallenge($('codeInput').value); });
$('tagInput').addEventListener('change', () => { $('tagInput').value = cleanTag($('tagInput').value) === 'RIDER' && !$('tagInput').value ? '' : cleanTag($('tagInput').value); store.set('slpl-tag', $('tagInput').value); });
$('againBtn').addEventListener('click', () => freeroam ? startFreeroam(freeMtn) : startRun());
$('menuBtn').addEventListener('click', goMenu);
$('resumeBtn').addEventListener('click', togglePause);
$('restartBtn').addEventListener('click', () => { if (freeroam) { togglePause(); respawnTop(); } else startRun(); });
$('quitBtn').addEventListener('click', e => armed(e.currentTarget, freeroam ? 'End the session? Press again' : 'Leave this lap? Press again', () => freeroam ? endRun() : goMenu()));
function showTab(t) {
  if (!document.querySelector(`[data-pane="${t}"]`)) t = 'park';
  document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === t ? 'true' : 'false'));
  document.querySelectorAll('[data-pane]').forEach(p => { p.hidden = p.dataset.pane !== t; });
  store.set('slpl-tab', t);
}
document.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
showTab(store.get('slpl-tab') || 'park');
const LIFT_TYPE = { chair_lift: 'Chairlift', gondola: 'Gondola', mixed_lift: 'Chondola', 't-bar': 'T-bar', platter: 'Platter', drag_lift: 'Drag lift', rope_tow: 'Rope tow' };
const LIFT_ICON = { // small line icons: a chair on a cable, or a T-bar on a cable
  chair: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 5l20-3"/><path d="M12 3.5v8"/><path d="M6 11.5h12v4H6z"/><path d="M6 15.5v4M18 15.5v4"/></svg>',
  tow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 5l20-3"/><path d="M12 3.5v13"/><path d="M7 16.5h10"/><path d="M7 16.5v3M17 16.5v3"/></svg>' };
let pickMtn = null;
async function showLiftPicker(mk) {
  if (MOUNTAINS[mk].vip && !needVip()) return;
  pickMtn = mk; $('frErr').textContent = '';
  document.querySelectorAll('[data-free]').forEach(b => b.setAttribute('aria-pressed', b.dataset.free === mk ? 'true' : 'false'));
  const box = $('liftPick'), list = $('liftList'); box.hidden = false; $('lpMtn').textContent = MOUNTAINS[mk].name;
  list.innerHTML = '<div class="empty">Loading lifts…</div>';
  let lay;
  try { lay = JSON.parse(await readData('layout-' + mk, `data/${mk}_layout.json`)); }
  catch (e) { list.innerHTML = ''; $('frErr').textContent = `Couldn't load the ${MOUNTAINS[mk].name} lifts: ${e.message}.`; return; }
  if (pickMtn !== mk) return; // another mountain was picked while this one loaded
  const len = pts => pts.slice(1).reduce((s, b, i) => { const a = pts[i]; return s + Math.hypot((b[1] - a[1]) * 111320 * Math.cos(a[0] * Math.PI / 180), (b[0] - a[0]) * 110540); }, 0);
  const last = store.get('slpl-lift-' + mk);
  const lifts = lay.lifts.map(l => ({ name: l.name, type: l.type, len: len(l.pts) })).sort((a, b) => ((a.type === 'chair_lift' ? 0 : 1) - (b.type === 'chair_lift' ? 0 : 1)) || b.len - a.len);
  list.innerHTML = '';
  for (const l of lifts) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'lift'; b.setAttribute('aria-pressed', l.name === last ? 'true' : 'false');
    const ic = document.createElement('i'); ic.setAttribute('aria-hidden', 'true'); ic.innerHTML = /t-bar|platter|drag|rope/.test(l.type) ? LIFT_ICON.tow : LIFT_ICON.chair;
    const n = document.createElement('b'); n.textContent = l.name;
    const sub = document.createElement('span'); sub.textContent = `${LIFT_TYPE[l.type] || 'Lift'} · ${(l.len / 1000).toFixed(1)} km`;
    b.append(ic, n, sub);
    if (l.name === last) { const t = document.createElement('em'); t.textContent = 'Last time'; b.append(t); }
    b.addEventListener('click', () => { store.set('slpl-lift-' + mk, l.name); startFreeroam(mk, l.name); });
    list.append(b);
  }
  box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
document.querySelectorAll('[data-free]').forEach(b => b.addEventListener('click', () => showLiftPicker(b.dataset.free)));
canvas.addEventListener('pointerdown', () => { if (mode === 'lift' && lift) lift.skip = true; });
$('liftBtn').addEventListener('click', e => { e.currentTarget.blur(); if (P.nearLift) startLift(P.nearLift); });
$('pauseBtn').addEventListener('click', togglePause);
$('liftSkip').addEventListener('click', e => { e.currentTarget.blur(); if (lift) lift.skip = true; });
$('muteBtn').addEventListener('click', e => { toggleMute(); e.currentTarget.blur(); });
$('musicBtn').addEventListener('click', e => { setMusic(!Music.on); e.currentTarget.blur(); });
document.querySelectorAll('[data-music]').forEach(b => b.addEventListener('click', () => setMusic(b.dataset.music === '1')));
$('copyBtn').addEventListener('click', () => {
  const code = $('chCode').textContent;
  const fallback = () => { const r = document.createRange(); r.selectNodeContents($('chCode')); const s = getSelection(); s.removeAllRanges(); s.addRange(r); $('chStatus').textContent = 'Selected. Press Ctrl/Cmd+C to copy.'; };
  try { navigator.clipboard.writeText(code).then(() => { $('chStatus').textContent = 'Copied.'; }, fallback); } catch (e) { fallback(); }
});
document.addEventListener('visibilitychange', () => { if (document.hidden) autoPause('The window was hidden.'); });
window.addEventListener('gamepaddisconnected', () => autoPause('A controller was disconnected.'));



