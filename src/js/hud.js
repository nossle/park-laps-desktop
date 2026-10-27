// HUD updates.
'use strict';
/* ============================================================
   HUD
   ============================================================ */
const $ = id => document.getElementById(id);
const hud = { trickT: 0, last: {} };
function setText(id, v) { if (hud.last[id] !== v) { hud.last[id] = v; $(id).textContent = v; } }
const bumpClass = (el, c) => { el.classList.remove(c); void el.offsetWidth; el.classList.add(c); };
let srT = 0;
function announce(text) { // polite screen-reader message; toggling the text makes repeats of the same line speak again
  const el = $('srLive'); if (!el) return; clearTimeout(srT); el.textContent = ''; srT = setTimeout(() => { el.textContent = text; }, 60);
}
let noteT = 0, noteKey = '', noteAt = 0;
function hudNote(text, key, gap = 4000) { // short on-screen explanation of something the game just did (e.g. the invisible freeroam edge); the same key won't repeat within gap ms
  const now = performance.now(); if (key && key === noteKey && now - noteAt < gap) return;
  noteKey = key || ''; noteAt = now;
  const el = $('hudNote'); if (!el) return; clearTimeout(noteT); el.textContent = text; el.hidden = false; el.classList.remove('out');
  noteT = setTimeout(() => { el.classList.add('out'); noteT = setTimeout(() => { el.hidden = true; el.classList.remove('out'); }, 400); }, 3200);
}
function hudReset() { hud.last = {}; hud.scoreV = 0; hud.scoreT = 0; hud.multL = 0; noteKey = ''; { const n = $('hudNote'); if (n) n.hidden = true; } hud.airHalf = 0; $('comboCard').hidden = true; $('feed').innerHTML = ''; $('feed').classList.remove('out'); bumpClass($('hud'), 'enter'); if (typeof frHudGoal === 'function') frHudGoal(); }
function showTrick(name, sub, q) {
  // a glass card with a coloured accent and quality chip that springs in, then lifts away
  const el = $('trick');
  const accent = q === 'bad' ? 'var(--bad)' : q === 'sketchy' ? '#ffd34d' : q === 'combo' ? 'var(--ticket)' : q === 'clean' ? 'var(--good)' : 'var(--snow)';
  const label = q === 'sketchy' ? 'Sketchy' : q === 'clean' ? 'Clean' : '';
  el.innerHTML = '';
  const card = document.createElement('div'); card.className = 't-card'; card.style.setProperty('--accent', accent);
  const n = document.createElement('div'); n.className = 't-name'; n.textContent = name;
  const p = document.createElement('div'); p.className = 't-pts'; p.textContent = sub;
  card.append(n, p);
  if (label) { const l = document.createElement('div'); l.className = 't-q'; l.textContent = label; card.append(l); }
  el.append(card); el.style.opacity = '';
  el.classList.remove('hide'); bumpClass(el, 'show'); hud.trickT = 1.8;
  if (q === 'clean' || q === 'sketchy') pushFeed(name, sub, q);
}
function pushFeed(name, sub, q) { // the tricks in the combo you're building
  const f = $('feed'); if (f.classList.contains('out')) { f.classList.remove('out'); f.innerHTML = ''; }
  const li = document.createElement('li'); if (q === 'sketchy') li.className = 'sketchy';
  const a = document.createElement('span'); a.textContent = name; const b = document.createElement('span'); b.textContent = String(sub).split(' · ')[0];
  li.append(a, b); f.append(li); while (f.children.length > 4) f.firstChild.remove();
}
function countUp(el, to, ms = 900) { // results score rolls up from zero
  const reduce = reduceMotion();
  if (reduce || !to) { el.textContent = fmt(to); return; }
  const t0 = performance.now(), tick = now => { const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 3); el.textContent = fmt(Math.round(to * e / 10) * 10); if (k < 1) requestAnimationFrame(tick); };
  el.textContent = '0'; requestAnimationFrame(tick); setTimeout(() => { el.textContent = fmt(to); }, ms + 150);
}
function updateHUD(dt) {
  // the score rolls up to its new value and bumps when points land
  const target = run.score; if (hud.scoreV == null || target < hud.scoreV || reduceMotion()) hud.scoreV = target;
  if (target > hud.scoreV) { hud.scoreV += (target - hud.scoreV) * Math.min(1, dt * 7) + 10; if (hud.scoreV > target - 10) hud.scoreV = target; }
  setText('score', fmt(Math.round(hud.scoreV / 10) * 10));
  if (target > (hud.scoreT || 0) && !reduceMotion()) bumpClass($('score'), 'bump');
  hud.scoreT = target;
  setText('lapT', fmtTime(run.time));
  const ms = P.state === 'air' ? Math.hypot(P.vx, P.vz) : P.state === 'rail' ? P.rail.sp : P.s, kmh = Math.round(ms * 3.6);
  setText('spd', String(speedOut(ms))); setText('spdUnit', S.units === 'mph' ? 'mph' : 'km/h'); $('spd').parentElement.classList.toggle('fast', kmh >= 70);
  if (freeroam) {
    frTick(dt); hud.areaT = (hud.areaT || 0) - dt;
    if (hud.areaT <= 0) { hud.areaT = .4; const an = bigAreaName(P.x, P.z); achArea(freeMtn, an); achFree(); setText('hudResort', `${an} · Lap ${run.laps + 1}${frAreaTag()}`); frHudGoal(); }
    drawMinimap();
  } else $('prog').style.width = clamp(-P.z / -finishZ, 0, 1) * 100 + '%';
  const c = run.combo, cc = $('comboCard');
  if (c.pts > 0) { // combo meter: ×N badge that pulses as it climbs, points, styles and a draining timer
    if (cc.hidden || cc.classList.contains('out')) { cc.hidden = false; cc.classList.remove('out', 'low'); bumpClass(cc, 'in'); }
    setText('comboMult', '×' + Math.max(1, c.mult));
    if (c.mult > (hud.multL || 0) && c.mult > 1) bumpClass($('comboMult'), 'pulse');
    hud.multL = c.mult;
    setText('combo', '+' + fmt(c.pts));
    const fr = clamp(c.timer / COMBO_WINDOW, 0, 1); $('comboBar').style.width = fr * 100 + '%'; cc.classList.toggle('low', fr < .3);
    setText('comboSub', fr < .3 ? 'running out · land something' : c.kinds && c.kinds.size > 1 ? `${c.kinds.size} styles · keep it going` : 'keep it going');
  } else if (!cc.hidden && !cc.classList.contains('out')) {
    cc.classList.add('out'); hud.multL = 0; $('feed').classList.add('out');
    setTimeout(() => { if (cc.classList.contains('out')) cc.hidden = true; const f = $('feed'); if (f.classList.contains('out')) { f.innerHTML = ''; f.classList.remove('out'); } }, 520);
  }
  if (ghost && !hud.ghostShown) { hud.ghostShown = true; showTrick('Ghost on', `Your best: ${fmt(ghost.score)}`, 'combo'); }
  if (!challenge && !freeroam && R.medals) {
    const now = run.score + c.pts * Math.max(1, c.mult), next = R.medals.findIndex(v => now < v), from = next > 0 ? R.medals[next - 1] : 0;
    $('vsline').hidden = false;
    setText('paceTxt', next < 0 ? '★ Gold medal pace' : `${'●◆★'[next]} ${MEDAL[next][0]} at ${fmt(R.medals[next])} · ${fmt(R.medals[next] - now)} to go`);
    $('vsline').style.color = MEDAL[next < 0 ? 2 : next][1];
    $('paceBar').style.width = (next < 0 ? 100 : clamp((now - from) / (R.medals[next] - from), 0, 1) * 100) + '%';
  }
  if (challenge) {
    const diff = run.score + c.pts * Math.max(1, c.mult) - challenge.score;
    setText('paceTxt', `${diff >= 0 ? '▲ ahead of' : '▼ behind'} ${challenge.tag} · ${fmt(challenge.score)} (${diff >= 0 ? '+' : '−'}${fmt(Math.abs(diff))})`);
    $('vsline').style.color = diff >= 0 ? 'var(--good)' : 'var(--warn)';
    $('paceBar').style.width = clamp((run.score + c.pts * Math.max(1, c.mult)) / Math.max(1, challenge.score), 0, 1) * 100 + '%';
  }
  if (hud.trickT > 0) { hud.trickT -= dt; const tr = $('trick'); if (hud.trickT <= .35 && !tr.classList.contains('hide')) { tr.classList.remove('show'); tr.classList.add('hide'); } }
  // pop charge: fills while you hold to load a pop, lights up when maxed, and shows which way you're pre-winding
  const ch = $('charge');
  if (P.charge > .02 && (P.state === 'ground' || P.state === 'rail')) {
    ch.hidden = false; $('chargeFill').style.width = (P.charge * 100).toFixed(1) + '%'; ch.classList.toggle('full', P.charge >= .999);
    const wd = P.state === 'ground' ? P.windup : 0, wc = $('chargeWind'); wc.hidden = Math.abs(wd) < .15;
    if (!wc.hidden) setText('chargeWind', wd > 0 ? 'Pre-wind ▶' : '◀ Pre-wind');
  } else if (!ch.hidden) { ch.hidden = true; ch.classList.remove('full'); }
  const air = $('air');
  if (P.state === 'air' && P.air.t > .15) { // live rotation that ticks every half turn, with flip and grab chips
    const a = P.air, deg = Math.round(a.rot * 18 / Math.PI) * 10, half = Math.floor(deg / 180);
    air.hidden = false; setText('airDeg', deg + '°');
    if (half > (hud.airHalf || 0)) bumpClass(air, 'tick');
    hud.airHalf = half;
    setText('airFlips', a.inv ? a.inv + (a.inv > 1 ? ' flips' : ' flip') : ''); $('airFlips').hidden = !a.inv;
    setText('airGrab', a.grab || ''); $('airGrab').hidden = !a.grab;
  } else { air.hidden = true; hud.airHalf = 0; }
  const bal = $('balance');
  if (P.state === 'rail') { bal.hidden = false; $('balNeedle').style.left = (50 + clamp(P.rail.bal / 1.15, -1, 1) * 50) + '%'; /* the meter's edge is the fall point */ } else bal.hidden = true;
  careerTick(dt); // career hook
}

