// Career mode: ladder of events and objectives.
'use strict';
/* ============================================================
   Career mode: a ladder of events with 1-3 objectives each. Every objective ticked is a star; stars open the next
   tier, and score and stars earn rider XP. Detection reuses the achievement hooks (achTrick, onCombo, achLift,
   achArea, achFree) via the small career* calls placed there; this section is otherwise self-contained.
   Saved under one versioned key, slpl-career-v1.
   ============================================================ */
const CAREER_KEY = 'slpl-career-v1';
const CAREER_TIERS = ['Rookie', 'Local', 'Rider', 'Pro', 'Expert', 'Legend'];
const CAREER_MAX_LEVEL = 20;
const xpAtLevel = L => 100 * (L - 1) * L; // cumulative XP to reach level L (L2 = 200, L5 = 2,000, L10 = 9,000)
// Objective makers. 'live' ones tick as you ride; time and nobail are judged when the lap finishes.
const cScore = (park, medal, f = 1) => ({ k: 'score', n: Math.round(RESORTS[park].medals[medal] * f / 100) * 100 });
const cPts = n => ({ k: 'score', n });
const cO = {
  spin: n => ({ k: 'spin', n }), cork: () => ({ k: 'cork' }), flip: () => ({ k: 'flip' }), back: () => ({ k: 'back' }), dbl: () => ({ k: 'dbl' }),
  grab: () => ({ k: 'grab' }), tweak: () => ({ k: 'tweak' }), grabIdx: i => ({ k: 'grabIdx', i }), grabs: n => ({ k: 'grabs', n }),
  sw: () => ({ k: 'sw' }), rail: () => ({ k: 'rail' }), slide: () => ({ k: 'slide' }), rails: n => ({ k: 'rails', n }),
  tricks: n => ({ k: 'tricks', n }), air: s => ({ k: 'air', n: s }), combo: n => ({ k: 'combo', n }), bank: n => ({ k: 'bank', n }),
  time: s => ({ k: 'time', n: s }), clean: () => ({ k: 'nobail' }), lifts: (...names) => ({ k: 'lifts', names }),
  ride: name => ({ k: 'ride', name }), speed: n => ({ k: 'speed', n }),
};
const CAREER_EVENTS = [
  // tier 0: Rookie
  { id: 'dropin', name: 'Drop In', park: 'cardrona', obj: [cScore('cardrona', 0), cO.spin(360), cO.clean()] },
  { id: 'saddle', name: 'Saddle Warm-up', park: 'treble', obj: [cScore('treble', 0), cO.grab(), cO.tricks(4)] },
  { id: 'schist', name: 'Schist Starter', park: 'remarks', obj: [cScore('remarks', 0), cO.rail(), cO.time(90)] },
  { id: 'firstchair', name: 'First Chair', free: 'cardrona', lift: "Captain's Express", obj: [cO.lifts("Captain's Express", 'Valley View'), cPts(2000), cO.tricks(5)] },
  // tier 1: Local
  { id: 'coronet1', name: 'Coronet Warm-up', park: 'coronet', obj: [cScore('coronet', 0), cO.sw(), cO.combo(3)] },
  { id: 'spincycle', name: 'Spin Cycle', park: 'cardrona', obj: [cScore('cardrona', 0, 1.5), cO.spin(540), cO.tweak()] },
  { id: 'railrat', name: 'Rail Rat', park: 'treble', obj: [cScore('treble', 0, 1.2), cO.slide(), cO.rails(2)] },
  { id: 'trebletour', name: 'Treble Tour', free: 'treble', lift: 'Home Basin Express', obj: [cO.lifts('Home Basin Express', 'Saddle Basin Quad'), cO.ride('Main Street'), cPts(3000)] },
  // tier 2: Rider
  { id: 'corkscrew', name: 'Cork Screw', park: 'remarks', obj: [cScore('remarks', 0, 1.6), cO.cork(), cO.combo(4)] },
  { id: 'cleansheet', name: 'Clean Sheet', park: 'cardrona', obj: [cScore('cardrona', 0, 1.2), cO.tricks(8), cO.clean(), cO.time(120)] },
  { id: 'doubletrouble', name: 'Double Trouble', park: 'coronet', obj: [cScore('coronet', 1, .5), cO.dbl(), cO.clean()] },
  { id: 'sugarbowl', name: 'Sugar Bowl Sessions', free: 'remarks', lift: 'Sugar Bowl Express', obj: [cO.ride('Sugar Bowl Park'), cO.lifts('Sugar Bowl Express', 'Alta'), cO.spin(540)] },
  // tier 3: Pro
  { id: 'bigspin', name: 'Big Spin', park: 'treble', obj: [cScore('treble', 1, .8), cO.spin(720), cO.grabIdx(5)] },
  { id: 'fullsend', name: 'Full Send', park: 'cardrona', obj: [cScore('cardrona', 1, .7), cO.combo(5), cO.bank(15000)] },
  { id: 'stylepoints', name: 'Style Points', park: 'remarks', obj: [cScore('remarks', 1, .6), cO.grabs(4), cO.sw()] },
  { id: 'wellspipe', name: 'Pipes & Big Air', free: 'cardrona', lift: 'Wells Pipe', obj: [cO.ride('International Pipe'), cO.ride('Big Air'), cO.spin(720)] },
  // tier 4: Expert
  { id: 'tripleten', name: 'Ten-Eighty', park: 'coronet', obj: [cScore('coronet', 1, .8), cO.spin(1080), cO.cork()] },
  { id: 'tweakedout', name: 'Tweaked Out', park: 'cardrona', obj: [cScore('cardrona', 1, 1), cO.tweak(), cO.grabIdx(5), cO.clean()] },
  { id: 'saddlesteeps', name: 'Treble Steeps', free: 'treble', lift: 'Saddle Basin Quad', obj: [cO.ride('Upper High Street'), cO.speed(85), cPts(6000)] },
  { id: 'shadow', name: 'Shadow Basin Dive', free: 'remarks', lift: 'Shadow Basin', obj: [cO.ride('Ross Shots'), cO.lifts('Shadow Basin', 'Curvey Basin'), cO.dbl()] },
  // tier 5: Legend
  { id: 'goldcardrona', name: 'Gold Standard', park: 'cardrona', obj: [cScore('cardrona', 2), cO.spin(720), cO.clean()] },
  { id: 'goldtreble', name: 'Treble Gold', park: 'treble', obj: [cScore('treble', 2), cO.dbl(), cO.time(75)] },
  { id: 'goldremarks', name: 'Remarkable', park: 'remarks', obj: [cScore('remarks', 2), cO.combo(6), cO.cork()] },
  { id: 'grandslam', name: 'Southern Grand Slam', park: 'coronet', obj: [cScore('coronet', 2), cO.spin(1080), cO.clean()] },
].map((e, i) => ({ ...e, tier: Math.floor(i / 4) }));
// kit rewards: new colour variants, unlocked through the KITS `unlock` mechanism (the id is kept in achDone)
const CAREER_REWARDS = [
  { id: 'cr_lv3', kit: 'kea', lvl: 3, hint: 'Reach career level 3' },
  { id: 'cr_lv5', kit: 'pounamu', lvl: 5, hint: 'Reach career level 5' },
  { id: 'cr_st20', kit: 'tui', stars: 20, hint: 'Earn 20 career stars' },
  { id: 'cr_lv8', kit: 'southerncross', lvl: 8, hint: 'Reach career level 8' },
  { id: 'cr_st40', kit: 'pohutukawa', stars: 40, hint: 'Earn 40 career stars' },
  { id: 'cr_lv12', kit: 'southernlights', lvl: 12, hint: 'Reach career level 12' },
];
Object.assign(KITS, {
  kea: { name: 'Kea', hoodie: 0x7a9b2f, pants: 0x2f3a2a, hat: 0xff8a2b, gear: 0x2f3a2a, mitt: 0xff8a2b, unlock: 'cr_lv3', career: true },
  pounamu: { name: 'Pounamu', hoodie: 0x2f8f6e, pants: 0x1c2b27, hat: 0xd8e6d0, gear: 0x2f8f6e, mitt: 0x1c2b27, unlock: 'cr_lv5', career: true },
  tui: { name: 'Tūī', hoodie: 0x14202b, pants: 0x1d3a4a, hat: 0xf2f4f7, gear: 0x3ab4c9, mitt: 0xf2f4f7, unlock: 'cr_st20', career: true },
  southerncross: { name: 'Southern Cross', hoodie: 0x12255a, pants: 0x0d1530, hat: 0xd63a3a, gear: 0xf2f4f7, mitt: 0xd63a3a, unlock: 'cr_lv8', career: true },
  pohutukawa: { name: 'Pōhutukawa', hoodie: 0xc8283c, pants: 0x2a1418, hat: 0xf2f4f7, gear: 0xc8283c, mitt: 0x2a1418, unlock: 'cr_st40', career: true },
  southernlights: { name: 'Southern Lights', hoodie: 0x7a4dff, pants: 0x0f2a2a, hat: 0x2fd39a, gear: 0x7a4dff, mitt: 0x2fd39a, unlock: 'cr_lv12', career: true },
});
function careerKitHint(id) { const r = CAREER_REWARDS.find(x => x.id === id); return r ? r.hint + ' in Career' : ''; }

const career = { data: null, pending: null, active: null };
function careerLoad() {
  let d = null; try { d = JSON.parse(store.get(CAREER_KEY) || 'null'); } catch (e) {}
  if (!d || typeof d !== 'object' || d.v !== 1) d = { v: 1, ev: {}, xp: 0 };
  if (!d.ev || typeof d.ev !== 'object') d.ev = {};
  if (!Number.isFinite(d.xp) || d.xp < 0) d.xp = 0;
  for (const id of Object.keys(d.ev)) { // keep only well-formed records of events that exist
    const e = CAREER_EVENTS.find(x => x.id === id), r = d.ev[id];
    if (!e || !r || !Array.isArray(r.o)) { delete d.ev[id]; continue; }
    r.o = e.obj.map((_, i) => r.o[i] ? 1 : 0); r.best = Number.isFinite(r.best) ? r.best : 0; r.plays = Number.isFinite(r.plays) ? r.plays : 0;
  }
  career.data = d;
}
function careerSave() { store.set(CAREER_KEY, JSON.stringify(career.data)); }
const careerStarsOf = e => { const r = career.data.ev[e.id]; return r ? r.o.reduce((a, b) => a + b, 0) : 0; };
const careerStars = () => CAREER_EVENTS.reduce((a, e) => a + careerStarsOf(e), 0);
function careerLevel(xp = career.data.xp) { let L = 1; while (L < CAREER_MAX_LEVEL && xp >= xpAtLevel(L + 1)) L++; return L; }
function tierReq(t) { // stars needed to open tier t: 55% of what the earlier tiers can pay out
  let max = 0; for (const e of CAREER_EVENTS) if (e.tier < t) max += e.obj.length;
  return Math.round(max * .55);
}
const tierOpen = t => careerStars() >= tierReq(t);
function careerSyncRewards() { // grants kits whose level/star milestone is met; returns the newly granted
  const got = [], L = careerLevel(), S = careerStars();
  for (const r of CAREER_REWARDS) if (!achDone[r.id] && ((r.lvl && L >= r.lvl) || (r.stars && S >= r.stars))) { achDone[r.id] = Date.now(); got.push(r); }
  if (got.length) saveAch();
  return got;
}
careerLoad(); careerSyncRewards();
{ const sk = store.get('slpl-kit'); if (KITS[sk] && KITS[sk].career && achDone[KITS[sk].unlock] && kitKey !== sk) { kitKey = sk; rebuildRider(); } } // a saved career kit

/* ----- objective text and live state ----- */
function careerText(o) {
  switch (o.k) {
    case 'score': return `Score ${fmt(o.n)}`;
    case 'spin': return `Land a ${o.n}`;
    case 'cork': return gear === 'ski' ? 'Land a cork, bio or flatspin' : 'Land a cork, rodeo or flatspin';
    case 'flip': return 'Land any flip'; case 'back': return 'Land a backflip'; case 'dbl': return 'Land a double flip';
    case 'grab': return 'Land a grab'; case 'tweak': return 'Land a tweaked grab';
    case 'grabIdx': return `Land a ${GRABS[gear][o.i]}`; case 'grabs': return `Land ${o.n} different grabs`;
    case 'sw': return 'Land a trick riding switch'; case 'rail': return 'Ride a rail or box'; case 'slide': return 'Slide a rail sideways';
    case 'rails': return `Ride ${o.n} kinds of rail`; case 'tricks': return `Land ${o.n} tricks`; case 'air': return `Get ${o.n} s of air`;
    case 'combo': return `Bank a ×${o.n} combo`; case 'bank': return `Bank a ${fmt(o.n)}-point combo`;
    case 'time': return `Finish under ${fmtTime(o.n)}`; case 'nobail': return 'Finish with no bails';
    case 'lifts': return `Ride ${o.names.join(' and ')}`; case 'ride': return `Ride ${o.name}`; case 'speed': return `Hit ${o.n} km/h`;
  }
  return o.k;
}
const careerFresh = () => ({ tricks: 0, spin: 0, air: 0, mult: 0, bank: 0, speed: 0, flags: {}, grabs: new Set(), rails: new Set(), lifts: new Set(), areas: new Set(), ticked: [], notes: [], ended: false, fin: false, sig: '', auto: 0 });
function careerObj(o, st) { // -> { done, fail, pg } for the checklist
  const cnt = (cur, max) => ({ done: cur >= max, pg: `${Math.min(cur, max)}/${max}` });
  switch (o.k) {
    case 'score': return { done: run.score >= o.n, pg: `${fmt(Math.min(run.score, o.n))}/${fmt(o.n)}` };
    case 'spin': return { done: st.spin >= o.n };
    case 'tricks': return cnt(st.tricks, o.n);
    case 'grabs': return cnt(st.grabs.size, o.n);
    case 'rails': return cnt(st.rails.size, o.n);
    case 'air': return { done: st.air >= o.n };
    case 'combo': return { done: st.mult >= o.n };
    case 'bank': return { done: st.bank >= o.n };
    case 'speed': return { done: st.speed >= o.n };
    case 'grabIdx': return { done: st.grabs.has(GRABS[gear][o.i]) };
    case 'lifts': return cnt(o.names.filter(n => st.lifts.has(n)).length, o.names.length);
    case 'ride': return { done: st.areas.has(o.name) };
    case 'time': return { done: st.ended && st.fin && run.time <= o.n, fail: run.time > o.n || (st.ended && !st.fin) };
    case 'nobail': return { done: st.ended && st.fin && run.bails === 0, fail: run.bails > 0 || (st.ended && !st.fin) };
    default: return { done: !!st.flags[o.k] }; // cork, flip, back, dbl, grab, tweak, sw, rail, slide
  }
}

/* ----- hooks called from the achievement code ----- */
function careerBegin() { // a run is starting (or restarting): pick up the event the Career tab asked for
  if (career.pending) { career.active = { ev: career.pending, st: careerFresh() }; career.pending = null; }
  else if (career.active) career.active = { ev: career.active.ev, st: careerFresh() }; // a restart
  const A = career.active; $('careerHud').hidden = !A; if (!A) return;
  $('chTitleHud').textContent = A.ev.name;
}
function careerLeave() { career.active = null; career.pending = null; $('careerHud').hidden = true; $('againBtn').hidden = false; $('careerPanel').hidden = true; renderCareer(); }
function careerTrick(t, q) {
  const A = career.active; if (!A) return; const st = A.st, i = t.info || {}, f = st.flags;
  if (t.counts) st.tricks++;
  st.spin = Math.max(st.spin, i.spinDeg || 0); st.air = Math.max(st.air, i.air || 0);
  if (i.inv) { f.flip = true; if (i.kind === 'back' && !i.off) f.back = true; if (i.off) f.cork = true; if (i.inv >= 2) f.dbl = true; }
  if (i.tweak) f.tweak = true; if (i.sw) f.sw = true;
  (i.grabs || []).forEach(g => st.grabs.add(g)); if ((i.grabs || []).length) f.grab = true;
  if (i.rail) { f.rail = true; st.rails.add(i.rail); if (i.perp) f.slide = true; }
}
function careerCombo(total, c) { const A = career.active; if (!A) return; A.st.mult = Math.max(A.st.mult, c.mult || 0); A.st.bank = Math.max(A.st.bank, total); }
function careerLift(name) { const A = career.active; if (A) A.st.lifts.add(name); }
function careerArea(name) { const A = career.active; if (A && name) A.st.areas.add(name); }
function careerSpeed(kmh) { const A = career.active; if (A) A.st.speed = Math.max(A.st.speed, kmh); }
function careerTick(dt) { // every frame while riding: update the checklist, ticks and, in freeroam, auto-finish
  const A = career.active; if (!A || mode !== 'play' || run.done) return;
  const st = A.st;
  if (st.auto > 0) { st.auto -= dt; if (st.auto <= 0) { st.auto = -1; endRun(); return; } }
  st.acc = (st.acc || 0) + dt; if (st.acc < .1 && st.sig !== undefined) return; st.acc = 0; // the checklist only needs ~10 updates a second
  const rows = A.ev.obj.map(o => careerObj(o, st));
  const sig = rows.map(r => (r.done ? 1 : r.fail ? 2 : 0) + (r.pg || '')).join('|');
  rows.forEach((r, i) => { if (r.done && !st.ticked[i]) { st.ticked[i] = true; st.notes.push(careerText(A.ev.obj[i])); } });
  if (st.notes.length && hud.trickT <= .9) { showTrick('Objective done', st.notes.shift(), 'combo'); Sfx.chime(true, 3); }
  if (sig !== st.sig) {
    st.sig = sig; const ul = $('chList'); ul.innerHTML = '';
    rows.forEach((r, i) => {
      const li = document.createElement('li'); li.className = r.done ? 'on' : r.fail ? 'fail' : '';
      const tx = document.createElement('span'); tx.textContent = careerText(A.ev.obj[i]); li.append(tx);
      if (r.pg && !r.done) { const p = document.createElement('span'); p.className = 'pg'; p.textContent = r.pg; li.append(p); }
      ul.append(li);
    });
  }
  if (freeroam && !st.auto && rows.every(r => r.done)) { st.auto = 2.6; showTrick('Event complete', 'Wrapping up…', 'clean'); }
}

/* ----- results ----- */
function careerEnd() { // called from endRun once the score is final
  const A = career.active;
  $('againBtn').hidden = !!A; $('careerPanel').hidden = !A; $('careerHud').hidden = true; if (A) $('challengePanel').hidden = true;
  if (!A || A.done) return;
  A.done = true; const st = A.st, ev = A.ev; st.ended = true; st.fin = !freeroam && P.finished && !run.outOfBounds;
  const unranked = run.outOfBounds || run.slowmo; // same rule as best scores and the leaderboard: such laps earn nothing
  const rows = ev.obj.map(o => careerObj(o, st)), d = career.data;
  if (unranked) rows.forEach(r => { r.done = false; });
  const rec = unranked ? (d.ev[ev.id] || { o: ev.obj.map(() => 0), best: 0, plays: 0 }) : (d.ev[ev.id] = d.ev[ev.id] || { o: ev.obj.map(() => 0), best: 0, plays: 0 });
  const before = careerStarsOf(ev), lvBefore = careerLevel(), xpBefore = d.xp;
  const isNew = rows.map((r, i) => r.done && !rec.o[i]);
  rows.forEach((r, i) => { if (r.done) rec.o[i] = 1; });
  const gained = careerStarsOf(ev) - before, first = before === 0 && gained > 0;
  const scoreXp = clamp(Math.floor(Math.max(0, run.score - rec.best) / 250), 0, 300);
  const xp = unranked ? 0 : scoreXp + gained * 100 + (first ? 50 : 0);
  if (!unranked) { rec.best = Math.max(rec.best, run.score); rec.plays++; d.xp += xp; }
  const lvAfter = careerLevel(), kits = careerSyncRewards(); careerSave();
  // panel
  const tierName = CAREER_TIERS[ev.tier];
  $('crEvent').textContent = `Career · Tier ${ev.tier + 1} ${tierName} · ${careerWhere(ev)}`;
  $('crTitle').textContent = ev.name;
  const stars = rows.filter(r => r.done).length, sEl = $('crStars'); sEl.innerHTML = '';
  ev.obj.forEach((_, i) => { const s = document.createElement('span'); s.textContent = '★'; if (rows[i].done) { s.className = 'on'; s.style.animationDelay = (.5 + i * .35) + 's'; } sEl.append(s); });
  sEl.setAttribute('aria-label', `${stars} of ${ev.obj.length} stars`);
  const ol = $('crObj'); ol.innerHTML = '';
  ev.obj.forEach((o, i) => { const li = document.createElement('li'); li.className = (rows[i].done ? 'on' : '') + (isNew[i] ? ' new' : ''); li.textContent = careerText(o); ol.append(li); });
  const needL = xpAtLevel(lvAfter), nextL = lvAfter < CAREER_MAX_LEVEL ? xpAtLevel(lvAfter + 1) : needL + 1;
  $('crLvl').textContent = `Level ${lvAfter}` + (lvAfter > lvBefore ? ' · level up!' : '');
  $('crXpTxt').textContent = `+${fmt(xp)} XP` + (lvAfter < CAREER_MAX_LEVEL ? ` · ${fmt(nextL - d.xp)} to level ${lvAfter + 1}` : ' · max level') + ` · ${careerStars()} stars total`;
  const bar = $('crXpBar'), pct = x => clamp((x - xpAtLevel(careerLevel(x))) / ((careerLevel(x) < CAREER_MAX_LEVEL ? xpAtLevel(careerLevel(x) + 1) : xpAtLevel(CAREER_MAX_LEVEL) + 1) - xpAtLevel(careerLevel(x))), 0, 1) * 100;
  bar.style.transition = 'none'; bar.style.width = (lvBefore === lvAfter ? pct(xpBefore) : 0) + '%'; void bar.offsetWidth; bar.style.transition = ''; setTimeout(() => { bar.style.width = pct(d.xp) + '%'; }, 80);
  const un = $('crUnl'); un.innerHTML = '';
  const note = t => { const x = document.createElement('div'); x.textContent = t; un.append(x); };
  if (unranked) note(run.slowmo ? 'Slow-mo was on, so this lap earns no stars or XP.' : 'Out of bounds, so this lap earns no stars or XP.');
  kits.forEach(r => note(`New kit: ${KITS[r.kit].name}. Equip it in the Rider tab.`));
  for (let t = 1; t < CAREER_TIERS.length; t++) if (careerStars() >= tierReq(t) && careerStars() - gained < tierReq(t)) note(`Tier ${t + 1} unlocked: ${CAREER_TIERS[t]}`);
  const nx = careerNext(ev); $('crNext').hidden = !nx; if (nx) $('crNext').textContent = 'Next: ' + nx.name;
  $('crRetry').textContent = freeroam ? 'Retry event' : 'Retry lap';
  if (stars) { Sfx.chime(true, stars * 2); setTimeout(() => Sfx.chime(true, 5), 500 + stars * 120); }
  if (kits.length || lvAfter > lvBefore) setTimeout(() => Sfx.ach(), 900);
  renderCareer();
  setTimeout(() => { const b = nx ? $('crNext') : $('crRetry'); if (mode === 'results' && b) b.focus(); }, 60);
}
const careerWhere = e => e.park ? `${RESORTS[e.park].name} park lap` : `${MOUNTAINS[e.free].name} freeroam`;
function careerNext(ev) { // the next unlocked event up the ladder that hasn't been cleared
  const i = CAREER_EVENTS.indexOf(ev);
  return CAREER_EVENTS.slice(i + 1).find(e => tierOpen(e.tier) && careerStarsOf(e) === 0) || CAREER_EVENTS.find(e => e !== ev && tierOpen(e.tier) && careerStarsOf(e) === 0) || null;
}
function careerStart(ev) { // from the Career tab, or the results buttons
  if (!tierOpen(ev.tier)) return;
  career.pending = ev; challenge = null; $('careerPanel').hidden = true;
  if (ev.park) { selectResort(ev.park); startRun(); career.pending = null; }
  else { $('results').hidden = true; startFreeroam(ev.free, ev.lift).finally(() => { career.pending = null; }); }
}

/* ----- menu ----- */
function careerBadgeFill(el) {
  const L = careerLevel(), x = career.data.xp, lo = xpAtLevel(L), hi = L < CAREER_MAX_LEVEL ? xpAtLevel(L + 1) : lo + 1;
  el.innerHTML = ''; const lv = document.createElement('span'); lv.className = 'lv'; lv.textContent = L;
  const b = document.createElement('b'); b.textContent = 'Rider level';
  const s = document.createElement('span'); s.className = 'stars-n'; s.textContent = `${careerStars()} / ${CAREER_EVENTS.reduce((a, e) => a + e.obj.length, 0)} ★`;
  const bar = document.createElement('div'); bar.className = 'xpbar'; const i = document.createElement('i'); i.style.width = clamp((x - lo) / (hi - lo), 0, 1) * 100 + '%'; i.style.transition = 'none'; bar.append(i);
  el.append(lv, b, s, bar); el.title = L < CAREER_MAX_LEVEL ? `${fmt(x - lo)} / ${fmt(hi - lo)} XP to level ${L + 1}` : 'Max level';
}
function renderCareer() {
  careerBadgeFill($('lvlBadge')); careerBadgeFill($('careerBadge'));
  const el = $('careerList'); el.innerHTML = '';
  for (let t = 0; t < CAREER_TIERS.length; t++) {
    const open = tierOpen(t), evs = CAREER_EVENTS.filter(e => e.tier === t);
    const sec = document.createElement('div'); sec.className = 'tier' + (open ? '' : ' locked');
    const h = document.createElement('div'); h.className = 'tier-h'; h.textContent = `Tier ${t + 1} · ${CAREER_TIERS[t]}`;
    const sub = document.createElement('span'); sub.textContent = open ? `${evs.reduce((a, e) => a + careerStarsOf(e), 0)} / ${evs.reduce((a, e) => a + e.obj.length, 0)} stars` : `Needs ${tierReq(t)} stars (${Math.max(0, tierReq(t) - careerStars())} to go)`;
    h.append(sub); sec.append(h);
    const grid = document.createElement('div'); grid.className = 'evs';
    for (const e of evs) {
      const rec = career.data.ev[e.id], n = careerStarsOf(e);
      const c = document.createElement('div'); c.className = 'cev' + (n === e.obj.length ? ' done' : '');
      const nm = document.createElement('b'); nm.textContent = e.name;
      const wh = document.createElement('div'); wh.className = 'where'; wh.textContent = careerWhere(e) + (e.free ? ` · from ${e.lift}` : '');
      const ul = document.createElement('ul');
      e.obj.forEach((o, i) => { const li = document.createElement('li'); li.className = rec && rec.o[i] ? 'on' : ''; li.textContent = careerText(o); ul.append(li); });
      const ft = document.createElement('div'); ft.className = 'foot';
      const st = document.createElement('div'); st.className = 'stars'; st.setAttribute('aria-label', `${n} of ${e.obj.length} stars`);
      e.obj.forEach((_, i) => { const s = document.createElement('span'); s.textContent = '★'; if (rec && rec.o[i]) s.className = 'on'; st.append(s); });
      const b = document.createElement('button'); b.type = 'button'; b.className = 'btn' + (n === 0 ? ' primary' : ''); b.textContent = n ? 'Ride again' : 'Ride'; b.disabled = !open;
      b.addEventListener('click', () => careerStart(e));
      ft.append(st, b); c.append(nm, wh, ul, ft); grid.append(c);
    }
    sec.append(grid); el.append(sec);
  }
}
$('lvlBadge').addEventListener('click', () => showTab('career'));
$('crNext').addEventListener('click', () => { const A = career.active, nx = A && careerNext(A.ev); if (nx) careerStart(nx); });
$('crRetry').addEventListener('click', () => { const A = career.active; if (A) careerStart(A.ev); });
$('crMenu').addEventListener('click', () => { goMenu(); showTab('career'); });
document.querySelector('[data-tab="career"]').addEventListener('click', renderCareer);
renderCareer();


