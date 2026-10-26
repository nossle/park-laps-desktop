// Keyboard, touch and gamepad input folded into one state per frame.
'use strict';
/* ============================================================
   Input: keyboard, touch and gamepad folded into one state per frame
   ============================================================ */
const keys = new Set();
const touchKeys = { left: false, right: false, up: false, down: false, jump: false, grab: false };
const input = { steer: 0, arrows: 0, roll: 0, pitch: 0, tuck: false, brake: false, jump: false, butter: false, grab: null };
let jumpReleased = false, prevJump = false;
// Keys are looked up through BIND / CODEMAP (see the Save data & settings section), so players can rebind them in Settings.
const connectedPads = () => (navigator.getGamepads ? [...navigator.getGamepads()] : []).filter(p => p && p.connected);
function readInput() {
  const k = id => { const b = BIND[id]; for (let i = 0; i < b.length; i++) if (keys.has(b[i])) return true; return false; };
  let steer = (k('right') ? 1 : 0) - (k('left') ? 1 : 0) + (touchKeys.right ? 1 : 0) - (touchKeys.left ? 1 : 0);
  const arrows = (k('rollR') ? 1 : 0) - (k('rollL') ? 1 : 0);
  let roll = 0, up = k('tuck') || touchKeys.up, down = k('brake') || touchKeys.down;
  let jump = k('pop') || touchKeys.jump, butter = k('butter'), grabIdx = touchKeys.grab ? 0 : -1;
  for (let i = 0; i < 8; i++) if (k('grab' + (i + 1))) { grabIdx = i; break; }
  let sx = 0, rxx = 0;
  for (const gp of connectedPads()) { // every connected pad counts; sticks take the strongest, buttons add up
    const dzv = S.padDead, dz = v => { const a = Math.abs(v); return a < dzv ? 0 : Math.sign(v) * (a - dzv) / (1 - dzv); }, b = i => !!(gp.buttons[i] && gp.buttons[i].pressed);
    let lx = dz(gp.axes[0] || 0), ly = dz(gp.axes[1] || 0), rx = dz(gp.axes[2] || 0);
    if (S.padInvertX) { lx = -lx; rx = -rx; } if (S.padInvertY) ly = -ly;
    if (Math.abs(lx) > Math.abs(sx)) sx = lx; if (Math.abs(rx) > Math.abs(rxx)) rxx = rx;
    if (ly < -.5 || b(7)) up = true;
    if (ly > .5 || b(6)) down = true;
    if (b(0)) jump = true; if (b(1)) butter = true;
    const lb = b(4), rb = b(5), bx = b(2), by = b(3); // bumper + X/Y reaches the second set of grabs
    if (lb && bx) grabIdx = 4; else if (lb && by) grabIdx = 5; else if (rb && bx) grabIdx = 6; else if (rb && by) grabIdx = 7;
    else if (lb) grabIdx = 0; else if (bx) grabIdx = 1; else if (by) grabIdx = 2; else if (rb) grabIdx = 3;
    if (mode === 'lift' && b(0) && lift) lift.skip = true;
  }
  if (sx) steer = sx; if (rxx) roll = rxx;
  input.steer = clamp(steer, -1, 1); input.arrows = arrows; input.roll = clamp(roll || arrows, -1, 1);
  input.tuck = up; input.brake = down; input.pitch = (down ? 1 : 0) - (up ? 1 : 0);
  if (prevJump && !jump) jumpReleased = true;
  prevJump = jump; input.jump = jump;
  input.butter = butter; input.grab = grabIdx >= 0 ? GRABS[gear][grabIdx] : null;
}
window.addEventListener('keydown', e => {
  if (e.target && e.target.tagName === 'INPUT') return;
  if (settingsOpen) return; // the Settings screen handles its own keys
  if (/^Meta/.test(e.code)) { keys.clear(); return; } // macOS never sends keyup for keys held under Cmd
  if (e.metaKey || e.ctrlKey || e.altKey) return; // Cmd/Ctrl/Alt combos belong to the system, not the rider
  const code = normCode(e.code), acts = CODEMAP.get(code) || [], is = id => acts.includes(id), held = acts.some(a => HELD_ACTIONS.has(a));
  if (mode === 'play' || mode === 'paused') {
    if (held) { keys.add(code); e.preventDefault(); }
    else if (is('restart')) { if (freeroam) respawnTop(); else startRun(); }
    else if (is('interact') && freeroam && mode === 'play' && P.nearLift) startLift(P.nearLift);
    else if (code === 'Escape' || is('pause')) togglePause();
    else if (is('sound')) toggleMute();
    else if (is('music')) setMusic(!Music.on);
    else if (is('fps')) { e.preventDefault(); setFps(!fpsOn); }
    else if (is('photo') && mode === 'play') { if (needVip(true)) enterPhoto(); }
    else if (is('slowmo') && mode === 'play') { if (needVip(true)) setSlowmo(!slowmo); }
    else if (is('builder') && mode === 'play' && freeroam) { if (needVip(true)) toggleBuilder(); }
    else if (builder.open && mode === 'play' && /^Digit[1-8]$/.test(e.code)) { e.preventDefault(); placeBuilt(+e.code.slice(5) - 1); }
    else if (builder.open && mode === 'play' && e.code === 'Backspace') { e.preventDefault(); undoBuilt(); }
  } else if (mode === 'photo') {
    if (is('photo') || e.code === 'Escape') { e.preventDefault(); exitPhoto(); }
    else if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE'].includes(e.code)) { keys.add(e.code); e.preventDefault(); }
  } else if (mode === 'replay') {
    if (e.code === 'Space') { e.preventDefault(); $('rpPlay').click(); }
    else if (e.code === 'ArrowLeft') { e.preventDefault(); seekReplay(replay.t - 3); }
    else if (e.code === 'ArrowRight') { e.preventDefault(); seekReplay(replay.t + 3); }
    else if (e.code === 'KeyC') $('rpCam').click();
    else if (e.code === 'Escape') endReplay();
  } else if (mode === 'lift') {
    if (is('pop') || is('interact') || is('builder')) { e.preventDefault(); lift.skip = true; }
    else if (code === 'Escape' || is('pause')) togglePause();
    else if (is('sound')) toggleMute();
    else if (is('music')) setMusic(!Music.on);
    else if (held) { keys.add(code); e.preventDefault(); }
  }
  else if (mode === 'menu' && e.code === 'Enter' && document.activeElement === document.body) startRun();
});
window.addEventListener('keyup', e => { if (/^Meta/.test(e.code)) keys.clear(); else if (keys.delete(normCode(e.code)) && mode === 'play') e.preventDefault(); });
window.addEventListener('blur', () => { keys.clear(); for (const k in touchKeys) touchKeys[k] = false; autoPause('The window lost focus.'); });
document.querySelectorAll('#touch [data-k]').forEach(b => {
  const k = b.dataset.k;
  const on = e => { e.preventDefault(); b.classList.add('on'); touchKeys[k] = true; try { b.setPointerCapture(e.pointerId); } catch (_) {} };
  const off = e => { e.preventDefault(); b.classList.remove('on'); touchKeys[k] = false; };
  b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('lostpointercapture', off);
  b.addEventListener('contextmenu', e => e.preventDefault());
});
const isTouch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;

