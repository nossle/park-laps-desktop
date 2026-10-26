// Settings screen: audio, controls, camera, display, gameplay and data.
'use strict';
/* ============================================================
   Settings screen: Audio, Controls, Camera, Display, Gameplay and Data. Reachable from the menu and the pause card.
   Rows are built once from small descriptors; syncSettingsUI() refreshes every control from S (and from the quick
   toggles: HUD Sound/Music buttons, Rider tab rows), so everything stays in sync both ways.
   ============================================================ */
const SET_TABS = [['audio', 'Audio'], ['controls', 'Controls'], ['camera', 'Camera'], ['display', 'Display'], ['gameplay', 'Gameplay'], ['data', 'Data']];
var stRows = [], stTab = 'audio', stFrom = 'menu', stCap = null, stBuilt = false, stSlots = {}, stMsgEl = null, stBanner = null;
const dom = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const pct = v => Math.round(v * 100) + '%';
function syncSettingsUI() { for (const f of stRows) f(); }
function renderLegends() { // every on-screen key hint reads from the current bindings
  document.querySelectorAll('[data-key]').forEach(k => { const b = BIND[k.dataset.key]; k.textContent = keyLabel(b && b[0]); });
  const gl = $('grabLegend'); if (gl) gl.textContent = GRABS[gear].map((n, i) => `${(BIND['grab' + (i + 1)] || []).map(keyLabel).join('/') || '—'} ${n}`).join(' · ');
  const lh = $('liftHint'); if (lh) lh.textContent = `${keyLabel(BIND.left[0])}/${keyLabel(BIND.right[0])} look around · Esc pause`;
}
function group(title, ...rows) { const g = dom('section', 'set-group'); g.append(dom('h3', null, title), ...rows); return g; }
function rowShell(label, forId) {
  const row = dom('div', 'set-row'); row.setAttribute('data-row', '');
  const l = dom(forId ? 'label' : 'span', 'set-lbl', label); if (forId) l.htmlFor = forId;
  const ctl = dom('div', 'set-ctl'); row.append(l, ctl); return { row, ctl };
}
function hintOf(d, ctl) { if (!d.hint) return; const h = dom('span', 'fine'); ctl.append(h); stRows.push(() => { h.textContent = typeof d.hint === 'function' ? d.hint() : d.hint; }); }
function rngRow(d) {
  const id = 'set-' + d.k, { row, ctl } = rowShell(d.label, id);
  const inp = dom('input', 'set-rng'); inp.type = 'range'; inp.id = id; inp.min = d.min; inp.max = d.max; inp.step = d.step;
  const val = dom('span', 'set-val num');
  const upd = () => { val.textContent = d.fmt(+inp.value); inp.setAttribute('aria-valuetext', val.textContent); inp.style.setProperty('--p', ((+inp.value - d.min) / (d.max - d.min) * 100) + '%'); };
  inp.addEventListener('input', () => { S[d.k] = +inp.value; upd(); if (d.after) d.after(); saveSettings(); });
  ctl.append(inp, val); hintOf(d, ctl);
  stRows.push(() => { if (document.activeElement !== inp) inp.value = S[d.k]; upd(); });
  return row;
}
function segRow(d) {
  const { row, ctl } = rowShell(d.label), seg = dom('div', 'seg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', d.label);
  for (const [v, text] of d.opts) { const b = dom('button', null, text); b.type = 'button'; b.dataset.v = v; b.addEventListener('click', () => { d.set(v); syncSettingsUI(); }); seg.append(b); }
  ctl.append(seg); hintOf(d, ctl);
  stRows.push(() => { const cur = String(d.get()); seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === cur ? 'true' : 'false')); });
  return row;
}
const boolRow = (k, label, after, hint) => segRow({ label, hint, opts: [['1', 'On'], ['0', 'Off']], get: () => S[k] ? '1' : '0', set: v => { S[k] = v === '1'; if (after) after(); flushSettings(); } });
function btnRow(label, text, fn, hint, cls) {
  const { row, ctl } = rowShell(label), b = dom('button', 'btn small' + (cls ? ' ' + cls : ''), text); b.type = 'button'; b.addEventListener('click', () => fn(b));
  ctl.append(b); hintOf({ hint }, ctl); return row;
}
function setMsg(text, kind) { if (stMsgEl) { stMsgEl.textContent = text || ''; stMsgEl.className = 'set-msg' + (kind ? ' ' + kind : ''); } }

// ----- controls: a table of actions with two rebindable keys each -----
function commitBinds() { rebuildBinds(); flushSettings(); renderLegends(); syncSettingsUI(); }
function assignKey(id, slot, code) { // code null clears the slot
  const a = BIND_ACTIONS.find(x => x.id === id), cur = [...BIND[id]];
  if (code === null) cur.splice(slot, 1);
  else { const dup = cur.indexOf(code); if (dup >= 0 && dup !== slot) cur.splice(dup, 1); cur[Math.min(slot, cur.length)] = code; }
  const next = [...new Set(cur)].slice(0, 2);
  if (next.length === a.def.length && next.every((c, i) => c === normCode(a.def[i]))) delete S.binds[id]; else S.binds[id] = next;
  commitBinds();
}
function cancelCapture() { if (!stCap) return; stCap = null; syncSettingsUI(); }
function startCapture(id, slot) { cancelCapture(); stCap = { id, slot }; syncSettingsUI(); setMsg('Press a key for this action. Esc cancels, Backspace clears.'); }
window.addEventListener('keydown', e => { // capture phase: the game never sees the key being bound
  if (!stCap) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.repeat) return;
  const { id, slot } = stCap;
  if (e.code === 'Escape') { cancelCapture(); setMsg(''); return; }
  if (e.code === 'Backspace' || e.code === 'Delete') { stCap = null; assignKey(id, slot, null); setMsg('Cleared.'); return; }
  const code = normCode(e.code);
  if (!validCode(code)) { setMsg(`${keyLabel(code)} can't be used. Try another key.`, 'bad'); return; }
  stCap = null; assignKey(id, slot, code);
  const others = (CODEMAP.get(code) || []).filter(x => x !== id).map(x => BIND_ACTIONS.find(a => a.id === x).name);
  if (others.length) setMsg(`${keyLabel(code)} is also bound to ${others.join(' and ')}. Conflicts are shown in red.`, 'bad'); else setMsg(`Bound to ${keyLabel(code)}.`, 'good');
}, true);
function keyRow(a) {
  const { row, ctl } = rowShell(a.name); row.classList.add('keyrow'); ctl.style.display = 'contents';
  const lbl = row.firstChild, btns = [0, 1].map(slot => {
    const b = dom('button', 'keybtn'); b.type = 'button'; b.addEventListener('click', () => startCapture(a.id, slot)); ctl.append(b); return b;
  });
  stSlots[a.id] = btns;
  stRows.push(() => {
    lbl.textContent = a.grab != null ? `Grab ${a.grab + 1} · ${GRABS[gear][a.grab]}` : a.name;
    btns.forEach((b, slot) => {
      const code = BIND[a.id][slot], listening = stCap && stCap.id === a.id && stCap.slot === slot;
      b.textContent = listening ? 'Press a key…' : keyLabel(code);
      b.classList.toggle('listen', !!listening); b.classList.toggle('empty', !code && !listening);
      b.classList.toggle('bad', !!code && (CODEMAP.get(code) || []).length > 1);
      b.setAttribute('aria-label', `${lbl.textContent}, key ${slot + 1}: ${code ? keyLabel(code) : 'not set'}. Press to change.`);
    });
  });
  return row;
}
function buildControls() {
  const pane = dom('div', 'set-pane');
  stBanner = dom('div', 'set-banner'); stBanner.setAttribute('role', 'status');
  stRows.push(() => { const bad = [...CODEMAP].filter(([, ids]) => ids.length > 1); stBanner.hidden = !bad.length; stBanner.textContent = bad.length ? 'Conflicts: ' + bad.map(([c, ids]) => `${keyLabel(c)} → ${ids.map(x => BIND_ACTIONS.find(a => a.id === x).name).join(' + ')}`).join(' · ') : ''; });
  stMsgEl = dom('div', 'set-msg'); stMsgEl.setAttribute('role', 'status');
  const top = group('Keyboard', btnRow('Defaults', 'Reset keys to defaults', () => { S.binds = {}; cancelCapture(); commitBinds(); setMsg('Keys reset to defaults.', 'good'); }, 'Esc always pauses and cancels, and can’t be rebound'), stBanner, stMsgEl);
  pane.append(top);
  for (const grp of ['Riding', 'Grabs', 'Game', 'VIP']) pane.append(group(grp, ...BIND_ACTIONS.filter(a => a.grp === grp).map(keyRow)));
  pane.append(group('Controller', rngRow({ k: 'padDead', label: 'Stick deadzone', min: 0, max: .5, step: .01, fmt: pct, hint: 'Ignore small stick movements' }),
    btnRow('Detected', 'Check controllers', b => { const n = connectedPads().length; setMsg(n ? (padNote() || `${n} controller${n > 1 ? 's' : ''} connected with the standard layout.`) : 'No controller found. Press a button on it first.', padNote() ? 'bad' : 'good'); }, () => padNote() || 'Every connected controller works at once'),
    boolRow('padInvertX', 'Invert steering', null, 'Flips left / right on the sticks'), boolRow('padInvertY', 'Invert tuck / flip', null, 'Flips up / down on the left stick')));
  return pane;
}

// ----- data: export / import / reset -----
function armed(btn, text, fn) { // two-step button: the first click arms it, the second does the thing
  if (btn.dataset.armed) { clearTimeout(+btn.dataset.armed); delete btn.dataset.armed; btn.textContent = btn.dataset.label; fn(); return; }
  btn.dataset.label = btn.textContent; btn.textContent = text;
  btn.dataset.armed = setTimeout(() => { delete btn.dataset.armed; btn.textContent = btn.dataset.label; }, 4000);
}
function buildData() {
  const pane = dom('div', 'set-pane');
  const msg = dom('div', 'set-msg'); msg.setAttribute('role', 'status');
  const say = (t, k) => { msg.textContent = t; msg.className = 'set-msg' + (k ? ' ' + k : ''); };
  const out = dom('textarea', 'set-code'); out.id = 'stExport'; out.readOnly = true; out.rows = 3; out.placeholder = 'Press "Make save code" to get a code you can keep or move to another computer.'; out.setAttribute('aria-label', 'Save code');
  const make = btnRow('Export', 'Make save code', () => { out.value = Save.exportCode(); out.focus(); out.select(); say('Copy this code somewhere safe. It holds your settings, best scores and achievements.', 'good'); }, null);
  const copy = btnRow('Copy', 'Copy to clipboard', async () => {
    if (!out.value) out.value = Save.exportCode();
    try { await navigator.clipboard.writeText(out.value); say('Save code copied.', 'good'); } catch (e) { out.focus(); out.select(); say('Press Ctrl/Cmd+C to copy the selected code.'); }
  }, null);
  const inp = dom('textarea', 'set-code'); inp.id = 'stImport'; inp.rows = 3; inp.placeholder = 'Paste a save code here'; inp.setAttribute('aria-label', 'Paste a save code'); inp.spellcheck = false;
  const imp = btnRow('Import', 'Import save code', b => {
    if (!Save.parseCode(inp.value)) { say("That code isn't valid. Check you pasted all of it.", 'bad'); return; }
    armed(b, 'Replace my save? Click again', () => {
      const err = Save.importCode(inp.value); if (err) { say(err, 'bad'); return; }
      say('Save imported. Reloading…', 'good'); setTimeout(() => location.reload(), 700);
    });
  }, 'Replaces your current save');
  const confirm = dom('div', 'set-confirm'); confirm.hidden = true; confirm.setAttribute('role', 'alertdialog'); confirm.setAttribute('aria-label', 'Confirm reset progress');
  const cancel = dom('button', 'btn small', 'Cancel'); cancel.type = 'button';
  const yes = dom('button', 'btn small danger go', 'Yes, erase my progress'); yes.type = 'button';
  const cRow = dom('div', 'set-ctl'); cRow.append(cancel, yes);
  const cr = dom('div', 'set-row'); cr.setAttribute('data-row', ''); cr.append(cRow); cr.style.cssText = 'display:block;border:0;padding:0';
  confirm.append(dom('div', null, 'This erases best scores, achievements and stats, ghost runs, saved parks and your chosen kit. Your settings and VIP code stay. It can’t be undone.'), cr);
  const reset = btnRow('Progress', 'Reset progress…', () => { confirm.hidden = false; cancel.focus(); }, 'Best scores, achievements, ghosts, parks', 'danger');
  cancel.addEventListener('click', () => { confirm.hidden = true; reset.querySelector('button').focus(); });
  yes.addEventListener('click', () => { Save.resetProgress(); confirm.hidden = true; say('Progress erased. Reloading…', 'good'); setTimeout(() => location.reload(), 700); });
  const rs = btnRow('Settings', 'Reset settings to defaults', b => armed(b, 'Click again to confirm', () => { Save.resetSettings(); cancelCapture(); syncSettingsUI(); renderLegends(); say('Settings reset to defaults.', 'good'); }), 'Audio levels, keys, camera, display (quality and sound toggles stay)');
  pane.append(group('Export', out, make, copy), group('Import', inp, imp), group('Reset', reset, confirm, rs, msg));
  return pane;
}

function initSettingsUI() {
  if (stBuilt) return; stBuilt = true;
  const tabs = $('stTabs'), body = $('stBody'), panes = {};
  for (const [id, name] of SET_TABS) {
    const b = dom('button', null, name); b.type = 'button'; b.setAttribute('role', 'tab'); b.id = 'stTab-' + id; b.setAttribute('aria-controls', 'stPane-' + id); b.dataset.stab = id; b.addEventListener('click', () => showSetTab(id)); tabs.append(b);
  }
  panes.audio = dom('div', 'set-pane');
  panes.audio.append(group('Volume',
    rngRow({ k: 'volMaster', label: 'Master', min: 0, max: 1, step: .05, fmt: pct, after: applyAudio }),
    rngRow({ k: 'volSfx', label: 'Sound effects', min: 0, max: 1, step: .05, fmt: pct, after: applyAudio }),
    rngRow({ k: 'volMusic', label: 'Music', min: 0, max: 1, step: .05, fmt: pct, after: applyAudio })),
  group('Switches',
    segRow({ label: 'Sound effects', hint: () => `${keyLabel(BIND.sound[0])} toggles it while riding`, opts: [['1', 'On'], ['0', 'Off']], get: () => Sfx.on ? '1' : '0', set: v => setSound(v === '1') }),
    segRow({ label: 'Music', hint: () => `${keyLabel(BIND.music[0])} toggles it while riding`, opts: [['1', 'On'], ['0', 'Off']], get: () => Music.on ? '1' : '0', set: v => setMusic(v === '1') })));
  panes.controls = buildControls();
  panes.camera = dom('div', 'set-pane');
  panes.camera.append(group('Chase camera',
    rngRow({ k: 'camDist', label: 'Distance', min: 4, max: 12, step: .5, fmt: v => v.toFixed(1) + ' m', hint: 'How far behind you the camera sits' }),
    rngRow({ k: 'camHeight', label: 'Height', min: 1.2, max: 5, step: .1, fmt: v => v.toFixed(1) + ' m' }),
    rngRow({ k: 'camFov', label: 'Field of view', min: 50, max: 90, step: 1, fmt: v => Math.round(v) + '°', hint: 'Wider shows more, narrower feels slower' }),
    boolRow('camShake', 'Camera shake', null, 'Landing thumps and high-speed buffet'),
    btnRow('Defaults', 'Reset camera', () => { for (const k of ['camDist', 'camHeight', 'camFov', 'camShake']) S[k] = SET_DEF[k]; flushSettings(); syncSettingsUI(); })));
  panes.display = dom('div', 'set-pane');
  panes.display.append(group('Display',
    segRow({ label: 'Graphics', hint: 'Terrain detail changes on the next course load if you switch mid-run', opts: [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']], get: () => qualityKey, set: chooseQuality }),
    ...(document.fullscreenEnabled ? [segRow({ label: 'Fullscreen', hint: () => fsErr || 'F11 also works on Windows', opts: [['1', 'On'], ['0', 'Off']], get: () => document.fullscreenElement ? '1' : '0',
      set: v => { fsErr = ''; const p = v === '1' ? document.documentElement.requestFullscreen() : (document.fullscreenElement ? document.exitFullscreen() : null); if (p && p.catch) p.catch(() => { fsErr = 'Fullscreen was refused. Use the window controls instead.'; syncSettingsUI(); }); } })] : []),
    segRow({ label: 'Frame rate', hint: () => `${keyLabel(BIND.fps[0])} toggles the readout`, opts: [['1', 'Show'], ['0', 'Hide']], get: () => fpsOn ? '1' : '0', set: v => setFps(v === '1') }),
    segRow({ label: 'Reduce motion', hint: 'Auto follows your system. Reduced stops camera shake and FOV kick, the score roll-up and all menu / HUD animation. Full ignores your system.', opts: [['auto', 'Auto'], ['on', 'Reduced'], ['off', 'Full']], get: () => S.reduceMotion, set: v => { S.reduceMotion = v; applyDisplay(); flushSettings(); } }),
    rngRow({ k: 'uiScale', label: 'UI scale', min: .8, max: 1.5, step: .05, fmt: pct, after: applyDisplay, hint: 'Scales the menus and the HUD' }),
    rngRow({ k: 'textScale', label: 'Text size', min: 1, max: 1.4, step: .05, fmt: pct, after: applyDisplay, hint: 'Makes every label bigger without resizing the layout. Nothing is smaller than 12 px' }),
    segRow({ label: 'Colour-blind friendly', hint: 'Swaps the green / red verdicts, medal colours and run difficulty colours for blue, orange and yellow. Shapes and labels always show too', opts: [['std', 'Standard'], ['cb', 'Colour-blind']], get: () => S.palette, set: v => { S.palette = v; applyDisplay(); flushSettings(); } })));
  panes.gameplay = dom('div', 'set-pane');
  panes.gameplay.append(group('Gameplay',
    segRow({ label: 'Speed units', opts: [['kmh', 'km/h'], ['mph', 'mph']], get: () => S.units, set: v => { S.units = v; hud.last = {}; flushSettings(); } }),
    rngRow({ k: 'hudOpacity', label: 'HUD opacity', min: .35, max: 1, step: .05, fmt: pct, after: applyDisplay, hint: 'Fade the score, speed and minimap while you ride' })));
  panes.data = buildData();
  for (const [id, name] of SET_TABS) { const p = panes[id]; p.dataset.sp = id; p.id = 'stPane-' + id; p.setAttribute('role', 'tabpanel'); p.setAttribute('aria-labelledby', 'stTab-' + id); body.append(p); }
  syncSettingsUI();
}
let fsErr = '';
document.addEventListener('fullscreenchange', () => syncSettingsUI());
function showSetTab(t) {
  if (!SET_TABS.some(x => x[0] === t)) t = 'audio';
  cancelCapture(); stTab = t;
  document.querySelectorAll('#stTabs [data-stab]').forEach(b => { b.setAttribute('aria-selected', b.dataset.stab === t ? 'true' : 'false'); b.tabIndex = b.dataset.stab === t ? 0 : -1; });
  document.querySelectorAll('#stBody [data-sp]').forEach(p => { p.hidden = p.dataset.sp !== t; });
}
function openSettings(from, tab) {
  if (settingsOpen) return;
  initSettingsUI(); stFrom = from; settingsOpen = true; keys.clear();
  $(from === 'pause' ? 'pause' : 'menu').hidden = true; $('settings').hidden = false; $('settings').scrollTop = 0;
  showSetTab(tab || stTab); syncSettingsUI(); renderLegends();
  const t = document.querySelector('#stTabs [aria-selected="true"]'); if (t) t.focus();
}
function closeSettings() {
  if (!settingsOpen) return;
  cancelCapture(); flushSettings(); settingsOpen = false; $('settings').hidden = true;
  if (stFrom === 'pause') { $('pause').hidden = false; $('pauseSetBtn').focus(); } else { $('menu').hidden = false; $('setBtn').focus(); }
}
// ----- focus navigation shared by Settings, menus, pause, results, dialogs: keyboard arrows (Settings) and the controller -----
function stCycleTab(d, focus) {
  const i = clamp(SET_TABS.findIndex(x => x[0] === stTab) + d, 0, SET_TABS.length - 1);
  showSetTab(SET_TABS[i][0]); if (focus) document.querySelector('#stTabs [aria-selected="true"]').focus();
}
const UI_LAYERS = ['settings', 'tutOffer', 'tutDone', 'achList', 'pause', 'contestRes', 'contestCard', 'results', 'replayBar', 'photoBar', 'menu']; // topmost first
function uiLayer() { for (const id of UI_LAYERS) { const el = $(id); if (el && !el.hidden) return el; } return null; }
const uiFocusables = root => [...root.querySelectorAll('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled])')].filter(f => f.getClientRects().length && getComputedStyle(f).visibility !== 'hidden');
function uiDefault(layer) {
  const fs = uiFocusables(layer);
  return layer.id === 'menu' ? layer.querySelector('[data-tab][aria-selected="true"]') || fs[0]
    : layer.id === 'settings' ? layer.querySelector('#stTabs [aria-selected="true"]') || fs[0]
    : fs.find(f => f.classList.contains('primary')) || fs[0];
}
// spatial navigation: the nearest focusable lying in the pressed direction, weighting sideways offset over distance
function uiMove(dir) {
  const layer = uiLayer(); if (!layer) return;
  document.documentElement.classList.add('nav-on');
  let a = document.activeElement;
  if (!a || !layer.contains(a) || !a.getClientRects().length) { const f = uiDefault(layer); if (f) f.focus(); return; }
  if (a.type === 'range' && (dir === 'left' || dir === 'right')) { a.value = clamp(+a.value + (dir === 'left' ? -1 : 1) * (+a.step || 1), +a.min, +a.max); a.dispatchEvent(new Event('input', { bubbles: true })); return; }
  if (a.getAttribute('role') === 'tab' && (dir === 'left' || dir === 'right')) { // moving along a tab strip switches section
    const tabs = [...a.parentElement.querySelectorAll('[role="tab"]')], n = tabs[tabs.indexOf(a) + (dir === 'left' ? -1 : 1)];
    if (n) { n.click(); n.focus(); } return;
  }
  const r = a.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let best = null, bs = Infinity;
  for (const c of uiFocusables(layer)) {
    if (c === a) continue;
    const q = c.getBoundingClientRect(), qx = q.left + q.width / 2, qy = q.top + q.height / 2;
    if (qx >= 0 && qy >= 0 && qx < innerWidth && qy < innerHeight) { const top = document.elementFromPoint(qx, qy); if (top && top !== c && !c.contains(top) && !top.contains(c)) continue; } // covered (e.g. a card scrolled under the sticky action bar)
    let along, across;
    if (dir === 'left' || dir === 'right') { const s = dir === 'left' ? -1 : 1; if ((qx - cx) * s < 2) continue; along = Math.max(0, s > 0 ? q.left - r.right : r.left - q.right); across = Math.abs(qy - cy); }
    else { const s = dir === 'up' ? -1 : 1; if ((qy - cy) * s < 2) continue; along = Math.max(0, s > 0 ? q.top - r.bottom : r.top - q.bottom); across = Math.abs(qx - cx); }
    const sc = along + across * 3 - (c.getAttribute('aria-pressed') === 'true' && (dir === 'up' || dir === 'down') ? 25 : 0);
    if (sc < bs) { bs = sc; best = c; }
  }
  if (best) best.focus();
  else if (dir === 'up' || dir === 'down') layer.scrollBy({ top: dir === 'up' ? -160 : 160 }); // nothing to focus that way: scroll
}
function uiBack(layer) { // B
  const click = id => { const el = $(id); if (el && !el.hidden) el.click(); };
  switch (layer.id) {
    case 'settings': closeSettings(); break;
    case 'pause': togglePause(); break;
    case 'tutOffer': click('tutOfferNo'); break;
    case 'tutDone': click('tutDoneMenu'); break;
    case 'achList': click('achClose'); break;
    case 'replayBar': click('rpExit'); break;
    case 'contestRes': click('ctResMenu'); break;
    case 'photoBar': click('phExit'); break;
    case 'results': if (!$('careerPanel').hidden) click('crMenu'); else click('menuBtn'); break;
    case 'menu': { const lp = $('liftPick'), a = document.activeElement;
      if (lp && !lp.hidden && a && lp.contains(a)) { const m = document.querySelector('[data-free][aria-pressed="true"]'); if (m) m.focus(); } break; }
  }
}
function uiTab(d) { // LB / RB
  if (settingsOpen) { stCycleTab(d, true); return; }
  const l = uiLayer(); if (!l || l.id !== 'menu') return;
  const tabs = [...l.querySelectorAll('[data-tab]')], i = tabs.findIndex(t => t.getAttribute('aria-selected') === 'true'), n = tabs[clamp(i + d, 0, tabs.length - 1)];
  if (n && n !== tabs[i]) { n.click(); n.focus(); document.documentElement.classList.add('nav-on'); }
}
// One poll per animation frame, independent of the game mode, so Start can pause and resume and every screen answers the pad.
let padPrev = [], padDir = null, padNext = 0, uiCur = null, uiSince = 0;
const PAD_STD = { a: 0, b: 1, lb: 4, rb: 5, start: 9, up: 12, down: 13, left: 14, right: 15 };
function padPoll(now) {
  const pads = connectedPads(), cur = [];
  let ax = 0, ay = 0;
  for (const gp of pads) {
    for (let i = 0; i < 17; i++) if (gp.buttons[i] && gp.buttons[i].pressed) cur[i] = true;
    if (!ax && Math.abs(gp.axes[0] || 0) > .6) ax = gp.axes[0]; if (!ay && Math.abs(gp.axes[1] || 0) > .6) ay = gp.axes[1];
  }
  const was = padPrev, edge = i => !!cur[i] && !was[i]; padPrev = cur;
  const layer = uiLayer(); if (layer !== uiCur) { uiCur = layer; uiSince = now; }
  if (edge(PAD_STD.start) && !settingsOpen) {
    if (mode === 'play' || mode === 'lift' || mode === 'paused') togglePause();
    else if (mode === 'menu' && layer && layer.id === 'menu') $('dropIn').click();
    return;
  }
  if (stCap) { if (edge(PAD_STD.b)) { cancelCapture(); setMsg(''); } return; } // waiting for a key: B cancels
  if (!layer) { padDir = null; return; }
  const dir = cur[PAD_STD.up] ? 'up' : cur[PAD_STD.down] ? 'down' : cur[PAD_STD.left] ? 'left' : cur[PAD_STD.right] ? 'right' : ay < 0 ? 'up' : ay > 0 ? 'down' : ax < 0 ? 'left' : ax > 0 ? 'right' : null;
  if (!dir) padDir = null;
  else if (dir !== padDir) { padDir = dir; padNext = now + 380; uiMove(dir); }
  else if (now > padNext) { padNext = now + 110; uiMove(dir); }
  const settled = now - uiSince > 450; // a button still being mashed from the ride shouldn't hit the screen that just appeared
  if (edge(PAD_STD.a) && settled) {
    const a = document.activeElement;
    if (a && layer.contains(a) && a.tagName === 'BUTTON') { document.documentElement.classList.add('nav-on'); a.click(); }
    else if (a && layer.contains(a) && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) { if (a.type === 'color' || a.type === 'checkbox') a.click(); }
    else uiMove('down');
  }
  if (edge(PAD_STD.b) && settled) uiBack(layer);
  if (edge(PAD_STD.lb)) uiTab(-1); if (edge(PAD_STD.rb)) uiTab(1);
}
function padLoop(now) { requestAnimationFrame(padLoop); try { padPoll(now); } catch (e) { console.error(e); } }
// controllers that don't report the standard layout get the standard button numbers on a best-effort basis
const padNonStandard = () => connectedPads().filter(p => p.mapping !== 'standard');
function padNote() {
  const odd = padNonStandard();
  return odd.length ? `Controller “${String(odd[0].id).slice(0, 40)}” doesn't use the standard layout, so some buttons may be mismatched. Try another mode or a different browser if it misbehaves.` : '';
}
window.addEventListener('keydown', e => { // after the game's own handler, which ignores keys while Settings is open
  if (!settingsOpen || stCap) return;
  document.documentElement.classList.add('nav-on');
  if (e.code === 'Escape') { e.preventDefault(); closeSettings(); return; }
  const t = e.target; if (t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && t.type !== 'range'))) return;
  const dir = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }[e.code];
  if (dir) { e.preventDefault(); uiMove(dir); }
});
document.addEventListener('pointerdown', () => document.documentElement.classList.remove('nav-on'), true);
window.addEventListener('blur', cancelCapture);
$('setBtn').addEventListener('click', () => openSettings('menu'));
if (/\bElectron\//.test(navigator.userAgent)) { $('quitAppBtn').hidden = false; $('quitAppBtn').addEventListener('click', () => window.close()); } // desktop app only
$('pauseSetBtn').addEventListener('click', () => openSettings('pause'));
$('rebindBtn').addEventListener('click', () => openSettings('menu', 'controls'));
$('stClose').addEventListener('click', closeSettings);

