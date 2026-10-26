// Hook guards and boot; must load last.
'use strict';
// Achievement, career and tutorial hooks run inside the game loop and the run flow; a bug or odd save data in them must never take the game down.
const guardHook = (fn, name) => function () { try { return fn.apply(this, arguments); } catch (e) { reportError(new Error(name + ': ' + (e && e.message || e))); } };
achTrick = guardHook(achTrick, 'achTrick'); onCombo = guardHook(onCombo, 'onCombo'); achPipeAir = guardHook(achPipeAir, 'achPipeAir');
achLap = guardHook(achLap, 'achLap'); achFreeStart = guardHook(achFreeStart, 'achFreeStart'); achLift = guardHook(achLift, 'achLift');
achArea = guardHook(achArea, 'achArea'); achFree = guardHook(achFree, 'achFree'); unlock = guardHook(unlock, 'unlock');
careerBegin = guardHook(careerBegin, 'careerBegin'); careerTick = guardHook(careerTick, 'careerTick'); careerTrick = guardHook(careerTrick, 'careerTrick');
careerCombo = guardHook(careerCombo, 'careerCombo'); careerLift = guardHook(careerLift, 'careerLift'); careerArea = guardHook(careerArea, 'careerArea');
frGoalsStart = guardHook(frGoalsStart, 'frGoalsStart'); frTick = guardHook(frTick, 'frTick'); frTrick = guardHook(frTrick, 'frTrick'); frEnd = guardHook(frEnd, 'frEnd');
frPauseRender = guardHook(frPauseRender, 'frPauseRender'); frCards = guardHook(frCards, 'frCards'); frHudGoal = guardHook(frHudGoal, 'frHudGoal');
careerSpeed = guardHook(careerSpeed, 'careerSpeed'); careerEnd = guardHook(careerEnd, 'careerEnd'); tutTick = guardHook(tutTick, 'tutTick');
contestTick = guardHook(contestTick, 'contestTick'); contestTrick = guardHook(contestTrick, 'contestTrick'); contestEndRun = guardHook(contestEndRun, 'contestEndRun');

function boot() {
  $('mpUrl').value = MP.url;
  resize();
  const t = store.get('slpl-tag'); if (t) $('tagInput').value = t.slice(0, 12);
  if (store.get('slpl-mute') === '1') { Sfx.on = false; $('muteBtn').textContent = 'Sound: off'; }
  $('fps').hidden = !fpsOn; initSettingsUI();
  $('musicBtn').textContent = 'Music: ' + (Music.on ? 'on' : 'off');
  document.querySelectorAll('[data-music]').forEach(b => b.setAttribute('aria-pressed', (b.dataset.music === '1') === Music.on ? 'true' : 'false'));
  buildWorld('cardrona'); resetPlayer(); newRun(); renderCards(); renderPicker(); renderVip();
  requestAnimationFrame(frame); requestAnimationFrame(padLoop);
  initNet();
  tutOffer();
}
const fontsReady = document.fonts && document.fonts.ready ? Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 1500))]) : Promise.resolve();
fontsReady.then(boot);
