// Menus and run flow (start, end, menu).
'use strict';
/* ============================================================
   Menus & flow
   ============================================================ */
let selected = 'cardrona';
function bestKey(k) { return 'slpl-best-' + k; }
const MEDAL = [['Bronze', 'var(--medal-0)'], ['Silver', 'var(--medal-1)'], ['Gold', 'var(--medal-2)']]; // colours come from CSS so the colour-blind palette can swap them
const fmtTime = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
function medalFor(r, score) { let m = -1; (r.medals || []).forEach((v, i) => { if (score >= v) m = i; }); return m; }
function renderCards() {
  const el = $('cards'); el.innerHTML = '';
  for (const k of ORDER) {
    const r = RESORTS[k], st = resortStats(r), best = store.int(bestKey(k));
    const b = document.createElement('button'); b.type = 'button'; b.className = 'card'; b.setAttribute('aria-pressed', k === selected ? 'true' : 'false');
    const feats = [st.k && `${st.k} kickers`, st.rl && `${st.rl} rails`, st.d && `${st.d} cliff drops`, st.n && `${st.n} natural hits`].filter(Boolean).join(' · ');
    b.innerHTML = `<span class="c-sky"></span><span class="c-region"></span><span class="c-name"></span><span class="c-tag"></span><span class="c-stats"><span class="f"></span><span class="v"></span><span class="c-best"></span></span>`;
    const hx = c => '#' + c.toString(16).padStart(6, '0'); b.style.setProperty('--a', hx(r.sky[0])); b.style.setProperty('--b', hx(r.sky[2]));
    b.querySelector('.c-region').textContent = r.region + ' · ' + r.time;
    b.querySelector('.c-name').textContent = r.name;
    b.querySelector('.c-tag').textContent = r.tag;
    b.querySelector('.f').textContent = feats;
    b.querySelector('.v').textContent = `${st.vert} m vert`;
    const md = medalFor(r, best);
    b.querySelector('.c-best').textContent = best ? `Best ${fmt(best)}${md >= 0 ? ' · ' + MEDAL[md][0] : ''}` : `Gold at ${fmt(r.medals[2])}`;
    b.addEventListener('click', () => { challenge = null; selectResort(k); });
    b.addEventListener('dblclick', () => { challenge = null; selectResort(k); startRun(); });
    el.append(b);
  }
  $('dropIn').textContent = 'Drop in at ' + RESORTS[selected].name;
  frCards(); $('achPill').textContent = `${ACH_LIST.filter(a => achDone[a[0]]).length}/${ACH_LIST.length}`;
}
function selectResort(k) {
  if (k !== R.key || !worldGroup.children.length) { buildWorld(k); resetPlayer(); updateRiderVisual(1); }
  selected = k; renderCards();
}
let freeroam = false;
function startRun() {
  if (tut.on && !tut.booting) return tutRestart();
  if (contest.on && !contest.booting) return contestRestart();
  freeroam = false; keys.clear(); prevJump = false; jumpReleased = false;
  Sfx.init(); if (Sfx.ctx && Sfx.ctx.state === 'suspended') Sfx.ctx.resume();
  Music.start();
  if (selected !== R.key || R.tod !== timeOfDay + weather) buildWorld(selected);
  resetPlayer(); newRun(); careerBegin(); recStart(); loadGhost(); mpJoin(); MP.sendNext = 0; $('fade').style.opacity = '0';
  cam.pos.set(0, 0, 0); cam.look.set(P.x, P.y, P.z - 6); cam.dir.set(0, 0, -1);
  mode = 'play';
  $('menu').hidden = true; $('results').hidden = true; $('pause').hidden = true; $('hud').hidden = false; $('touch').hidden = !isTouch;
  $('hudResort').textContent = R.name;
  $('vsline').hidden = !challenge;
  $('liftBtn').hidden = true; $('liftCap').hidden = true; $('minimap').hidden = true; $('prog').parentElement.hidden = false;
  $('restartBtn').textContent = 'Restart'; $('quitBtn').textContent = 'Menu';
  $('trick').innerHTML = ''; hudReset(); hud.ghostShown = false;
  showTrick(challenge ? `Beat ${challenge.tag}` : R.name, challenge ? `${fmt(challenge.score)} to beat` : 'Drop in', 'combo');
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  canvas.focus({ preventScroll: true });
}
let pausedFrom = 'play';
function togglePause() {
  disarmQuit();
  if (mode === 'play' || mode === 'lift') { pausedFrom = mode; mode = 'paused'; frPauseRender(); $('pause').hidden = false; $('resumeBtn').focus(); }
  else if (mode === 'paused') { mode = pausedFrom || 'play'; $('pause').hidden = true; $('pauseNote').hidden = true; document.activeElement && document.activeElement.blur(); }
}
function autoPause(why) { // window blur or a pad unplugged mid-ride: stop the clock and say why
  if (settingsOpen || (mode !== 'play' && mode !== 'lift')) return;
  keys.clear(); togglePause(); $('pauseNote').textContent = why + ' Paused.'; $('pauseNote').hidden = false;
}
function disarmQuit() { const b = $('quitBtn'); if (b.dataset.armed) { clearTimeout(+b.dataset.armed); delete b.dataset.armed; b.textContent = b.dataset.label; } }
function setSound(on) { Sfx.on = on; $('muteBtn').textContent = 'Sound: ' + (on ? 'on' : 'off'); store.set('slpl-mute', on ? '0' : '1'); syncSettingsUI(); }
function toggleMute() { setSound(!Sfx.on); }
function setFps(on) { fpsOn = on; $('fps').hidden = !on; S.fps = on; saveSettings(); syncSettingsUI(); }
function goMenu() {
  tutStop(); contestStop();
  mode = 'menu'; challenge = null; freeroam = false; lift = null; pausedFrom = 'play'; $('liftCap').hidden = true; dropGhost(); mpLeave(); $('replayBar').hidden = true; replay = null;
  $('loading').hidden = true;
  if (R.big || R.key !== selected) buildWorld(selected);
  $('hud').hidden = true; $('touch').hidden = true; $('results').hidden = true; $('pause').hidden = true; $('menu').hidden = false;
  resetPlayer(); renderCards(); renderPicker(); careerLeave(); // career hook
}
async function endRun() {
  if (mode === 'photo') exitPhoto();
  builder.open = false; $('buildPanel').hidden = true;
  if (lift) { worldGroup.remove(lift.chair); lift = null; } $('liftCap').hidden = true; pausedFrom = 'play';
  if (run.done) return; run.done = true; if (!run.outOfBounds) bankCombo();
  if (contest.on && contestEndRun()) return; // a contest attempt ends on its own terms
  setTimeout(() => { $('fade').style.opacity = '0'; }, 350);
  mode = 'results';
  Sfx.update(0, false, 0, false);
  const bk = freeroam ? (freeMtn === 'cardrona' ? 'freeroam' : 'freeroam-' + freeMtn) : R.key;
  const score = run.score, prev = store.int(bestKey(bk)), ranked = !run.slowmo;
  if (ranked && score > prev && !run.outOfBounds) store.set(bestKey(bk), String(score));
  saveRun(score, ranked && score > prev);
  const place = profEnd(score, bk, ranked); // profile hook: lifetime stats + local board
  $('lbPanel').hidden = true; if (ranked && !freeroam && !run.outOfBounds && MP.url && mpOpen()) postLeaderboard(score, run.time);
  dropGhost(); $('replayBtn').hidden = !lastReplay;
  $('pause').hidden = true; $('challengePanel').hidden = freeroam;
  $('hud').hidden = true; $('touch').hidden = true; $('results').hidden = false;
  $('resResort').textContent = freeroam ? `${R.name} freeroam · ${run.laps} lap${run.laps === 1 ? '' : 's'}` : run.outOfBounds ? `${R.name} · out of bounds, run over` : `${R.name} · lap complete`;
  countUp($('resScore'), score);
  { const rs = $('results'); rs.classList.remove('reveal'); void rs.offsetWidth; rs.classList.add('reveal'); }
  $('resBest').textContent = !ranked ? "Slow-mo was on, so this lap isn't ranked or saved as a best." : score > prev ? (prev ? `New personal best. Previous ${fmt(prev)}.` : 'First lap logged here.') : `Personal best ${fmt(prev)}`;
  $('resPlace').textContent = place ? profPlaceText(place) : ''; $('resPlace').hidden = !place;
  if (!ranked) { $('challengePanel').hidden = true; }
  $('stTricks').textContent = run.tricks.filter(t => t.q === 'clean').length;
  $('stAir').textContent = run.maxAir.toFixed(1) + 's';
  $('stBails').textContent = run.bails;
  $('stTime').textContent = fmtTime(run.time);
  const list = $('resTricks'); list.innerHTML = '';
  run.tricks.slice().sort((a, b) => b.pts - a.pts).slice(0, 5).forEach(t => { const li = document.createElement('li'); const a = document.createElement('span'); a.textContent = t.name; const b = document.createElement('span'); b.textContent = fmt(t.pts); li.append(a, b); list.append(li); });
  if (!run.tricks.length) { const li = document.createElement('li'); li.textContent = 'No tricks landed this lap.'; list.append(li); }
  frEnd(); // freeroam: lifetime totals and the session summary replace the lap stats
  const v = $('resVerdict');
  const tag = cleanTag($('tagInput').value);
  if (challenge) {
    achLap(score, medalFor(R, score));
    const win = score > challenge.score, tie = score === challenge.score;
    v.hidden = false; v.className = 'verdict stamp ' + (win ? 'win' : tie ? '' : 'lose');
    v.textContent = win ? `You beat ${challenge.tag}` : tie ? `Dead heat with ${challenge.tag}` : `${challenge.tag} wins`;
    $('chTitle').textContent = win ? 'Send it back' : 'Rematch';
    $('chText').textContent = win ? `You won by ${fmt(score - challenge.score)}. Send this code back so ${challenge.tag} has to beat you.` : `${challenge.tag} won by ${fmt(challenge.score - score)}. Send your own code anyway, or ride again.`;
  } else {
    const md = freeroam ? -1 : medalFor(R, score);
    if (!freeroam) achLap(score, md);
    v.hidden = md < 0; v.className = 'verdict stamp';
    if (md >= 0) { v.textContent = `${'●◆★'[md]} ${MEDAL[md][0]} medal`; v.style.color = MEDAL[md][1]; Sfx.medal(md); }
    $('chTitle').textContent = 'Challenge a mate';
    $('chText').textContent = 'Send this code to a mate. They enter it on the menu, ride the same course and try to beat your score.';
  }
  announce(`Lap complete. Score ${fmt(score)}.${v.hidden ? '' : ' ' + v.textContent.replace(/[●◆★]\s*/, '') + '.'}${run.outOfBounds ? ' Out of bounds, so this lap is not ranked.' : run.slowmo ? ' Slow-mo was on, so this lap is not ranked.' : ''}`);
  careerEnd(); // career hook: stars, XP and the results panel
  if (freeroam || !ranked) { $('againBtn').focus(); return; }
  const code = makeCode(R.key, score, tag);
  $('chCode').textContent = code;
  $('chStatus').textContent = '';
  $('againBtn').focus();
  if (Net.db) {
    $('chStatus').textContent = 'Posting to the challenge board…';
    const ok1 = challenge ? await postReply(challenge, score) : true;
    const ok2 = score > 0 ? await postChallenge(code) : false;
    $('chStatus').textContent = ok2 ? 'Posted to the challenge board.' : (ok1 && challenge ? 'Result recorded on the board.' : 'Board unavailable here. The code still works.');
  }
}

