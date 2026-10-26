// Tutorial: "Learn to ride".
'use strict';
/* ============================================================
   Tutorial: "Learn to ride"
   A gentle practice slope and ten lessons. Each lesson advances only when the player does the move, read from the
   live state (P.state, P.air, P.charge, P.rail, P.butter, input, run.tricks / run.bails / run.score).
   Engine touch points are three one-line calls: tutTick() in frame(), tutRestart() at the top of startRun(),
   tutStop() at the top of goMenu(). Everything else lives in this section.
   ============================================================ */
const TUT_KEY = 'slpl-tutorial-v1';
// The ONE table of on-screen labels. When a key-rebinding system lands, point tutLabels() at its lookup
// (e.g. return Bindings.label(action, device)) and nothing else here needs to change.
const TUT_KEYS = {
  left:   { kb: ['A'],          pad: ['LS ◀'], touch: ['◀'] },
  right:  { kb: ['D'],          pad: ['LS ▶'], touch: ['▶'] },
  tuck:   { kb: ['W'],          pad: ['LS ▲'], touch: ['▲'] },
  brake:  { kb: ['S'],          pad: ['LS ▼'], touch: ['▼'] },
  pop:    { kb: ['Space'],      pad: ['A'],    touch: ['Pop'] },
  grab:   { kb: ['Shift', 'J'], pad: ['LB'],    touch: ['Grab'] },
  flipF:  { kb: ['W'],          pad: ['LS ▲'], touch: ['▲'] },
  flipB:  { kb: ['S'],          pad: ['LS ▼'], touch: ['▼'] },
  butter: { kb: ['B'],          pad: ['B'],     touch: [] },
};
const TUT_BIND = { left: 'left', right: 'right', tuck: 'tuck', brake: 'brake', pop: 'pop', grab: 'grab1', flipF: 'tuck', flipB: 'brake', butter: 'butter' };
function tutLabels(action, dev) { // keyboard labels follow the player's key bindings from Settings
  const e = TUT_KEYS[action]; if (!e) return [];
  const codes = dev === 'kb' && TUT_BIND[action] && BIND[TUT_BIND[action]];
  if (codes && codes.length) return codes.slice(0, action === 'grab' ? 2 : 1).map(keyLabel);
  return e[dev] || e.kb;
}

// the practice slope: gentle fall line, four medium kickers and two boxes, nothing else. Not in ORDER, so it never shows on the menu.
RESORTS.practice = {
  ...RESORTS.cardrona, key: 'practice', code: 'P', name: 'Practice Slope', region: 'Learn to ride', tag: 'A gentle slope to learn every move', time: 'Bluebird midday',
  L: 800, slope: .12, W: 50, noise: .05, rocks: 14, medals: null, tutorial: true,
  features: [Kk(-130, 0, 'M'), Kk(-270, 0, 'M'), Rl(-400, 0, 'box', 14), Rl(-470, 0, 'box', 14), Kk(-560, 0, 'M'), Kk(-660, 0, 'M')],
};

const tut = { on: false, booting: false, idx: 0, st: {}, t: 0, lessonT: 0, flash: 0, note: '', noteT: 0, dev: 'kb', prevSel: 'cardrona', prevState: 'ground', lastCharge: 0, seenT: 0, seenB: 0, stuckT: 0, sig: '', padPoll: 0, lapEnd: false };
const tutAir = () => P.state === 'air' && P.air;
const tutTried = () => (tut.st.tried = tut.st.tried || 0);
// a lesson: start() resets tut.st; body() is the prompt (strings + {a: action}); update(dt, ev) returns true when done.
// spawn/limit: if the rider rolls past `limit` (z) on the ground, set them back at `spawn` in front of the feature.
const TUT_LESSONS = [
  { title: 'Carve', praise: 'Smooth turns.', hint: 'Hold the key a little longer, the board leans into the turn.',
    start() { tut.st = { l: 0, r: 0 }; },
    body: () => ['Hold ', { a: 'left' }, ' to turn left and ', { a: 'right' }, ' to turn right. Do both.'],
    chips: () => [{ t: 'Left', ok: tut.st.l >= .35 }, { t: 'Right', ok: tut.st.r >= .35 }],
    update(dt) { if (P.state === 'ground' && P.s > 2) { if (P.edge < -.5) tut.st.l += dt; if (P.edge > .5) tut.st.r += dt; } return tut.st.l >= .35 && tut.st.r >= .35; } },
  { title: 'Tuck & brake', praise: 'You can go fast and stop.', hint: 'Keep it held, tuck builds speed and brake skids you down.',
    start() { tut.st = { tuck: 0, brake: 0 }; },
    body: () => tut.st.tuck < 1.2 ? ['Hold ', { a: 'tuck' }, ' to tuck down and pick up speed.'] : ['Now hold ', { a: 'brake' }, ' to skid and slow down.'],
    chips: () => [{ t: 'Tuck', ok: tut.st.tuck >= 1.2 }, { t: 'Brake', ok: tut.st.brake >= .7 }],
    update(dt) {
      if (P.state !== 'ground') return false;
      if (tut.st.tuck < 1.2) { if (input.tuck) tut.st.tuck += dt; }
      else if (input.brake && P.skid > .3 && P.s > 1.5) tut.st.brake += dt;
      return tut.st.tuck >= 1.2 && tut.st.brake >= .7;
    } },
  { title: 'Pop', praise: 'Nice pop.', hint: 'Hold until the Pop bar is full, then let go.',
    start() { tut.st = { tries: 0 }; },
    body: () => ['Hold ', { a: 'pop' }, ' to load the Pop bar, then let go to jump. A full bar pops highest.'],
    chips: () => [{ t: 'Fill the bar and release', ok: false }],
    update(dt, ev) {
      if (ev.tookOff && P.air.popped) { if (tut.lastCharge >= .8) return true; tutNote('Hold a little longer, let the Pop bar fill before you let go.', 5); }
      return false;
    } },
  { title: 'Spin', praise: 'Spinning!', hint: 'Pop off the kicker, and hold the direction key before and after you leave the snow.', spawn: -70, limit: () => -175,
    start() { tut.st = {}; },
    body: () => ['Pop off the kicker, then hold ', { a: 'left' }, ' or ', { a: 'right' }, ' in the air to spin. Let go before you land.'],
    chips: () => [{ t: 'Spin 90° or more', ok: false }],
    update() { return !!tutAir() && Math.abs(P.air.yaw) > 1.4; } },
  { title: 'Grab', praise: 'Grabbed it.', hint: 'Hold the grab key for a moment while you are in the air.', spawn: -215, limit: () => -315,
    start() { tut.st = {}; },
    body: () => ['Pop, then hold ', { a: 'grab' }, ` in the air to grab your ${gear === 'ski' ? 'skis' : 'board'}. Hold it a moment for style.`],
    chips: () => [{ t: 'Hold a grab', ok: false }],
    update() { return !!tutAir() && !!input.grab && P.air.grabT > .35; } },
  { title: 'Land it clean', praise: 'Combo banked.', hint: 'Let go of the keys just before you touch down, the rider straightens up on their own.', spawn: -215, limit: () => tut.st.stage ? null : -330,
    start() { // the grab from the last lesson usually lands during the "done" pause: if its combo is still pending, carry on from there
      const last = run.tricks[run.tricks.length - 1];
      tut.st = { stage: run.combo.pts > 0 && P.state === 'ground' && last && last.q === 'clean' ? 1 : 0, score0: run.score };
    },
    body: () => tut.st.stage ? ['Clean! Keep riding on the snow. The combo meter counts down, then your points bank.'] : ['Land a trick clean: release the keys a moment before you touch down and land with the board pointing downhill.'],
    chips: () => [{ t: 'Land clean', ok: !!tut.st.stage }, { t: 'Bank the combo', ok: false }],
    update(dt, ev) {
      const s = tut.st;
      if (!s.stage) {
        for (const t of ev.tricks) { if (t.q === 'clean') s.stage = 1; else if (t.q === 'sketchy') tutNote('Sketchy landing. Let go of the keys earlier and land pointing downhill for a clean one.', 6); }
        if (ev.bails) s.stage = 0;
      } else if (run.score > s.score0) return true;
      else if (run.combo.pts <= 0 && P.state === 'ground') s.stage = 0; // the combo was lost: try again
      return false;
    } },
  { title: 'Slide a box', praise: 'Locked in.', hint: 'Ride straight at the box. Steer a little to line up, and keep your balance with the direction keys.', spawn: -340, limit: () => -500,
    start() { tut.st = {}; },
    body: () => ['Ride straight at the box and you will hop on. Stay balanced with ', { a: 'left' }, ' and ', { a: 'right' }, ', then ride off the end.'],
    chips: () => [{ t: 'Slide a box', ok: false }],
    update(dt) {
      // a soft magnet: when you are lined up roughly, ease you onto the box's centre line
      if (P.state === 'ground' && Math.abs(input.steer) < .1) for (const r of rails) { const d = P.z - r.sz; if (d > 8 && d < 42) { P.x += (r.sx - P.x) * Math.min(1, dt * 1.5); break; } }
      return P.state === 'rail' && P.rail.t > .6;
    } },
  { title: 'Flip', praise: 'Upside down!', hint: 'Pop off the kicker, then press the flip key once you are up. Let go before you land.', spawn: -500, limit: () => -605,
    start() { tut.st = {}; },
    body: () => ['Pop off the kicker, then hold ', { a: 'flipB' }, ' for a backflip or ', { a: 'flipF' }, ' for a front flip. Let go before you land.'],
    chips: () => [{ t: 'Go upside down', ok: false }],
    update() { return !!tutAir() && (P.air.inv > 0 || P.air.inverted); } },
  { title: 'Butter', praise: 'Buttery.', hint: 'You need some speed on flat snow. Hold the butter key, then steer to pivot.',
    skipIf: () => tut.dev === 'touch',
    start() { tut.st = {}; },
    body: () => ['On flat snow, hold ', { a: 'butter' }, ' to press the nose and pivot. Add ', { a: 'left' }, ' or ', { a: 'right' }, ' to spin it round.'],
    chips: () => [{ t: 'Hold a butter', ok: false }],
    update() { return P.state === 'ground' && !!P.butter && P.butter.t > .6; } },
];
const TUT_N = TUT_LESSONS.length + 1; // the last step is the "You're ready" card

function tutSaved() { try { const v = JSON.parse(store.get(TUT_KEY) || 'null'); return v && typeof v === 'object' ? v : null; } catch (e) { return null; } }
function tutSave(skipped) { const prev = tutSaved(); if (skipped && prev) return; /* never turn a finished tutorial back into a skipped one */ store.set(TUT_KEY, JSON.stringify({ v: 1, done: true, skipped: !!skipped, at: Date.now() })); }

function tutGlyphs(action) {
  const f = document.createDocumentFragment();
  tutLabels(action, tut.dev).forEach((l, i) => {
    if (i) { const o = document.createElement('span'); o.className = 'tg-or'; o.textContent = '/'; f.append(o); }
    const el = document.createElement(tut.dev === 'pad' ? 'span' : 'kbd');
    el.className = 'tg' + (tut.dev === 'pad' ? ' pad' + (/^[ABXY]$/.test(l) ? ' p-' + l : '') : '');
    el.textContent = l; f.append(el);
  });
  return f;
}
function tutNote(text, secs) { tut.note = text; tut.noteT = secs; tut.sig = ''; }
function tutRender() {
  const L = TUT_LESSONS[tut.idx]; if (!L) return;
  const ok = tut.flash > 0, parts = L.body(), chips = L.chips ? L.chips() : [];
  const hint = tut.noteT > 0 ? tut.note : tut.lessonT > 22 ? L.hint : '';
  const sig = [tut.idx, ok, tut.dev, hint, gear, chips.map(c => c.ok ? 1 : 0).join(''), parts.map(p => typeof p === 'string' ? p : p.a).join('|')].join('~');
  if (sig === tut.sig) return; tut.sig = sig;
  $('tut').classList.toggle('ok', ok);
  $('tutN').textContent = ok ? `Lesson ${tut.idx + 1} / ${TUT_N} · done` : `Lesson ${tut.idx + 1} / ${TUT_N}`;
  const dots = $('tutDots'); dots.innerHTML = '';
  for (let i = 0; i < TUT_N; i++) { const d = document.createElement('i'); d.className = i < tut.idx || (ok && i === tut.idx) ? 'done' : i === tut.idx ? 'now' : ''; dots.append(d); }
  $('tutTitle').textContent = ok ? '✓ ' + L.praise : L.title;
  const body = $('tutBody'); body.innerHTML = '';
  if (ok) body.textContent = 'Next lesson in a moment…';
  else for (const p of parts) body.append(typeof p === 'string' ? document.createTextNode(p) : tutGlyphs(p.a));
  const ch = $('tutChips'); ch.innerHTML = '';
  if (!ok) for (const c of chips) { const s = document.createElement('span'); if (c.ok) s.className = 'ok'; s.textContent = (c.ok ? '✓ ' : '') + c.t; ch.append(s); }
  $('tutHint').textContent = ok ? '' : hint;
}

function tutPlace(z, note) { // put the rider back on the centre line, a little way up the hill, riding at an easy speed
  Object.assign(P, { x: 0, z, th: 0, hv: 0, edge: 0, lean: 0, s: 7, vx: 0, vy: 0, vz: 0, vyPrev: 0, state: 'ground', sw: false, air: null, rail: null, butter: null, bailT: 0, charge: 0, windup: 0, oob: null, bounce: 0, bounceV: 0, sketchT: 0 });
  P.q.identity(); P.w.set(0, 0, 0); P.y = H(0, z); keys.clear(); jumpReleased = false; prevJump = false;
  $('fade').style.opacity = '0'; trails.cut();
  cam.pos.set(0, 0, 0); cam.look.set(P.x, P.y, P.z - 6); cam.dir.set(0, 0, -1);
  if (note) tutNote(note, 5);
}
function tutStartLesson(i) {
  tut.idx = i; tut.lessonT = 0; tut.flash = 0; tut.bailsInLesson = 0; tut.note = ''; tut.noteT = 0; tut.sig = ''; tut.stuckT = 0;
  const L = TUT_LESSONS[i];
  if (!L) return tutFinish();
  L.start();
  if (L.skipIf && L.skipIf()) return tutNextLesson();
  const lim = L.limit && L.limit();
  if (lim != null && P.z < lim && P.state === 'ground') tutPlace(L.spawn, 'Lining you up with the next feature.');
  tutRender();
}
function tutNextLesson() { tutStartLesson(tut.idx + 1); }
function tutBail() {
  const L = TUT_LESSONS[tut.idx];
  tutNote(tut.bailsInLesson > 1 ? 'Easy does it. ' + L.hint : 'No worries, everyone bails. Let go of the keys a moment before you land, and try again.', 7);
}

function tutDevice() {
  if (isTouch && tut.dev === 'kb' && !tut.sawKey) tut.dev = 'touch';
  let pad = false;
  const gps = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const g of gps) if (g && g.connected) { pad = true; if (g.buttons.some(b => b.pressed) || g.axes.some(a => Math.abs(a) > .5)) tut.padUsed = true; }
  tut.padHere = pad;
  const want = pad && (tut.padUsed || !tut.sawKey) ? 'pad' : tut.sawKey || !isTouch ? 'kb' : 'touch';
  if (want !== tut.dev) { tut.dev = want; tut.sig = ''; }
}
window.addEventListener('keydown', e => { if ((CODEMAP.get(normCode(e.code)) || []).some(x => HELD_ACTIONS.has(x))) { tut.sawKey = true; tut.padUsed = false; } });

function tutTick(dt) {
  if (!tut.on || mode !== 'play') return;
  tut.t += dt; tut.lessonT += dt;
  if (tut.noteT > 0) { tut.noteT -= dt; if (tut.noteT <= 0) { tut.note = ''; tut.sig = ''; } }
  if (!(tut.padPoll++ % 20)) tutDevice();
  const L = TUT_LESSONS[tut.idx], lim = L && L.limit ? L.limit() : null;
  // keep the rider on the slope: never out of bounds, never off the end, never stuck
  if (P.oob != null) { P.oob = null; run.outOfBounds = false; tutPlace(P.z, 'Back onto the slope.'); }
  else if (P.state === 'ground' && Math.abs(P.x) > W / 2 - 4) tutPlace(P.z, 'Back to the middle of the slope.');
  else if (P.z < finishZ + 40 && (P.state === 'ground' || P.z < finishZ + 15)) tutPlace(L && L.spawn != null ? L.spawn : -2, 'Back to the top of the slope.');
  else if (L && lim != null && P.z < lim && P.state === 'ground' && !tut.flash) tutPlace(L.spawn, 'Back up the hill, line it up and try again.');
  if (P.state === 'ground' && P.s < .8 && !input.brake && !P.butter) { tut.stuckT += dt; if (tut.stuckT > 2) { tut.stuckT = 0; tutPlace(P.z, 'Back up to speed.'); } } else tut.stuckT = 0;
  const ev = { tricks: run.tricks.slice(tut.seenT), bails: run.bails - tut.seenB, tookOff: tut.prevState === 'ground' && P.state === 'air' };
  tut.seenT = run.tricks.length; tut.seenB = run.bails;
  if (ev.bails > 0) { tut.bailsInLesson = (tut.bailsInLesson || 0) + 1; tutBail(); }
  if (tut.flash > 0) { tut.flash -= dt; if (tut.flash <= 0) tutNextLesson(); }
  else if (L && L.update(dt, ev)) { tut.flash = 1.4; tut.sig = ''; tut.bailsInLesson = 0; }
  tut.prevState = P.state; if (P.state === 'ground') tut.lastCharge = P.charge;
  if (tut.on) tutRender();
}

function tutStart() {
  if (tut.on) return;
  tut.prevSel = selected; tut.on = true; tut.booting = true; tut.padUsed = false; tut.sawKey = false;
  $('tutOffer').hidden = true; $('tutDone').hidden = true;
  challenge = null; selected = 'practice';
  startRun();
  tut.booting = false;
  tut.t = 0; tut.seenT = 0; tut.seenB = 0; tut.prevState = 'ground'; tut.lastCharge = 0; tut.padPoll = 0; tut.bailsInLesson = 0;
  P.s = 6; tutDevice();
  $('tut').hidden = false; $('hudResort').textContent = 'Practice Slope';
  tutStartLesson(0);
}
function tutRestart() { // R / Restart while in the tutorial: back to the top of the current lesson's spot
  const L = TUT_LESSONS[tut.idx];
  if (mode === 'paused') togglePause();
  tutPlace(L && L.spawn != null ? L.spawn : -2, 'Back to the start of this lesson.');
}
function tutStop() { // leave tutorial mode (menu, skip, or finishing) and put the menu's selection back
  if (!tut.on) return;
  tut.on = false; $('tut').hidden = true; $('tutDone').hidden = true; selected = tut.prevSel;
}
function tutFinish() {
  tutSave(false); tut.idx = TUT_LESSONS.length; $('tut').hidden = true; $('hud').hidden = true; $('touch').hidden = true;
  mode = 'tutdone'; keys.clear(); $('tutDone').hidden = false; $('tutDoneLap').focus();
}
function tutSkip() { tutSave(true); tutStop(); goMenu(); }

$('tutBtn').addEventListener('click', () => { Sfx.init(); tutStart(); });
$('tutSkip').addEventListener('click', tutSkip);
$('tutDoneLap').addEventListener('click', () => { tutStop(); selected = ORDER[0]; startRun(); });
$('tutDoneMenu').addEventListener('click', () => { tutStop(); goMenu(); });
$('tutOfferGo').addEventListener('click', () => { Sfx.init(); tutStart(); });
$('tutOfferNo').addEventListener('click', () => { tutSave(true); $('tutOffer').hidden = true; });
function tutOffer() { if (!tutSaved()) { $('tutOffer').hidden = false; $('tutOfferGo').focus(); } }

