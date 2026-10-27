// Save data, settings and VIP code unlocks.
'use strict';
/* ============================================================
   Save data & settings
   Every localStorage key goes through `store`. The schema version is kept in slpl-schema and saveMigrate() upgrades
   older saves in place. Every read is guarded, so corrupt or hand-edited data falls back to defaults instead of crashing.
   Keys: slpl-schema, slpl-settings (JSON, the S object below) and the loose slpl-* keys the game has always used.
   ============================================================ */
const SAVE_SCHEMA = 2; // 1 = the original loose keys with no version marker; 2 = adds slpl-schema and slpl-settings
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
  remove(k) { try { localStorage.removeItem(k); } catch (e) {} },
  keys() { const out = []; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith('slpl-')) out.push(k); } } catch (e) {} return out; },
  // parsed JSON of the same kind as the fallback (array or object), else the fallback
  json(k, fb) { try { const v = JSON.parse(this.get(k)); return v !== null && typeof v === 'object' && Array.isArray(v) === Array.isArray(fb) ? v : fb; } catch (e) { return fb; } },
  int(k, fb = 0) { const n = parseInt(this.get(k), 10); return Number.isFinite(n) ? n : fb; },
};
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const SaveMig = { // SaveMig[n] upgrades a save from schema n-1 to n; add the next one here when the format changes
  2() { // repair the loose v1 data, which the old code trusted blindly
    const valid = (k, arr) => { try { const v = JSON.parse(store.get(k)); return v !== null && typeof v === 'object' && Array.isArray(v) === arr; } catch (e) { return false; } };
    for (const k of store.keys()) {
      if (k.startsWith('slpl-best-')) { if (!/^\d{1,12}$/.test(store.get(k) || '')) store.remove(k); }
      else if (k === 'slpl-ach' || k === 'slpl-stats' || k === 'slpl-custom-kit' || k.startsWith('slpl-ghostrun-')) { if (!valid(k, false)) store.remove(k); }
      else if (k.startsWith('slpl-park-')) { if (!valid(k, true)) store.remove(k); }
    }
  },
};
function saveMigrate() {
  const from = store.int('slpl-schema', 1);
  if (from >= SAVE_SCHEMA) return from; // written by this version (or a newer one): leave it alone
  for (let v = Math.max(1, from) + 1; v <= SAVE_SCHEMA; v++) { try { SaveMig[v](); } catch (e) {} }
  store.set('slpl-schema', String(SAVE_SCHEMA));
  return SAVE_SCHEMA;
}
saveMigrate();

// Keyboard actions. Each has up to two keys (KeyboardEvent.code); Escape is reserved: it always pauses and cancels.
const GRAB_KEYS = 'JKLIUOHN';
const BIND_ACTIONS = [
  { id: 'left', name: 'Steer left', grp: 'Riding', def: ['KeyA'] },
  { id: 'right', name: 'Steer right', grp: 'Riding', def: ['KeyD'] },
  { id: 'tuck', name: 'Tuck · front flip', grp: 'Riding', def: ['KeyW', 'ArrowUp'] },
  { id: 'brake', name: 'Brake · back flip', grp: 'Riding', def: ['KeyS', 'ArrowDown'] },
  { id: 'pop', name: 'Pop (hold to load)', grp: 'Riding', def: ['Space'] },
  { id: 'rollL', name: 'Air roll left', grp: 'Riding', def: ['ArrowLeft'] },
  { id: 'rollR', name: 'Air roll right', grp: 'Riding', def: ['ArrowRight'] },
  { id: 'butter', name: 'Butter', grp: 'Riding', def: ['KeyB'] },
  ...[...GRAB_KEYS].map((c, i) => ({ id: 'grab' + (i + 1), name: 'Grab ' + (i + 1), grp: 'Grabs', grab: i, def: i === 0 ? ['KeyJ', 'ShiftLeft'] : ['Key' + c] })),
  { id: 'pause', name: 'Pause', grp: 'Game', def: ['KeyP'] },
  { id: 'restart', name: 'Restart · respawn', grp: 'Game', def: ['KeyR'] },
  { id: 'interact', name: 'Load lift · skip ride', grp: 'Game', def: ['KeyE', 'Enter'] },
  { id: 'sound', name: 'Sound on / off', grp: 'Game', def: ['KeyM'] },
  { id: 'music', name: 'Music on / off', grp: 'Game', def: ['KeyT'] },
  { id: 'fps', name: 'Frame rate readout', grp: 'Game', def: ['F3'] },
  { id: 'photo', name: 'Photo mode (VIP)', grp: 'VIP', def: ['KeyC'] },
  { id: 'slowmo', name: 'Slow-mo (VIP)', grp: 'VIP', def: ['KeyZ'] },
  { id: 'builder', name: 'Park builder (VIP)', grp: 'VIP', def: ['KeyF'] },
];
const HELD_ACTIONS = new Set(['left', 'right', 'tuck', 'brake', 'pop', 'rollL', 'rollR', 'butter', ...[...GRAB_KEYS].map((c, i) => 'grab' + (i + 1))]); // read every frame
const normCode = c => c === 'ShiftRight' ? 'ShiftLeft' : c; // either Shift key counts as Shift
const KEY_NAMES = { Space: 'Space', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', ShiftLeft: 'Shift', Escape: 'Esc', Backspace: '⌫', Enter: 'Enter', Minus: '-', Equal: '=', Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\', Backquote: '`' };
function keyLabel(c) {
  if (!c) return '—';
  if (KEY_NAMES[c]) return KEY_NAMES[c];
  let m; if ((m = /^Key([A-Z])$/.exec(c))) return m[1]; if ((m = /^Digit(\d)$/.exec(c))) return m[1]; if ((m = /^Numpad(.+)$/.exec(c))) return 'Num ' + m[1];
  return c;
}
const KEY_RESERVED = /^(Escape|Tab|Meta.*|Control.*|Alt.*|CapsLock|ContextMenu|F5|F11|F12|NumLock|ScrollLock|Pause|PrintScreen|Unidentified)$/;
const validCode = c => typeof c === 'string' && /^[A-Za-z0-9]{1,20}$/.test(c) && !KEY_RESERVED.test(c);

const SET_DEF = { volMaster: 1, volSfx: 1, volMusic: 1, padDead: .2, padInvertX: false, padInvertY: false, camDist: 7, camHeight: 2.6, camFov: 62, camShake: true,
  reduceMotion: 'auto', uiScale: 1, textScale: 1, palette: 'std', fps: false, units: 'kmh', hudOpacity: 1 };
const SET_RANGE = { volMaster: [0, 1], volSfx: [0, 1], volMusic: [0, 1], padDead: [0, .5], camDist: [4, 12], camHeight: [1.2, 5], camFov: [50, 90], uiScale: [.8, 1.5], textScale: [1, 1.4], hudOpacity: [.35, 1] };
function sanitizeSettings(raw) { // anything missing or out of range falls back to the default, field by field
  const o = Object.assign({}, SET_DEF, { binds: {} });
  if (!isObj(raw)) return o;
  for (const k in SET_RANGE) if (typeof raw[k] === 'number' && isFinite(raw[k])) o[k] = clamp(raw[k], SET_RANGE[k][0], SET_RANGE[k][1]);
  for (const k of ['padInvertX', 'padInvertY', 'camShake', 'fps']) if (typeof raw[k] === 'boolean') o[k] = raw[k];
  if (['auto', 'on', 'off'].includes(raw.reduceMotion)) o.reduceMotion = raw.reduceMotion;
  if (raw.palette === 'std' || raw.palette === 'cb') o.palette = raw.palette;
  if (raw.units === 'mph' || raw.units === 'kmh') o.units = raw.units;
  if (isObj(raw.binds)) for (const a of BIND_ACTIONS) { const b = raw.binds[a.id]; if (Array.isArray(b)) o.binds[a.id] = [...new Set(b.filter(validCode).map(normCode))].slice(0, 2); }
  return o;
}
let S = sanitizeSettings(store.json('slpl-settings', {})); // the live settings; S.binds only holds actions the player changed
let BIND = {}, CODEMAP = new Map(); // action id -> codes, and code -> action ids (more than one id means a conflict)
function rebuildBinds() {
  BIND = {}; CODEMAP = new Map();
  for (const a of BIND_ACTIONS) {
    const b = [...new Set((S.binds[a.id] || a.def).map(normCode))]; BIND[a.id] = b;
    for (const c of b) { if (!CODEMAP.has(c)) CODEMAP.set(c, []); CODEMAP.get(c).push(a.id); }
  }
}
rebuildBinds();
let settingsOpen = false; // while the Settings screen is up the game ignores the keyboard
let saveT = 0;
let saveLocked = false; // set after an import so the page's old settings can't overwrite the imported ones on reload
function flushSettings() { clearTimeout(saveT); if (saveLocked) return; store.set('slpl-settings', JSON.stringify(Object.assign({ v: SAVE_SCHEMA }, S))); }
function saveSettings() { clearTimeout(saveT); saveT = setTimeout(flushSettings, 200); } // sliders fire a lot
window.addEventListener('pagehide', flushSettings);
const SFX_BASE = .62, MUSIC_BASE = .32;
function rampGain(g, v) { const ctx = Sfx.ctx; if (ctx.state === 'running') { g.gain.cancelScheduledValues(ctx.currentTime); g.gain.setTargetAtTime(v, ctx.currentTime, .04); } else g.gain.value = v; }
function applyAudio() { // volumes apply live: the Sfx master gain and the music output
  Music.vol = MUSIC_BASE * S.volMaster * S.volMusic;
  if (!Sfx.ctx) return;
  if (Sfx.master) rampGain(Sfx.master, SFX_BASE * S.volMaster * S.volSfx);
  if (Music.nodes && Music.on) rampGain(Music.nodes.out, Music.vol);
}
const reduceMotion = () => S.reduceMotion === 'on' || (S.reduceMotion === 'auto' && !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches));
function applyDisplay() { // UI scale, text size, HUD opacity, palette and reduced motion are CSS variables / classes on <html>
  const d = document.documentElement;
  d.style.setProperty('--ui', S.uiScale); d.style.setProperty('--txt', S.textScale); d.style.setProperty('--hud-o', S.hudOpacity);
  d.classList.toggle('rm', reduceMotion());
  d.classList.toggle('cb', S.palette === 'cb');
}
applyDisplay();
if (window.matchMedia) { const mq = window.matchMedia('(prefers-reduced-motion: reduce)'); (mq.addEventListener ? mq.addEventListener.bind(mq, 'change') : mq.addListener.bind(mq))(applyDisplay); }
const baseFov = () => S.camFov + (camera.aspect < 1 ? 14 : 0); // narrow portrait windows get a wider lens
const speedOut = ms => Math.round(ms * (S.units === 'mph' ? 2.23694 : 3.6));

// Export / import / reset. A save code is a checksummed base64 string of every slpl-* key except the big ghost recordings.
const Save = {
  PROGRESS: [/^slpl-best-/, /^slpl-ach$/, /^slpl-stats$/, /^slpl-ghostrun-/, /^slpl-park-/, /^slpl-lift-/, /^slpl-kit$/, /^slpl-rstyle$/, /^slpl-career-/, /^slpl-tutorial-/, /^slpl-profile-/, /^slpl-feathers-/, /^slpl-fr-/], // what "Reset progress" wipes; add new progress keys here
  sum: s => vipHash('slpl-save' + s).toString(36).slice(0, 7),
  exportCode() {
    const d = {}; for (const k of store.keys()) if (k !== 'slpl-schema' && !k.startsWith('slpl-ghostrun-')) { const v = store.get(k); if (typeof v === 'string') d[k] = v; }
    const body = btoa(unescape(encodeURIComponent(JSON.stringify({ s: SAVE_SCHEMA, d })))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return 'SLSAVE1.' + body + '.' + this.sum(body);
  },
  parseCode(code) { // -> { s, d } or null; never throws
    try {
      const m = /^SLSAVE1\.([A-Za-z0-9_-]+)\.([a-z0-9]+)$/.exec(String(code || '').replace(/\s+/g, ''));
      if (!m || m[2] !== this.sum(m[1])) return null;
      let b = m[1].replace(/-/g, '+').replace(/_/g, '/'); while (b.length % 4) b += '=';
      const o = JSON.parse(decodeURIComponent(escape(atob(b))));
      if (!isObj(o) || !isObj(o.d) || !Number.isInteger(o.s) || o.s < 1) return null;
      const d = {}; for (const k in o.d) if (/^slpl-[a-z0-9-]{1,60}$/i.test(k) && k !== 'slpl-schema' && typeof o.d[k] === 'string' && o.d[k].length < 400000) d[k] = o.d[k];
      return { s: o.s, d };
    } catch (e) { return null; }
  },
  importCode(code) { // replaces the current save; returns an error message or ''
    const p = this.parseCode(code);
    if (!p) return "That code isn't valid. Check you pasted all of it.";
    if (p.s > SAVE_SCHEMA) return 'That save is from a newer version of the game.';
    saveLocked = true; clearTimeout(saveT);
    for (const k of store.keys()) if (k !== 'slpl-schema') store.remove(k);
    for (const k in p.d) store.set(k, p.d[k]);
    store.set('slpl-schema', String(p.s)); saveMigrate();
    return '';
  },
  resetProgress() { for (const k of store.keys()) if (this.PROGRESS.some(re => re.test(k))) store.remove(k); },
  resetSettings() { S = sanitizeSettings({}); flushSettings(); rebuildBinds(); applyAudio(); applyDisplay(); },
};
/* ----- VIP: a code from the itch.io VIP page unlocks the extras. Codes look like SLPL-XXXX-XXXX-CCCC, where the
   last block is a checksum of the middle two; tools/vip_codes.js makes them (keep VIP_SALT the same in both) ----- */
const VIP_SALT = 'tussock-schist-2026', VIP_ABC = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
function vipHash(str) { // cyrb53
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) { const ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
function vipCheck(raw) {
  const c = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!/^SLPL[2-9A-HJ-NP-Z]{12}$/.test(c)) return null;
  const body = c.slice(4, 12); let h = vipHash(VIP_SALT + body), sum = '';
  for (let i = 0; i < 4; i++) { sum += VIP_ABC[h % 32]; h = Math.floor(h / 32); }
  return sum === c.slice(12) ? `SLPL-${body.slice(0, 4)}-${body.slice(4)}-${sum}` : null;
}
let vip = !!vipCheck(store.get('slpl-vip'));

