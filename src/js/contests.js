// Contests: Big Air and Halfpipe against a seeded field of fictional rivals.
'use strict';
/* ============================================================
   Contests. Two competition modes on purpose-built courses (not in ORDER, so never on the park-laps menu):
     Big Air  - one huge kicker, 3 jumps, each scored 0-100 by a five-judge panel; the best 2 different tricks count.
     Halfpipe - a superpipe, 2 runs of 6 hits, each run scored 0-100 for amplitude, difficulty, variety and execution.
   Seven made-up rivals have seeded scores that scale with the field (Local, National, World Cup). Results pay career XP,
   unlock a few achievements and keep personal bests under one versioned key, slpl-contests-v1.
   Engine touch points are small calls: contestTick() in frameStep, contestTrick() in achTrick, contestEndRun() in endRun,
   contestRestart() at the top of startRun(), contestStop() at the top of goMenu(). The rest lives here.
   ============================================================ */
const CONTEST_KEY = 'slpl-contests-v1';
const CT_LEVELS = ['Local', 'National', 'World Cup'];
const CT_DEFS = {
  bigair: { id: 'bigair', name: 'Big Air', attempts: 3, unit: 'Jump', max: 200, resort: 'bigair', where: 'Floodlit mega kicker · 3 jumps · best 2 count', mean: [56, 70, 82], fall: [.2, .12, .07], start: 12 },
  halfpipe: { id: 'halfpipe', name: 'Halfpipe', attempts: 2, unit: 'Run', max: 100, resort: 'superpipe', where: 'Superpipe · 2 runs of 6 hits · best run counts', mean: [50, 66, 80], fall: [.22, .14, .08], start: 9 },
};
const CT_HITS = 6;
// fictional riders, nobody real: skill 0..1 is a fixed trait, the rest of a score comes from the seeded event
const CT_RIVALS = [
  { n: 'Hana Redtussock', sk: .95 }, { n: 'Zeke Alpenglow', sk: .8 }, { n: 'Ngaio Stormfield', sk: .65 }, { n: 'Pip Cardrock', sk: .5 },
  { n: 'Jonty Blackbeech', sk: .38 }, { n: 'Maddie Kōwhai', sk: .25 }, { n: 'Frosty Fenwick', sk: .1 },
];

// the courses: a steep short in-run to one huge kicker, and a superpipe
RESORTS.bigair = {
  ...RESORTS.cardrona, key: 'bigair', code: 'B', name: 'Big Air Arena', region: 'Contest', tag: 'One huge kicker', time: 'Bluebird midday',
  L: 380, slope: .3, W: 80, noise: .04, rocks: 10, medals: null, contest: true,
  features: [{ t: 'kick', z: -140, x: 0, size: 'XL', H: 4.6, Lr: 14, T: 16, Ll: 52, w: 18, lipDrop: .3, ramp: 'para', taper: 2, style: 'park' }],
};
RESORTS.superpipe = {
  ...RESORTS.cardrona, key: 'superpipe', code: 'H', name: 'Superpipe', region: 'Contest', tag: 'A floodlit superpipe', time: 'Bluebird midday',
  L: 410, slope: .22, W: 70, noise: .03, rocks: 10, medals: null, contest: true,
  features: [{ ...Pipe(-60, 320, 9, 5), vmax: 11 }], // vmax: a faster pipe for bigger airs than the freeroam ones
};

const contest = { on: false, booting: false, id: null, level: 0, phase: 'idle', att: 0, results: [], prevSel: 'cardrona', t: 0 };
const ctDef = () => CT_DEFS[contest.id];

/* ----- saved personal bests ----- */
const ctNums = (a, n = 3) => Array.from({ length: n }, (_, i) => Number.isFinite(a && a[i]) && a[i] >= 0 ? a[i] : 0);
function ctLoad() {
  const d = store.json(CONTEST_KEY, {}), out = { v: 1, lv: Number.isInteger(d.lv) && d.lv >= 0 && d.lv < 3 ? d.lv : 0 };
  for (const id of Object.keys(CT_DEFS)) { // best total, best placement (1 = gold, 0 = none), times entered, and the best single judged score, per field
    const e = isObj(d[id]) ? d[id] : {};
    out[id] = { best: ctNums(e.best), place: ctNums(e.place), plays: ctNums(e.plays), top: ctNums(e.top) };
  }
  return out;
}
let ctData = ctLoad();
const ctSave = () => store.set(CONTEST_KEY, JSON.stringify(ctData));

/* ----- judging ----- */
const ctSig = t => { const i = t.info || {}, c = t.cats || []; return [i.spinDeg || 0, i.inv || 0, i.off ? 1 : 0, i.kind || '', i.sw ? 1 : 0, c.includes('spinR') ? 'R' : c.includes('spinL') ? 'L' : ''].join('.'); }; // grabs don't make a new trick
const ctRound = (v, p = 10) => Math.round(v * p) / p;
function ctJudgeJump(j, seed) { // -> parts out of 40 / 15 / 25 / 20, five judges, and the panel score
  const i = j.info, fall = j.q === 'bail' || j.q === 'missed';
  const diff = Math.min(40, (i.spinDeg || 0) / 1440 * 24 + (i.inv || 0) * 6 + (i.off ? 4 : 0) + (i.sw ? 2 : 0));
  const gr = (i.grabs || []).length, style = Math.min(15, (gr ? 6 : 0) + (i.tweak ? 5 : 0) + (gr > 1 ? 2 : 0) + (gr && (i.grabs || []).some(g => GRAB_BONUS[g]) ? 2 : 0));
  const land = j.q === 'clean' ? 25 : j.q === 'sketchy' ? 13 : 0;
  const amp = 12 * clamp(((i.air || j.airT || 0) - 1.2) / 2.4, 0, 1) + 8 * clamp((j.peak || 0) / 16, 0, 1);
  let base = diff + style + land + amp;
  if (fall) base = j.q === 'missed' ? 0 : Math.min(30, (diff + amp) * .4); // a fall is judged on what was attempted
  const r = rng(seed), judges = Array.from({ length: 5 }, () => clamp(ctRound(base + (r() - .5) * 5, 2), 0, 100));
  const s = judges.slice().sort((a, b) => a - b), score = ctRound((s[1] + s[2] + s[3]) / 3);
  return { parts: [['Difficulty', diff, 40], ['Style', style, 15], ['Landing', land, 25], ['Amplitude', amp, 20]], judges, drop: [s[0], s[4]], score };
}
const ctHitDiff = h => { const i = h.info; return (i.spinDeg || 0) / 360 * 2.5 + (i.inv || 0) * 3 + (i.off ? 1.5 : 0) + ((i.grabs || []).length ? 1 : 0) + (i.tweak ? 1 : 0) + (i.sw ? .5 : 0); };
function ctJudgeRun(hits) { // hits: every attempted hit, landed or not; missing hits (of 6) score nothing
  const ok = hits.filter(h => h.q !== 'bail'), n = CT_HITS;
  const amplitude = 30 * ok.reduce((a, h) => a + clamp(h.amp / 4, 0, 1), 0) / n;
  const difficulty = 30 * ok.reduce((a, h) => a + clamp(ctHitDiff(h) / 8, 0, 1), 0) / n;
  const sigs = new Set(ok.map(h => h.sig)), grabs = new Set(ok.flatMap(h => h.info.grabs || [])), dirs = new Set(ok.map(h => h.sig.split('.')[5]).filter(Boolean));
  const variety = 20 * clamp((sigs.size + grabs.size * .5 + (dirs.size > 1 ? 1 : 0)) / 7, 0, 1);
  const execution = 20 * hits.reduce((a, h) => a + (h.q === 'clean' ? 1 : h.q === 'sketchy' ? .55 : 0), 0) / n;
  const score = ctRound(amplitude + difficulty + variety + execution);
  return { parts: [['Amplitude', amplitude, 30], ['Difficulty', difficulty, 30], ['Variety', variety, 20], ['Execution', execution, 20]], score };
}
function ctBigTotal(jumps) { // best 2 of the landed jumps, and only one per distinct trick
  const best = new Map();
  for (const j of jumps) if (j && j.q !== 'bail' && j.q !== 'missed' && (!best.has(j.sig) || best.get(j.sig).score < j.score)) best.set(j.sig, j);
  const top = [...best.values()].sort((a, b) => b.score - a.score).slice(0, 2);
  return { total: ctRound(top.reduce((a, j) => a + j.score, 0)), counted: new Set(top) };
}
const ctPlayerTotal = () => contest.id === 'bigair' ? ctBigTotal(contest.results).total : ctRound(Math.max(0, ...contest.results.map(r => r.score)));

/* ----- the field ----- */
function ctField(id, lv, seed) { // seeded: the same event number always gives the same field
  const d = CT_DEFS[id];
  return CT_RIVALS.map((rv, i) => {
    const r = rng(seed * 7919 + i * 104729 + lv * 31 + 17);
    const scores = Array.from({ length: d.attempts }, () => r() < d.fall[lv] * (1.3 - rv.sk) ? ctRound(6 + r() * 22) : ctRound(clamp(d.mean[lv] + (rv.sk - .5) * 18 + (r() - .5) * 16, 18, 99)));
    const total = id === 'bigair' ? ctRound(scores.slice().sort((a, b) => b - a).slice(0, 2).reduce((a, b) => a + b, 0)) : Math.max(...scores);
    return { name: rv.n, scores, total };
  });
}
const ctSeed = (id, lv) => ((id === 'bigair' ? 11 : 23) * 131 + lv * 977 + ctData[id].plays[lv] * 7919) >>> 0;

/* ----- running a contest ----- */
function ctBegin(id, lv) { // called from the menu
  if (contest.on) contestStop();
  Object.assign(contest, { on: true, booting: true, id, level: lv, results: [], att: 0, prevSel: selected, phase: 'riding', t: 0 });
  challenge = null; selected = CT_DEFS[id].resort; $('contestRes').hidden = true;
  startRun(); contest.booting = false;
  ctAttempt();
}
function ctAttempt() { // put the rider at the top for jump / run number contest.att
  const c = contest, d = ctDef();
  if (replay) { const rs = replay.restore; replay = null; if (rs) rebuildRider(); }
  $('replayBar').hidden = true; $('contestCard').hidden = true; $('results').hidden = true; $('pause').hidden = true;
  keys.clear(); prevJump = false; jumpReleased = false;
  if (R.key !== d.resort) buildWorld(d.resort);
  resetPlayer(); newRun(); recStart(); P.s = d.start; P.y = H(P.x, P.z);
  $('fade').style.opacity = '0'; cam.pos.set(0, 0, 0); cam.look.set(P.x, P.y, P.z - 6); cam.dir.set(0, 0, -1);
  Object.assign(c, { phase: 'riding', prev: 'ground', jump: null, hit: null, hits: [], settle: 0, lastTrick: null, bestAmp: 0, t: 0 });
  mode = 'play'; $('hud').hidden = false; $('touch').hidden = !isTouch; $('menu').hidden = true;
  $('hudResort').textContent = `${d.name} · ${CT_LEVELS[c.level]}`; $('vsline').hidden = true; $('trick').innerHTML = ''; hudReset();
  showTrick(`${d.unit} ${c.att + 1} of ${d.attempts}`, c.id === 'bigair' ? 'Hit the kicker and send it' : `${CT_HITS} hits down the pipe`, 'combo');
  canvas.focus({ preventScroll: true });
}
function contestRestart() { if (contest.on) ctBegin(contest.id, contest.level); } // R / Restart: the whole contest again
function contestStop() {
  if (!contest.on) return;
  contest.on = false; contest.phase = 'idle'; contest.booting = false; selected = RESORTS[contest.prevSel] ? contest.prevSel : ORDER[0];
  $('contestHud').hidden = true; $('contestCard').hidden = true; $('contestRes').hidden = true; renderContests();
}
function contestTrick(t, q) { if (contest.on && contest.phase === 'riding') contest.lastTrick = { t, q }; }
function contestEndRun() { // endRun() fired mid-attempt: the finish line or the trees. Judge what happened and carry on.
  const c = contest; if (c.phase !== 'riding') return true;
  if (c.id === 'halfpipe') ctRunDone(); else ctJumpDone(c.jump && c.jump.done ? c.jump : null);
  return true;
}
const ctSpinOf = a => Math.abs(a.yaw) / Math.PI * 180;
function ctLipHeight() { // metres above the coping line of the pipe; negative while below it
  const k = pipes[0], l = (P.x - k.sx) * k.rx + (P.z - k.sz) * k.rz;
  return P.y - H(P.x - k.rx * l, P.z - k.rz * l) - k.r;
}
function ctPipeCtx() { const k = pipes[0]; if (!k) return false; const dx = P.x - k.sx, dz = P.z - k.sz, d = dx * k.fx + dz * k.fz, l = dx * k.rx + dz * k.rz; return d > 2 && d < k.len + 6 && Math.abs(l) < k.flatW / 2 + k.r + 2; }
function contestTick(dt) {
  const c = contest;
  if (mode === 'replay') { if (replay && !replay.playing && replay.t >= replay.end) { c.loopT = (c.loopT || 0) + dt; if (c.loopT > 1) { c.loopT = 0; replay.t = 0; replay.playing = true; } } return; }
  if (mode !== 'play' || c.phase !== 'riding') return;
  c.t += dt;
  const st = P.state, was = c.prev; c.prev = st;
  if (c.settle > 0) { c.settle -= dt; if (c.settle <= 0) { c.settle = 0; c.id === 'bigair' ? ctJumpDone(c.jump) : ctRunDone(); } }
  else if (c.id === 'bigair') ctTickBig(dt, st, was); else ctTickPipe(dt, st, was);
  ctHud();
}
function ctTickBig(dt, st, was) {
  const c = contest, K = kicks[0];
  if (!c.jump && was !== 'air' && st === 'air' && K && P.z < K.sz - K.Lr * .6) { c.jump = { air: P.air, peak: 0, airT: 0, done: false }; c.lastTrick = null; }
  const j = c.jump; if (!j || j.done) return;
  if (st === 'air') { j.air = P.air || j.air; j.airT += dt; j.peak = Math.max(j.peak, P.y - H(P.x, P.z)); return; }
  if (was !== 'air') return;
  j.done = true; // landed or fell: let the rider settle for a moment, then judge
  const lt = c.lastTrick, tr = lt ? lt.t : airTrick(j.air);
  j.trick = tr; j.q = st === 'bail' ? 'bail' : lt ? lt.q : P.sketchT > 0 ? 'sketchy' : 'clean'; c.settle = 1.3;
}
function ctJumpDone(j) { // j: a finished jump, or null if the rider never left the kicker
  const c = contest, d = ctDef();
  let rec;
  if (!j) rec = { name: 'No jump', q: 'missed', info: {}, airT: 0, peak: 0, sig: 'none', pts: 0 };
  else {
    const t = j.trick;
    rec = { name: t.name, q: j.q, info: t.info || {}, airT: j.airT, peak: j.peak, sig: ctSig(t), pts: run.tricks.reduce((a, x) => a + x.pts, 0) };
  }
  const jd = ctJudgeJump(rec, c.att * 977 + c.level * 31 + rec.sig.length * 7 + Math.round(rec.airT * 10));
  Object.assign(rec, jd); c.results[c.att] = rec;
  if (rec.q !== 'bail' && rec.q !== 'missed' && (rec.info.spinDeg || 0) >= 1440) unlock('ct_1440');
  if (rec.score >= 90) unlock('ct_judges');
  ctCard();
}
function ctTickPipe(dt, st, was) {
  const c = contest, k = pipes[0];
  if (!c.hit && was !== 'air' && st === 'air' && ctPipeCtx()) { c.hit = { air: P.air, peak: 0, airT: 0 }; c.lastTrick = null; }
  const h = c.hit;
  if (h) {
    if (st === 'air') { h.air = P.air || h.air; h.airT += dt; h.peak = Math.max(h.peak, ctLipHeight()); c.bestAmp = Math.max(c.bestAmp, h.peak); }
    else if (was === 'air') { // back on the snow, or down hard
      c.hit = null;
      if (h.peak >= .25) { // only airs that clear the coping count as hits
        const lt = c.lastTrick, tr = lt ? lt.t : airTrick(h.air), q = st === 'bail' ? 'bail' : lt ? lt.q : P.sketchT > 0 ? 'sketchy' : 'clean';
        c.hits.push({ name: tr.name, info: tr.info || {}, q, amp: h.peak, sig: ctSig(tr) });
        if (q !== 'bail') Sfx.chime(true, c.hits.length);
        if (c.hits.length >= CT_HITS) c.settle = 1.4;
      }
    }
  }
  if (!c.settle && k) { const d = (P.x - k.sx) * k.fx + (P.z - k.sz) * k.fz; if (d > k.len - 5 && st !== 'air') c.settle = 1; } // out the bottom of the pipe
}
function ctRunDone() {
  const c = contest, rj = ctJudgeRun(c.hits), rec = { hits: c.hits.slice(), amp: c.bestAmp, ...rj };
  c.results[c.att] = rec;
  if (rec.score >= 90) unlock('ct_judges');
  ctCard();
}

/* ----- the judges' card between attempts ----- */
function ctCard() {
  const c = contest, d = ctDef(), r = c.results[c.att], last = c.att >= d.attempts - 1;
  c.phase = 'card'; c.loopT = 0; $('contestHud').hidden = true;
  const frames = rec && rec.frames.length >= 10 ? rec.frames : null;
  if (frames) { // watch the whole attempt back from the chase camera
    const t0 = frames[0][0];
    lastReplay = { frames: frames.map(f => { const g = f.slice(); g[0] = Math.round((f[0] - t0) * 1000) / 1000; return g; }), gear: rec.gear, kit: rec.kit, style: rec.style, resort: rec.resort, score: 0 };
    startReplay(); $('replayBar').hidden = true;
  } else mode = 'contest';
  $('hud').hidden = true; $('touch').hidden = true;
  $('ctCardEye').textContent = `${d.name} · ${CT_LEVELS[c.level]} · ${d.unit} ${c.att + 1} of ${d.attempts}`;
  const big = c.id === 'bigair';
  $('ctCardT').textContent = big ? r.name : r.hits.length ? `${r.hits.filter(h => h.q !== 'bail').length} hits landed` : 'No hits';
  $('ctCardScore').textContent = r.score.toFixed(1); $('ctCardOf').textContent = '/ 100 ' + (big ? 'from the judges' : 'run score');
  const jb = $('ctJudges'); jb.innerHTML = '';
  if (big) { let dropped = r.drop.slice(); r.judges.forEach(v => { const s = document.createElement('span'); s.setAttribute('role', 'listitem'); s.textContent = v.toFixed(1); const i = dropped.indexOf(v); if (i >= 0) { dropped.splice(i, 1); s.className = 'drop'; } jb.append(s); }); }
  else r.hits.slice(0, CT_HITS).forEach(h => { const s = document.createElement('span'); s.setAttribute('role', 'listitem'); s.textContent = h.q === 'bail' ? 'Fall' : h.amp.toFixed(1) + ' m'; if (h.q === 'bail') s.className = 'drop'; jb.append(s); });
  jb.hidden = !jb.children.length;
  const ul = $('ctParts'); ul.innerHTML = '';
  for (const [n, v, mx] of r.parts) {
    const li = document.createElement('li'), a = document.createElement('span'), bar = document.createElement('i'), f = document.createElement('b'), e = document.createElement('em');
    a.textContent = n; f.style.width = clamp(v / mx, 0, 1) * 100 + '%'; bar.append(f); e.textContent = `${v.toFixed(1)} / ${mx}`; li.append(a, bar, e); ul.append(li);
  }
  let note;
  if (big) {
    const q = r.q === 'bail' ? 'You fell, so the judges marked the attempt.' : r.q === 'missed' ? 'No jump taken.' : r.q === 'sketchy' ? 'A sketchy landing cost points.' : 'Clean landing.';
    const same = c.results.slice(0, c.att).find(o => o && o.sig === r.sig && o.q !== 'bail' && o.q !== 'missed');
    note = `${q} Trick score ${fmt(r.pts || 0)}, ${r.airT.toFixed(1)} s of air, ${r.peak.toFixed(1)} m high.` + (same ? ' Same trick as an earlier jump: only the better one counts.' : '') + ` Counting so far: ${ctBigTotal(c.results).total.toFixed(1)} / 200.`;
  } else note = `Highest air ${r.amp.toFixed(1)} m above the coping.` + (c.att ? ` Best run so far ${Math.max(...c.results.map(o => o.score)).toFixed(1)}.` : '');
  $('ctCardNote').textContent = note;
  $('ctNext').textContent = last ? 'Final standings' : `Next ${d.unit.toLowerCase()}`;
  $('contestCard').hidden = false; $('ctNext').focus();
  Sfx.chime(true, Math.round(r.score / 20));
}
$('ctAgain').addEventListener('click', () => { if (replay) { replay.t = 0; replay.playing = true; replay.snap = true; } });
$('ctNext').addEventListener('click', () => {
  const c = contest; if (!c.on || c.phase !== 'card') return;
  if (c.att >= ctDef().attempts - 1) ctFinish(); else { c.att++; ctAttempt(); }
});

/* ----- final standings ----- */
function ctFinish() {
  const c = contest, d = ctDef(), lv = c.level, data = ctData[c.id];
  const field = ctField(c.id, lv, ctSeed(c.id, lv)), you = { name: $('tagInput').value ? cleanTag($('tagInput').value) : 'YOU', scores: c.results.map(r => r.score), total: ctPlayerTotal(), you: true };
  const rows = [...field, you].sort((a, b) => b.total - a.total || (a.you ? 1 : 0) - (b.you ? 1 : 0)); // ties go to the rival
  const place = rows.indexOf(you) + 1, md = place <= 3 ? place - 1 : -1;
  const prevPlace = data.place[lv], prevBest = data.best[lv], better = md >= 0 && (!prevPlace || place < prevPlace);
  const top = Math.max(...c.results.map(r => r.score));
  data.plays[lv]++; data.best[lv] = Math.max(prevBest, you.total); data.top[lv] = Math.max(data.top[lv], top);
  if (md >= 0 && better) data.place[lv] = place;
  ctData.lv = lv; ctSave();
  const notes = [];
  if (you.total > prevBest && prevBest) notes.push(`New personal best: ${you.total.toFixed(1)} (was ${prevBest.toFixed(1)}).`);
  else if (!prevBest) notes.push(`First ${d.name} result logged: ${you.total.toFixed(1)}.`);
  if (md >= 0) unlock('ct_podium'); if (place === 1 && lv === 2) unlock('ct_wc_gold');
  // career XP: a little for entering, more for beating your best finish at this field strength
  const xp = ctAward(20 + (better ? [300, 200, 120][md] * (1 + lv * .5) : 0));
  if (xp) notes.push(`+${fmt(xp.xp)} career XP` + (xp.lvl > xp.lvBefore ? ` · level up to ${xp.lvl}!` : '') + (xp.kits.length ? ` · new kit: ${xp.kits.map(r => KITS[r.kit].name).join(', ')}` : ''));
  $('ctResEye').textContent = `${d.name} · ${CT_LEVELS[lv]} field`; $('ctResT').textContent = 'Final standings';
  const m = $('ctResMedal'); m.textContent = md >= 0 ? `${MEDAL[2 - md][0]} medal · ${place}${['st', 'nd', 'rd'][md]}` : `${place}th of ${rows.length}`; m.style.color = md >= 0 ? MEDAL[2 - md][1] : '';
  $('ctColDetail').textContent = c.id === 'bigair' ? 'Jumps' : 'Runs';
  const tb = $('ctRows'); tb.innerHTML = '';
  rows.forEach((r, i) => {
    const tr = document.createElement('tr'); if (r.you) tr.className = 'you';
    const a = document.createElement('td'), p = document.createElement('span'); p.className = 'ct-pos' + (i < 3 ? ' m' + i : ''); p.textContent = i + 1; a.append(p);
    const n = document.createElement('td'); n.textContent = r.you ? `${r.name} (you)` : r.name;
    const s = document.createElement('td'); s.className = 'det'; s.textContent = r.scores.map(v => v.toFixed(1)).join(' · ');
    const t = document.createElement('td'); t.textContent = r.total.toFixed(1);
    tr.append(a, n, s, t); tb.append(tr);
  });
  const nl = $('ctResNotes'); nl.innerHTML = ''; notes.forEach(t => { const li = document.createElement('li'); li.textContent = t; nl.append(li); });
  c.phase = 'results'; c.standings = rows; c.place = place;
  if (replay) { const rs = replay.restore; replay = null; if (rs) rebuildRider(); }
  $('replayBar').hidden = true; $('contestCard').hidden = true; mode = 'contest'; $('contestRes').hidden = false;
  if (md >= 0) Sfx.medal(2 - md);
  $('ctResAgain').focus(); renderContests();
}
function ctAward(xp) { // career.js owns XP and kit rewards; this only adds to it
  if (typeof career === 'undefined' || !career.data) return null;
  const lvBefore = careerLevel(); career.data.xp += Math.round(xp); careerSave();
  const kits = careerSyncRewards(); renderCareer();
  return { xp: Math.round(xp), lvBefore, lvl: careerLevel(), kits };
}
$('ctResAgain').addEventListener('click', () => { if (contest.on) ctBegin(contest.id, contest.level); });
$('ctResMenu').addEventListener('click', () => { goMenu(); showTab('contests'); });

/* ----- HUD ----- */
function ctHud() {
  const c = contest, d = ctDef(), el = $('contestHud'); if (el.hidden) el.hidden = false;
  setText('ctHudTitle', `${d.name} · ${CT_LEVELS[c.level]}`);
  if (c.id === 'bigair') {
    const j = c.jump, air = P.state === 'air' && j && !j.done;
    setText('ctHudL1', `Jump ${c.att + 1} / ${d.attempts}`);
    setText('ctHudL2', air ? `Air ${j.airT.toFixed(1)} s · ${j.peak.toFixed(1)} m high` : j && j.done ? (j.q === 'bail' ? 'Fall' : 'Landed') : c.att ? `Counting: ${ctBigTotal(c.results).total.toFixed(1)} / 200` : 'Best 2 different tricks count');
  } else {
    const h = c.hit, hits = c.hits.length;
    setText('ctHudL1', `Run ${c.att + 1} / ${d.attempts} · Hit ${Math.min(hits + (h ? 1 : 0), CT_HITS)} / ${CT_HITS}`);
    setText('ctHudL2', `Above the lip ${(h ? Math.max(0, h.peak) : 0).toFixed(1)} m · Best ${c.bestAmp.toFixed(1)} m`);
  }
}

/* ----- achievements ----- */
ACH_LIST.push(
  ['ct_podium', 'On the Podium', 'Finish in the top three of a Big Air or Halfpipe contest'],
  ['ct_wc_gold', 'World Cup Gold', 'Win a contest in the World Cup field'],
  ['ct_1440', 'Fourteen-Forty', 'Land a 1440 or bigger in a Big Air contest'],
  ['ct_judges', "Judges' Favourite", 'Score 90 or more from the judges'],
);

/* ----- menu ----- */
function renderContests() {
  const seg = $('ctLevels'); seg.innerHTML = '';
  CT_LEVELS.forEach((n, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = n; b.setAttribute('aria-pressed', i === ctData.lv ? 'true' : 'false');
    b.addEventListener('click', () => { ctData.lv = i; ctSave(); renderContests(); }); seg.append(b);
  });
  const el = $('ctList'); el.innerHTML = '';
  for (const d of Object.values(CT_DEFS)) {
    const e = ctData[d.id], lv = ctData.lv, pl = e.place[lv];
    const c = document.createElement('div'); c.className = 'cev' + (pl === 1 ? ' done' : '');
    const nm = document.createElement('b'); nm.textContent = d.name;
    const wh = document.createElement('div'); wh.className = 'where'; wh.textContent = d.where;
    const ul = document.createElement('ul');
    const li = (t, on) => { const x = document.createElement('li'); x.className = on ? 'on' : ''; x.textContent = t; ul.append(x); };
    li(e.best[lv] ? `Best ${e.best[lv].toFixed(1)} / ${d.max}` : `Not entered yet`, !!e.best[lv]);
    li(e.top[lv] ? `Top ${d.id === 'bigair' ? 'jump' : 'run'} ${e.top[lv].toFixed(1)} / 100` : `Judges' score out of 100`, !!e.top[lv]);
    li(pl ? `Best finish: ${pl}${['st', 'nd', 'rd'][pl - 1]}` : 'Finish top three for a medal', !!pl);
    const ft = document.createElement('div'); ft.className = 'foot';
    const st = document.createElement('div'); st.className = 'stars'; st.setAttribute('aria-label', pl ? `Medal: ${MEDAL[3 - pl][0]}` : 'No medal yet');
    for (let i = 0; i < 3; i++) { const s = document.createElement('span'); s.textContent = '★'; if (pl && i >= pl - 1) s.className = 'on'; st.append(s); }
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn' + (pl ? '' : ' primary'); b.textContent = e.plays[lv] ? 'Compete again' : 'Compete'; b.dataset.contest = d.id;
    b.addEventListener('click', () => { Sfx.init(); ctBegin(d.id, ctData.lv); });
    ft.append(st, b); c.append(nm, wh, ul, ft); el.append(c);
  }
}
document.querySelector('[data-tab="contests"]').addEventListener('click', renderContests);
renderContests();
