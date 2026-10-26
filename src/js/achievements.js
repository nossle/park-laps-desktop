// Achievements: tricks, lines, laps, medals and freeroam goals.
'use strict';
/* ============================================================
   Achievements: tricks, lines, laps, medals and freeroam goals. Progress lives in
   local storage; some unlock new rider kits.
   ============================================================ */
const ACH_LIST = [
  ['first_trick', 'First Tricks', 'Land any trick'], ['spin360', 'Full Circle', 'Land a 360'], ['spin720', 'Seven-Twenty', 'Land a 720 or bigger'],
  ['spin1080', 'Ten-Eighty', 'Land a 1080 or bigger'], ['backflip', 'Backie', 'Land a backflip'], ['cork', 'Off Axis', 'Land a cork, bio, rodeo or flatspin'],
  ['double', 'Double Up', 'Land a double flip or double cork'], ['grabs', 'Grab Bag', 'Land four different grabs on your current gear'], ['grabs_all', 'Grab Master', 'Land all eight grabs on your current gear'], ['tweak', 'Tweaked Out', 'Hold a grab long enough for a tweak'],
  ['switch', 'Switch It Up', 'Land a trick riding switch'], ['slide', 'Slide Show', 'Slide a rail sideways'], ['rails_all', 'Every Rail', 'Ride a box, rail, down rail, kink and rainbow'],
  ['butter', 'Butter Fingers', 'Land a butter 360'], ['pipe5', 'Pipe Dream', 'Get 5 airs in one halfpipe run'], ['hang', 'Hang Time', 'Stay in the air for 2.5 seconds'],
  ['line4', 'Line Up', 'Bank a ×4 combo'], ['variety', 'Mixed Bag', 'Bank a combo with the full +50% variety bonus'], ['bank50', 'Big Bank', 'Bank a 50,000-point combo'],
  ['lap', 'Lapped', 'Finish a park lap'], ['gold', 'Gold Rush', 'Win gold on any course'], ['podium', 'Podium Sweep', 'Win a medal on all four courses'],
  ['gold_all', 'Golden Southern Lakes', 'Win gold on all four courses'], ['clean', 'Clean Sheet', 'Finish a lap with 5+ tricks and no bails'], ['ghost', 'Beat Your Ghost', 'Beat your saved best lap'],
  ['sunset', 'Golden Hour', 'Finish a park lap at sunset'], ['summits', 'Three Summits', 'Start freeroam on all three mountains'],
  ['lifts_cardrona', 'Cardrona Lift Pass', 'Ride every lift at Cardrona'], ['lifts_treble', 'Treble Cone Lift Pass', 'Ride every lift at Treble Cone'], ['lifts_remarks', 'Remarkables Lift Pass', 'Ride every lift at The Remarkables'],
  ['parks_cardrona', 'Cardrona Park Rat', 'Ride through every park at Cardrona'], ['parks_treble', 'Saddle Basin Local', 'Ride Jazz Park and the Super Pipe at Treble Cone'], ['parks_remarks', 'Remarks Park Rat', 'Ride through every park at The Remarkables'],
  ['bigair', 'Big Air', "Land a 720 or bigger in Cardrona's Big Air"], ['superpipe', 'Natural Pipe', "Air out of Treble Cone's Super Pipe"],
  ['lifts_coronet', 'Coronet Peak Lift Pass', 'Ride every lift at Coronet Peak (VIP)'], ['parks_coronet', 'Duncan\'s Dancer', 'Ride Duncan\'s Dance at Coronet Peak (VIP)'], ['runs_coronet', 'Coronet Explorer', 'Ride 10 different runs at Coronet Peak (VIP)'],
  ['runs_cardrona', 'Cardrona Explorer', 'Ride 10 different runs at Cardrona'], ['runs_treble', 'Treble Cone Explorer', 'Ride 10 different runs at Treble Cone'], ['runs_remarks', 'Remarks Explorer', 'Ride 10 different runs at The Remarkables'],
  ['black', 'Black Diamond', 'Ride an advanced run in freeroam'], ['expert', 'Double Black', 'Ride an expert or extreme run'], ['freeride', 'Off the Groomers', 'Ride a freeride line'],
  ['speed100', 'Ton Up', 'Hit 100 km/h in freeroam'], ['vert1k', 'Vert Collector', 'Ride 1,000 m of vertical in one freeroam session'], ['nonstop', 'Top to Bottom', 'Ride 500 m of vertical without bailing'],
  ['laps5', 'Lift Rat', 'Ride 5 lift laps in one freeroam session'], ['cliff', 'Cliff Hucker', 'Stay in the air for 3 seconds in freeroam'],
  ['feathers_cardrona', 'Cardrona Kea', 'Find all 15 kea feathers at Cardrona'], ['feathers_treble', 'Treble Cone Kea', 'Find all 15 kea feathers at Treble Cone'], ['feathers_remarks', 'Remarks Kea', 'Find all 15 kea feathers at The Remarkables'],
  ['feathers_coronet', 'Coronet Kea', 'Find all 15 kea feathers at Coronet Peak (VIP)'], ['feathers_all', 'Kea Whisperer', 'Find all 60 kea feathers'],
  ['skier', 'Two Planks', 'Land 10 tricks on skis'], ['boarder', 'Sideways', 'Land 10 tricks on a snowboard'], ['replay', "Director's Cut", 'Watch a replay'],
];
const loadJSON = (k, d, ok) => { const v = store.json(k, d); return ok ? ok(v) : v; }; // ok(v) repairs the parsed value's shape
const safeKey = k => typeof k === 'string' && k !== '__proto__' && k !== 'constructor' && k !== 'prototype';
function cleanAchDone(v) { // id -> unlock time
  const o = {}; if (isObj(v)) for (const k of Object.keys(v)) if (safeKey(k) && Number.isFinite(v[k]) && v[k] > 0) o[k] = v[k];
  return o;
}
function cleanAchStats(v) { // 'tricks-*' counters, 'medals' {course: 0..2}, everything else lists of strings
  const o = {}; if (!isObj(v)) return o;
  for (const k of Object.keys(v)) {
    if (!safeKey(k)) continue;
    const x = v[k];
    if (k.startsWith('tricks-')) { if (Number.isFinite(x) && x >= 0) o[k] = x; }
    else if (k === 'medals') { if (isObj(x)) { o[k] = {}; for (const c of Object.keys(x)) if (safeKey(c) && Number.isFinite(x[c])) o[k][c] = x[c]; } }
    else if (Array.isArray(x)) o[k] = x.filter(e => typeof e === 'string').slice(0, 200);
  }
  return o;
}
let achDone = loadJSON('slpl-ach', {}, cleanAchDone), achStats = loadJSON('slpl-stats', {}, cleanAchStats);
function reloadAch() { achDone = loadJSON('slpl-ach', {}, cleanAchDone); achStats = loadJSON('slpl-stats', {}, cleanAchStats); }
const achQueue = [];
function saveAch() { store.set('slpl-ach', JSON.stringify(achDone)); store.set('slpl-stats', JSON.stringify(achStats)); }
function unlock(id) {
  if (!isObj(achDone)) achDone = {};
  if (achDone[id]) return;
  achDone[id] = Date.now(); saveAch();
  const a = ACH_LIST.find(x => x[0] === id); if (!a) return;
  achQueue.push(a); if (achQueue.length === 1) showAchToast();
  const kit = Object.keys(KITS).find(k => KITS[k].unlock === id); if (kit) achQueue[achQueue.length - 1] = [...a, `New kit: ${KITS[kit].name}`];
  Sfx.ach();
}
function showAchToast() {
  const a = achQueue[0]; if (!a) return;
  const el = $('achToast'); el.innerHTML = ''; el.classList.remove('out');
  const ic = document.createElement('div'); ic.className = 'a-ico'; ic.setAttribute('aria-hidden', 'true'); ic.textContent = '★';
  const t = document.createElement('div'); t.className = 'a-lbl'; t.textContent = 'Achievement';
  const n = document.createElement('b'); n.textContent = a[1];
  const d = document.createElement('span'); d.textContent = a[3] || a[2];
  const pr = document.createElement('div'); pr.className = 'a-prog'; pr.textContent = `${ACH_LIST.filter(x => achDone[x[0]]).length} of ${ACH_LIST.length} unlocked`;
  el.append(ic, t, n, d, pr); el.hidden = false; announce(`Achievement unlocked: ${a[1]}. ${a[3] || a[2]}`); bumpClass(el, 'in');
  setTimeout(() => { el.classList.add('out'); }, 2900);
  setTimeout(() => { el.hidden = true; el.classList.remove('out'); achQueue.shift(); if (achQueue.length) setTimeout(showAchToast, 250); }, 3250);
}
function statSet(key, val) { if (!isObj(achStats)) achStats = {}; if (!Array.isArray(achStats[key])) achStats[key] = []; const arr = achStats[key]; if (!arr.includes(val)) { arr.push(val); saveAch(); } return arr; }
function achTrick(t, q) {
  const i = t.info || {};
  unlock('first_trick'); frTrick(t); // freeroam daily challenge
  if (i.spinDeg >= 360) unlock('spin360');
  if (i.spinDeg >= 720) unlock('spin720');
  if (i.spinDeg >= 1080) unlock('spin1080');
  if (i.inv && i.kind === 'back' && !i.off) unlock('backflip');
  if (i.inv && i.off) unlock('cork');
  if (i.inv >= 2) unlock('double');
  if (i.tweak) unlock('tweak');
  if (i.sw) unlock('switch');
  if (i.air >= 2.5) unlock('hang');
  (i.grabs || []).forEach(g => { const n = statSet('grabs-' + gear, g).length; if (n >= 4) unlock('grabs'); if (n >= GRABS[gear].length) unlock('grabs_all'); });
  if (i.rail) { if (i.perp) unlock('slide'); if (statSet('rails', i.rail).length >= 5) unlock('rails_all'); }
  if (i.butter >= 360) unlock('butter');
  if (t.counts) { achStats['tricks-' + gear] = (achStats['tricks-' + gear] || 0) + 1; saveAch(); if (achStats['tricks-' + gear] >= 10) unlock(gear === 'ski' ? 'skier' : 'boarder'); }
  if (freeroam && freeMtn === 'cardrona' && i.spinDeg >= 720 && bigAreaName(P.x, P.z) === 'Big Air') unlock('bigair');
  careerTrick(t, q); contestTrick(t, q); // career and contest hooks
  profTrick(t); // profile hook
}
function onCombo(total, c) { careerCombo(total, c); /* career hook */ if (c.mult >= 4) unlock('line4'); if (c.kinds && c.kinds.size >= 8) unlock('variety'); if (total >= 50000) unlock('bank50'); }
let pipeRun = null;
function achPipeAir(k) {
  if (pipeRun && pipeRun.k === k && run.time - pipeRun.t < 8) pipeRun.n++; else pipeRun = { k, n: 1 };
  pipeRun.t = run.time;
  if (pipeRun.n >= 5) unlock('pipe5');
  if (freeroam && freeMtn === 'treble' && k.name === 'Super Pipe') unlock('superpipe');
}
function achLap(score, md) {
  if (run.outOfBounds) return;
  unlock('lap');
  if (md >= 2) unlock('gold');
  if (!isObj(achStats.medals)) achStats.medals = {}; const best = achStats.medals; best[R.key] = Math.max(best[R.key] ?? -1, md); saveAch();
  if (ORDER.every(k => (best[k] ?? -1) >= 0)) unlock('podium');
  if (ORDER.every(k => (best[k] ?? -1) >= 2)) unlock('gold_all');
  if (run.bails === 0 && run.tricks.filter(t => t.q === 'clean').length >= 5) unlock('clean');
  if (run.ghostScore && score > run.ghostScore) unlock('ghost');
  if (timeOfDay === 'sunset') unlock('sunset');
}
function achFreeStart(mk) { if (statSet('mtns', mk).length >= 3) unlock('summits'); }
function achLift(mk, name) { careerLift(name); profLift(); /* career + profile hooks */ if (run.laps >= 5) unlock('laps5'); if (bigLifts.every(l => statSet('lifts-' + mk, name) && (achStats['lifts-' + mk] || []).includes(l.name))) unlock('lifts_' + mk); }
function achArea(mk, name) {
  careerArea(name); // career hook
  if (!R.parks || !R.parks.some(p => p.name === name)) return;
  statSet('parks-' + mk, name);
  if (R.parks.every(p => achStats['parks-' + mk].includes(p.name))) unlock('parks_' + mk);
}
function achFree() {
  const sp = Math.hypot(P.vx, P.vz) * 3.6;
  if (sp >= 100) unlock('speed100');
  careerSpeed(sp); // career hook
  profFree(); // profile hook
  if (P.state === 'ground') {
    if (run.lastY != null && P.y < run.lastY) { const d = run.lastY - P.y; run.vert = (run.vert || 0) + d; run.vertClean = (run.vertClean || 0) + d; }
    run.lastY = P.y;
    if (run.vert >= 1000) unlock('vert1k');
    if (run.vertClean >= 500) unlock('nonstop');
  } else if (P.state === 'bail') run.vertClean = 0;
  const r = runAt(P.x, P.z); if (!r || P.state !== 'ground') return;
  if (r.diff === 'advanced' || r.diff === 'expert' || r.diff === 'extreme') unlock('black');
  if (r.diff === 'expert' || r.diff === 'extreme') unlock('expert');
  if (r.diff === 'freeride') unlock('freeride');
  if (r.name && statSet('runs-' + freeMtn, r.name).length >= 10) unlock('runs_' + freeMtn);
}
function renderAchievements() {
  const el = $('achGrid'); el.innerHTML = '';
  const n = ACH_LIST.filter(a => achDone[a[0]]).length;
  $('achCount').textContent = `${n} of ${ACH_LIST.length} unlocked`; $('achBar').style.width = (n / ACH_LIST.length * 100) + '%';
  for (const [id, name, desc] of ACH_LIST) {
    const d = document.createElement('div'); d.className = 'ach' + (achDone[id] ? ' done' : '');
    const b = document.createElement('b'); b.textContent = name;
    const sp = document.createElement('span'); sp.textContent = desc;
    const kit = Object.keys(KITS).find(k => KITS[k].unlock === id);
    d.append(b, sp);
    if (kit) { const k = document.createElement('em'); k.textContent = `Unlocks the ${KITS[kit].name} kit`; d.append(k); }
    el.append(d);
  }
}


