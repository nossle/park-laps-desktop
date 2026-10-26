// Freeroam goals: kea feathers, session stats, lifetime totals and the daily challenge.
'use strict';
/* ============================================================
   Freeroam goals. Loads after achievements.js; the earlier files reach it only through the fr* hooks
   (frGoalsStart, frTick, frTrick, frEnd, frPauseRender, frCards, frAreaTag), all called at run time.
   Storage (every key goes through `store`):
     slpl-feathers-v1  { v: 1, m: { <mountain>: [feather ids] } }
     slpl-fr-v1        { v: 1, m: { <mountain>: { lifetime totals, daily: { day, type, tgt, prog, seen, done } } } }
   ============================================================ */
const FEATHERS_PER = 15, FEATHER_KEY = 'slpl-feathers-v1', FR_KEY = 'slpl-fr-v1', FEATHER_R = 2.5, DAILY_XP = 150;
const FEATHER_ACH = { cardrona: 'feathers_cardrona', treble: 'feathers_treble', remarks: 'feathers_remarks', coronet: 'feathers_coronet' };
const frNum = (v, d = 0) => Number.isFinite(v) && v >= 0 ? v : d;

/* ----- persistence ----- */
function frFeatherLoad() {
  const d = store.json(FEATHER_KEY, {}), m = {};
  for (const mk of ORDER) { const a = isObj(d.m) ? d.m[mk] : null; m[mk] = Array.isArray(a) ? [...new Set(a.filter(n => Number.isInteger(n) && n >= 0 && n < FEATHERS_PER))] : []; }
  return { v: 1, m };
}
let frFeathers = frFeatherLoad();
const frFeatherCount = mk => (frFeathers.m[mk] || []).length;
const frFeatherSave = () => store.set(FEATHER_KEY, JSON.stringify(frFeathers));
const FR_LIFE0 = { sessions: 0, vert: 0, dist: 0, top: 0, air: 0, combo: 0, lifts: 0, time: 0, dailies: 0 };
function frDataLoad() {
  const d = store.json(FR_KEY, {}), m = {};
  for (const mk of ORDER) {
    const r = isObj(d.m) && isObj(d.m[mk]) ? d.m[mk] : {}, o = {};
    for (const k in FR_LIFE0) o[k] = frNum(r[k]);
    const y = r.daily;
    o.daily = isObj(y) && typeof y.day === 'string' && /^\d{4}-\d\d-\d\d$/.test(y.day) && FR_DAILY.some(t => t.id === y.type)
      ? { day: y.day, type: y.type, tgt: frNum(y.tgt, 1) || 1, prog: frNum(y.prog), seen: Array.isArray(y.seen) ? y.seen.filter(s => typeof s === 'string').slice(0, 40) : [], done: !!y.done } : null;
    m[mk] = o;
  }
  return { v: 1, m };
}
let frData = null; // loaded below, once FR_DAILY exists (frDataLoad validates saved dailies against it)
const frDataSave = () => store.set(FR_KEY, JSON.stringify(frData));
let frSaveT = 0;
const frSaveSoon = () => { clearTimeout(frSaveT); frSaveT = setTimeout(frDataSave, 1200); };
window.addEventListener('pagehide', () => { clearTimeout(frSaveT); frDataSave(); });

/* ----- daily challenge: seeded by the local date, one per mountain ----- */
const FR_DAILY = [
  { id: 'runs', tgts: [3, 4], text: t => `Ride ${t} named runs` },
  { id: 'speed', tgts: [80, 90, 100], text: t => `Hit ${speedOut(t / 3.6)} ${S.units === 'mph' ? 'mph' : 'km/h'}` },
  { id: 'feathers', tgts: [2, 3], text: t => `Find ${t} kea feather${t > 1 ? 's' : ''}` },
  { id: 'spin', tgts: [540, 720], text: t => `Land a ${t}` },
  { id: 'vert', tgts: [600, 900], text: t => `Ride ${fmt(t)} m of vertical` },
];
frData = frDataLoad();
function frToday() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
const frHash = s => vipHash('slpl-fr' + s) % 4294967296;
function frDailyFor(mk) { // today's challenge for a mountain; the first look of the day picks and stores it
  const rec = frData.m[mk], day = frToday();
  if (rec.daily && rec.daily.day === day) return rec.daily;
  const r = rng(frHash(mk + day)), left = FEATHERS_PER - frFeatherCount(mk);
  let i = Math.floor(r() * FR_DAILY.length); const pick = r();
  if (FR_DAILY[i].id === 'feathers' && left < FR_DAILY[i].tgts[0]) i = (i + 1) % FR_DAILY.length; // not enough left to find
  const t = FR_DAILY[i], opts = t.id === 'feathers' ? t.tgts.filter(n => n <= left) : t.tgts;
  rec.daily = { day, type: t.id, tgt: opts[Math.floor(pick * opts.length)], prog: 0, seen: [], done: false }; frSaveSoon();
  return rec.daily;
}
const frDailyText = d => FR_DAILY.find(t => t.id === d.type).text(d.tgt);
const frDailyProg = d => d.done ? 'done' : d.type === 'speed' ? `best ${speedOut(d.prog / 3.6)}` : d.type === 'spin' ? (d.prog ? `best ${d.prog}` : 'not yet') : `${fmt(Math.min(d.prog, d.tgt))}/${fmt(d.tgt)}`;
function frAwardXp(n) { // career has no add-XP call, so go through its save data directly
  try { if (!career.data) return false; career.data.xp += n; careerSyncRewards(); careerSave(); renderCareer(); return true; } catch (e) { return false; }
}
function frDaily(kind, val) { // progress for today's challenge on the current mountain; kind is the challenge type it counts toward
  const ss = frS; if (!ss) return;
  const d = frData.m[ss.mk].daily; if (!d || d.done || d.type !== kind || d.day !== frToday()) return;
  const before = d.prog;
  if (kind === 'speed' || kind === 'spin') d.prog = Math.max(d.prog, Math.floor(val)); else if (kind === 'runs') d.prog = d.seen.length; else d.prog += val;
  if (d.prog === before) return;
  frSaveSoon();
  if (d.prog >= d.tgt) {
    d.done = true; d.prog = Math.max(d.prog, d.tgt); frData.m[ss.mk].dailies++; frDataSave();
    const paid = frAwardXp(DAILY_XP);
    showTrick('Daily challenge done', `${frDailyText(d)}${paid ? ` · +${DAILY_XP} career XP` : ''}`, 'combo'); Sfx.chime(true, 6);
    ss.dailyDone = true;
  }
}

/* ----- the feather plan: deterministic from the terrain and layout ----- */
function frEdgeDist(x, z, poly) {
  let d = 1e9;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[j], [bx, bz] = poly[i], vx = bx - ax, vz = bz - az, t = clamp(((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1), 0, 1);
    d = Math.min(d, Math.hypot(x - ax - vx * t, z - az - vz * t));
  }
  return d;
}
const frSlope = (x, z, e = 3) => Math.hypot(baseH(x + e, z) - baseH(x - e, z), baseH(x, z + e) - baseH(x, z - e)) / (2 * e);
function frPlan(mk) {
  const rr = rng(frHash('plan' + mk)), B = R.boundary, out = [];
  const bbox = B ? B.reduce((b, p) => [Math.min(b[0], p[0]), Math.max(b[1], p[0]), Math.min(b[2], p[1]), Math.max(b[3], p[1])], [1e9, -1e9, 1e9, -1e9]) : [TOPO.xMin + 200, TOPO.xMax - 200, TOPO.zMin + 200, TOPO.zMax - 200];
  const near = (x, z, r) => out.some(f => Math.hypot(f.x - x, f.z - z) < r);
  const ok = (x, z, sep = 40) => inBig(x, z, 60) && (!B || (inPoly(x, z, B) && frEdgeDist(x, z, B) > 14)) && !near(x, z, sep)
    && !bigBuildings.some(b => x > b.x0 - 10 && x < b.x1 + 10 && z > b.z0 - 10 && z < b.z1 + 10)
    && !bigLifts.some(l => Math.hypot(x - l.t.x, z - l.t.z) < 22 || Math.hypot(x - l.b.x, z - l.b.z) < 22) && Number.isFinite(baseH(x, z));
  const add = (x, z, dy, kind, label) => { out.push({ id: out.length, x, z, dy, kind, label }); };
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rr() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const seen = new Set(), runs = shuffle(R.runs.filter(r => r.name && r.w.length > 1 && !seen.has(r.name) && seen.add(r.name)));
  // beside named runs
  let n = 0;
  for (const r of runs) {
    if (n >= 4) break; const pl = polyLine(r.w);
    for (let k = 0; k < 8; k++) {
      const p = alongLine(pl, pl.total * (.2 + rr() * .65)), side = rr() < .5 ? -1 : 1, off = side * (7 + rr() * 5), x = p.x + Math.cos(p.a) * off, z = p.z + Math.sin(p.a) * off;
      if (frSlope(x, z) < .6 && ok(x, z)) { add(x, z, 1.3, 'run', 'Beside ' + r.name); n++; break; }
    }
  }
  // in the air over the steeper pitches of runs: needs a pop or a lip
  n = 0;
  for (const r of runs.slice().reverse()) {
    if (n >= 4) break; const pl = polyLine(r.w), c = [];
    for (let s = 20; s < pl.total - 20; s += 18) { const p = alongLine(pl, s), sl = frSlope(p.x, p.z); if (sl > .28 && sl < .95 && ok(p.x, p.z, 55)) c.push(p); }
    if (c.length) { const p = c[Math.floor(rr() * c.length)]; add(p.x, p.z, 4.6, 'air', 'Over ' + r.name); n++; }
  }
  // above park features
  n = 0;
  for (const f of shuffle((R.features || []).filter(f => f.style !== 'pipe' && f.t !== 'rail'))) {
    if (n >= 2) break; const l = featureLen(f) * .5, x = f.sx + Math.sin(f.a) * l, z = f.sz - Math.cos(f.a) * l;
    if (ok(x, z, 50)) { add(x, z, 4.4, 'air', 'Above a park feature'); n++; }
  }
  // near the real backcountry gates, on the ski-area side
  n = 0;
  for (const g of ((LAYOUT.features || {}).gates || [])) {
    if (n >= 2) break; const gw = ll2w(g.pt[0], g.pt[1]); let best = null;
    for (const d of [14, 20, 28]) for (let k = 0; k < 16; k++) { const a = k / 16 * TAU, x = gw[0] + Math.cos(a) * d, z = gw[1] + Math.sin(a) * d; if (!best && ok(x, z, 50) && frSlope(x, z) < .7) best = [x, z]; }
    if (best) { add(best[0], best[1], 1.3, 'gate', g.name ? 'By ' + g.name : 'By a backcountry gate'); n++; }
  }
  // off-piste ledges: a flat spot with steeper ground all round it
  const cand = [];
  for (let k = 0; k < 900 && cand.length < 160; k++) {
    const x = bbox[0] + rr() * (bbox[1] - bbox[0]), z = bbox[2] + rr() * (bbox[3] - bbox[2]);
    if (groomedAt(x, z) > .5 || !ok(x, z, 0)) continue;
    const here = frSlope(x, z, 3), ring = (frSlope(x + 14, z, 6) + frSlope(x - 14, z, 6) + frSlope(x, z + 14, 6) + frSlope(x, z - 14, 6)) / 4;
    if (here < .3) cand.push({ x, z, sc: ring - here });
  }
  cand.sort((a, b) => b.sc - a.sc);
  for (const sep of [60, 40, 25, 10, 0]) {
    for (const c of cand) { if (out.length >= FEATHERS_PER) break; if (!near(c.x, c.z, sep) && ok(c.x, c.z, sep)) add(c.x, c.z, 1.3, 'ledge', 'On a ledge'); }
    if (out.length >= FEATHERS_PER) break;
  }
  for (let k = 0; out.length < FEATHERS_PER && k < 4000; k++) { // last resort: any clear spot inside the boundary
    const x = bbox[0] + rr() * (bbox[1] - bbox[0]), z = bbox[2] + rr() * (bbox[3] - bbox[2]);
    if (ok(x, z, k < 2000 ? 25 : 0)) add(x, z, 1.3, 'ledge', 'Off the beaten track');
  }
  return out;
}

/* ----- the feather model: a glowing olive-green kea feather with an orange quill and a soft halo ----- */
let _featherParts = null;
function featherParts() {
  if (_featherParts) return _featherParts;
  const mk = (c, extra) => { const m = keepRes(new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide, fog: true, ...extra })); m.color.convertSRGBToLinear(); return m; };
  const sh = new THREE.Shape(); sh.moveTo(0, -.55); sh.bezierCurveTo(.3, -.3, .32, .3, 0, .62); sh.bezierCurveTo(-.32, .3, -.3, -.3, 0, -.55);
  const halo = keepRes(new THREE.SpriteMaterial({ map: keepRes(canvasTex(64, 64, (g, w) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(190,255,120,.85)'); gr.addColorStop(.35, 'rgba(160,240,90,.3)'); gr.addColorStop(1, 'rgba(160,240,90,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, w); })), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
  return _featherParts = { vane: keepRes(new THREE.ShapeGeometry(sh)), quill: keepRes(new THREE.CylinderGeometry(.014, .022, 1.35, 5)), vm: mk(0x8fe04a), qm: mk(0xff8a2a), halo };
}
function makeFeather() {
  const p = featherParts(), g = new THREE.Group(), body = new THREE.Group();
  body.add(new THREE.Mesh(p.vane, p.vm), new THREE.Mesh(p.quill, p.qm)); body.rotation.z = .55; body.scale.setScalar(1.15);
  const h = new THREE.Sprite(p.halo); h.scale.set(3.4, 3.4, 1);
  g.add(body, h); g.userData.body = body; return g;
}

/* ----- a freeroam session ----- */
let frS = null, frGroup = null, frList = [], frClock = 0;
function frGoalsStart(mk) {
  frS = { mk, vert: 0, dist: 0, top: 0, runs: new Set(), feathers: 0, px: null, pz: null, py: null, dailyDone: false, dayAtStart: frToday() };
  frData.m[mk].sessions++; frDailyFor(mk); frClock = 0;
  if (frGroup) { worldGroup.remove(frGroup); frGroup = null; }
  frList = frPlan(mk);
  frGroup = new THREE.Group(); const got = frFeathers.m[mk];
  for (const f of frList) {
    f.y = H(f.x, f.z) + f.dy; f.got = got.includes(f.id);
    if (f.got) continue;
    f.mesh = makeFeather(); f.mesh.position.set(f.x, f.y, f.z); f.mesh.rotation.y = f.id * 1.7; frGroup.add(f.mesh);
  }
  worldGroup.add(frGroup);
  frSyncAch(mk);
}
function frSyncAch(mk) {
  if (frFeatherCount(mk) >= FEATHERS_PER) unlock(FEATHER_ACH[mk]);
  if (ORDER.every(k => frFeatherCount(k) >= FEATHERS_PER)) unlock('feathers_all');
}
function frCollect(f) {
  f.got = true; if (f.mesh) { frGroup.remove(f.mesh); f.mesh = null; }
  const mk = frS.mk, a = frFeathers.m[mk]; if (!a.includes(f.id)) a.push(f.id);
  frFeatherSave(); frS.feathers++;
  Sfx.chime(true, Math.min(6, a.length % 7)); showTrick('Kea feather', `${a.length} of ${FEATHERS_PER} · ${MOUNTAINS[mk].name}`, 'combo');
  emit(f.x, f.y, f.z, 0, 2, 0, 14, 2.5, .25);
  frDaily('feathers', 1); frSyncAch(mk);
}
function frTick(dt) { // every frame while riding in freeroam
  const ss = frS; if (!ss || !freeroam) return;
  frClock += dt;
  if (ss.px != null) {
    const dx = P.x - ss.px, dz = P.z - ss.pz, dy = P.y - ss.py, d = Math.hypot(dx, dz);
    if (d < 20 && Math.abs(dy) < 15) { ss.dist += d; if (P.state === 'ground' && dy < 0) { ss.vert -= dy; frDaily('vert', -dy); } } // teleports (respawn, lifts) don't count
  }
  ss.px = P.x; ss.pz = P.z; ss.py = P.y;
  const ms = P.state === 'air' ? Math.hypot(P.vx, P.vz) : P.state === 'rail' ? P.rail.sp : P.s, kmh = ms * 3.6;
  if (kmh > ss.top) { ss.top = kmh; frDaily('speed', kmh); }
  if (P.state === 'ground') {
    const r = runAt(P.x, P.z);
    if (r && r.name) {
      ss.runs.add(r.name);
      const d = frData.m[ss.mk].daily; if (d && d.type === 'runs' && !d.done && d.day === frToday() && !d.seen.includes(r.name)) { d.seen.push(r.name); frDaily('runs'); }
    }
  }
  const cy = P.y + .9;
  for (const f of frList) {
    if (f.got || !f.mesh) continue;
    f.mesh.position.y = f.y + Math.sin(frClock * 2 + f.id) * .25; f.mesh.rotation.y += dt * 1.1;
    const dx = P.x - f.x, dz = P.z - f.z; if (dx * dx + dz * dz > 400) continue;
    if (Math.hypot(dx, cy - f.mesh.position.y, dz) < FEATHER_R) frCollect(f);
  }
}
function frTrick(t) { // from achTrick: a landed spin counts toward the daily "land a 720"
  const sp = t && t.info && t.info.spinDeg; if (!frS || !freeroam || !sp) return;
  frDaily('spin', Math.floor(sp / 180) * 180);
}

/* ----- areas of the UI ----- */
function frAreaTag() { return frS && freeroam ? ` · Feathers ${frFeatherCount(frS.mk)}/${FEATHERS_PER}` : ''; }
function frHudGoal() { // the daily challenge line under the area name
  const el = $('frGoal'); if (!el) return;
  if (!freeroam || !frS) { el.hidden = true; return; }
  const d = frData.m[frS.mk].daily; el.hidden = !d;
  if (d) setText('frGoal', `Daily: ${frDailyText(d)} · ${d.done ? 'done ✓' : frDailyProg(d)}`);
  el.classList.toggle('done', !!(d && d.done));
}
const frDist = m => m >= 1000 ? (m / 1000).toFixed(1) + ' km' : Math.round(m) + ' m';
const frClockText = t => { t = Math.floor(t); return t >= 3600 ? `${Math.floor(t / 3600)}h ${String(Math.floor(t % 3600 / 60)).padStart(2, '0')}m` : fmtTime(t); };
function frStatRows(ss) {
  return [['Vertical', fmt(ss.vert) + ' m'], ['Distance', frDist(ss.dist)], ['Top speed', speedOut(ss.top / 3.6) + (S.units === 'mph' ? ' mph' : ' km/h')], ['Longest air', run.maxAir.toFixed(1) + ' s'],
    ['Best combo', fmt(run.bestCombo || 0)], ['Lifts ridden', String(run.laps)], ['Runs ridden', String(ss.runs.size)], ['Feathers', `${ss.feathers} new · ${frFeatherCount(ss.mk)}/${FEATHERS_PER}`]];
}
function frPauseRender() {
  const el = $('frSess'); if (!el) return;
  el.hidden = !(freeroam && frS); if (el.hidden) return;
  el.innerHTML = ''; const h = document.createElement('div'); h.className = 'eyebrow'; h.textContent = `Session · ${frClockText(run.time)}`; el.append(h);
  const g = document.createElement('div'); g.className = 'fr-grid';
  for (const [k, v] of frStatRows(frS)) { const c = document.createElement('div'), b = document.createElement('b'), s = document.createElement('span'); b.textContent = v; s.textContent = k; c.append(b, s); g.append(c); }
  el.append(g);
  const d = frData.m[frS.mk].daily; if (d) { const p = document.createElement('div'); p.className = 'fine'; p.textContent = `Daily: ${frDailyText(d)} · ${d.done ? 'done ✓' : frDailyProg(d)}`; el.append(p); }
}
function frEnd() { // from endRun: merge the session into the lifetime totals and fill the freeroam summary
  const ss = frS, on = freeroam && !!ss;
  $('lapStats').hidden = on; $('resTricks').hidden = on; $('frSummary').hidden = !on;
  if (!on) return;
  const rec = frData.m[ss.mk];
  rec.vert += ss.vert; rec.dist += ss.dist; rec.top = Math.max(rec.top, ss.top); rec.air = Math.max(rec.air, run.maxAir); rec.combo = Math.max(rec.combo, run.bestCombo || 0);
  rec.lifts += run.laps; rec.time += run.time; frDataSave();
  const box = $('frStats'); box.innerHTML = '';
  for (const [k, v] of frStatRows(ss)) { const d = document.createElement('div'), s = document.createElement('span'), b = document.createElement('b'); d.className = 'stat'; s.textContent = k; b.className = 'num'; b.textContent = v; d.append(s, b); box.append(d); }
  $('frTitle2').textContent = `${MOUNTAINS[ss.mk].name} · ${frClockText(run.time)} on snow`;
  const d = rec.daily, dl = $('frDailyRes'); dl.textContent = d ? `Daily challenge: ${frDailyText(d)} · ${d.done ? (ss.dailyDone ? `done ✓ +${DAILY_XP} career XP` : 'done ✓') : frDailyProg(d)}` : '';
  dl.classList.toggle('done', !!(d && d.done));
  $('frFeathRes').textContent = `Kea feathers at ${MOUNTAINS[ss.mk].name}: ${frFeatherCount(ss.mk)} of ${FEATHERS_PER}` + (ss.feathers ? ` (${ss.feathers} found this session)` : '') + ` · all mountains ${ORDER.reduce((n, k) => n + frFeatherCount(k), 0)} of ${FEATHERS_PER * ORDER.length}`;
  $('frLife').textContent = `Lifetime here: ${rec.sessions} session${rec.sessions === 1 ? '' : 's'} · ${frClockText(rec.time)} · ${fmt(rec.vert)} m vertical · ${frDist(rec.dist)} · top ${speedOut(rec.top / 3.6)} ${S.units === 'mph' ? 'mph' : 'km/h'} · longest air ${rec.air.toFixed(1)} s · ${fmt(rec.lifts)} lifts · ${rec.dailies} daily challenge${rec.dailies === 1 ? '' : 's'}`;
}
function frCards() { // progress on the freeroam mountain cards
  document.querySelectorAll('.mtn[data-free]').forEach(b => {
    const mk = b.dataset.free; if (!frData.m[mk]) return;
    let el = b.querySelector('.m-goal'); if (!el) { el = document.createElement('span'); el.className = 'm-goal'; b.append(el); }
    const d = frDailyFor(mk), n = frFeatherCount(mk);
    el.textContent = '';
    const a = document.createElement('span'); a.className = 'm-feath' + (n >= FEATHERS_PER ? ' full' : ''); a.textContent = `Feathers ${n}/${FEATHERS_PER}`;
    const c = document.createElement('span'); c.className = 'm-daily' + (d.done ? ' done' : ''); c.textContent = `Daily: ${frDailyText(d)}${d.done ? ' ✓' : ''}`;
    el.append(a, c);
  });
}
