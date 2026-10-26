// Rider profile: lifetime stats, local leaderboards and the shareable rider card.
'use strict';
/* ============================================================
   Profile. Lifetime stats and the per-course local top 10 live under one versioned key, slpl-profile-v1 (matched by
   Save.PROGRESS, so "Reset progress" clears it). The data is re-read whenever the stored string changes, so a reset
   or an imported save is picked up without a reload. The small prof* calls are hooked into achTrick, doBail,
   achFree, achLift and endRun; none of them throws. The online leaderboard (net.js) is separate and untouched.
   ============================================================ */
const PROFILE_KEY = 'slpl-profile-v1';
const PROFILE_BOARD = 10; // local runs kept per course
const profNum = (v, max = 1e12) => Number.isFinite(v) && v > 0 ? Math.min(v, max) : 0;
const profCounts = v => { const o = {}; if (isObj(v)) for (const k of Object.keys(v).slice(0, 300)) if (safeKey(k) && Number.isFinite(v[k]) && v[k] > 0) o[k] = Math.floor(v[k]); return o; };
function profClean(d) { // repair whatever was stored: field by field, so a bad value only loses itself
  const o = { v: 1, st: { laps: 0, runs: 0, tricks: 0, spin: 0, air: 0, score: 0, bails: 0, time: 0, vert: 0, dist: 0, lifts: 0, byTrick: {}, byCourse: {} }, lb: {} };
  if (!isObj(d)) return o;
  const s = isObj(d.st) ? d.st : {};
  for (const k of ['laps', 'runs', 'tricks', 'spin', 'air', 'score', 'bails', 'time', 'vert', 'dist', 'lifts']) o.st[k] = profNum(s[k]);
  o.st.byTrick = profCounts(s.byTrick); o.st.byCourse = profCounts(s.byCourse);
  if (isObj(d.lb)) for (const k of Object.keys(d.lb)) {
    if (!safeKey(k) || !Array.isArray(d.lb[k])) continue;
    o.lb[k] = d.lb[k].filter(e => isObj(e) && Number.isFinite(e.score) && e.score > 0).slice(0, PROFILE_BOARD).map(e => ({
      tag: cleanTag(String(e.tag || '')), score: Math.round(e.score), time: profNum(e.time, 36000), at: profNum(e.at, 1e14), medal: Number.isInteger(e.medal) && e.medal >= -1 && e.medal <= 2 ? e.medal : -1 }));
  }
  return o;
}
const prof = { raw: undefined, data: null, dist: 0, lastX: null, lastZ: null };
function profGet() { // the live data; re-parsed if the stored string changed under us (reset, import)
  const raw = store.get(PROFILE_KEY);
  if (!prof.data || raw !== prof.raw) { let j = null; try { j = JSON.parse(raw || 'null'); } catch (e) {} prof.data = profClean(j && j.v === 1 ? j : null); prof.raw = raw; }
  return prof.data;
}
function profSave() { const raw = JSON.stringify(prof.data); store.set(PROFILE_KEY, raw); prof.raw = store.get(PROFILE_KEY); }
const profOn = () => !(typeof tut !== 'undefined' && tut.on); // the tutorial doesn't count
function profBump(map, key, cap = 300) { if (!safeKey(key)) return; if (map[key] || Object.keys(map).length < cap) map[key] = (map[key] || 0) + 1; }
function profTrick(t) { // a landed trick (from achTrick)
  try {
    if (!profOn() || !t || !t.counts) return;
    const d = profGet(), i = t.info || {};
    d.st.tricks++; d.st.spin = Math.max(d.st.spin, profNum(i.spinDeg, 1e5)); d.st.air = Math.max(d.st.air, profNum(i.air, 1e3));
    profBump(d.st.byTrick, String(t.name || '').slice(0, 60));
    profSave();
  } catch (e) {}
}
function profBail() { try { if (!profOn()) return; profGet().st.bails++; profSave(); } catch (e) {} }
function profLift() { try { if (!profOn()) return; profGet().st.lifts++; profSave(); } catch (e) {} }
function profFree() { // freeroam distance, summed from position every frame; flushed in profEnd
  try {
    if (prof.lastX !== null) { const dd = Math.hypot(P.x - prof.lastX, P.z - prof.lastZ); if (dd < 50) prof.dist += dd; }
    prof.lastX = P.x; prof.lastZ = P.z;
  } catch (e) {}
}
function profEnd(score, key, ranked) { // the end of a run. Returns { place, size, key } for a ranked park lap, else null
  let out = null;
  try {
    const dist = prof.dist; prof.dist = 0; prof.lastX = null;
    if (!profOn()) return null;
    const d = profGet(), st = d.st;
    st.runs++; st.time += profNum(run.time, 36000); st.air = Math.max(st.air, profNum(run.maxAir, 1e3));
    if (freeroam) { st.vert += profNum(run.vert, 1e6); st.dist += dist; }
    else if (ranked && !run.outOfBounds) {
      st.laps++; st.score += profNum(score, 1e9); profBump(st.byCourse, R.key, 50);
      if (score > 0) {
        const tag = cleanTag($('tagInput').value), e = { tag, score: Math.round(score), time: Math.round(run.time * 10) / 10, at: Date.now(), medal: medalFor(R, score) };
        const b = (d.lb[key] = d.lb[key] || []);
        let place = b.findIndex(x => x.score < e.score); if (place < 0) place = b.length; // older runs win ties
        b.splice(place, 0, e); b.length = Math.min(b.length, PROFILE_BOARD);
        out = { place: place < PROFILE_BOARD ? place + 1 : 0, size: b.length, key };
      }
    }
    profSave(); renderProfile();
  } catch (e) {}
  return out;
}
function profPlaceText(p) {
  const nm = RESORTS[p.key] ? RESORTS[p.key].name : p.key;
  return p.place ? (p.place === 1 ? `New #1 on your ${nm} board` : `You placed #${p.place} on your ${nm} board`) : `Outside the top ${PROFILE_BOARD} on your ${nm} board`;
}
function profFav(map) { let best = null; for (const k of Object.keys(map)) if (!best || map[k] > map[best]) best = k; return best; }
const profDate = at => at ? new Date(at).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: '2-digit' }) : '';
const profHours = s => s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor(s % 3600 / 60)}m` : fmtTime(s);
function profSummary() { // everything the screen and the card show, in one place
  const d = profGet(), st = d.st, L = careerLevel(), done = ACH_LIST.filter(a => achDone[a[0]]).length;
  const fc = profFav(st.byCourse), ft = profFav(st.byTrick), kit = KITS[kitKey] || KITS.tussock || { name: kitKey };
  const bests = ORDER.map(k => ({ key: k, name: RESORTS[k].name, best: store.int(bestKey(k)), board: (d.lb[k] || []).length }));
  return { tag: cleanTag($('tagInput').value), level: L, xp: career.data.xp, stars: careerStars(), tier: CAREER_TIERS[Math.min(CAREER_TIERS.length - 1, Math.floor((L - 1) / 4))],
    kit: kit.name, gear, done, total: ACH_LIST.length, st, bests,
    favCourse: fc && RESORTS[fc] ? RESORTS[fc].name : '', favTrick: ft || '' };
}
function profRows(s) {
  const st = s.st;
  return [['Laps', fmt(st.laps)], ['Tricks landed', fmt(st.tricks)], ['Biggest spin', st.spin ? Math.round(st.spin) + '°' : '–'], ['Biggest air', st.air ? st.air.toFixed(1) + 's' : '–'],
    ['Total score', fmt(st.score)], ['Total bails', fmt(st.bails)], ['Time ridden', profHours(st.time)],
    ['Freeroam vertical', fmt(st.vert) + ' m'], ['Freeroam distance', st.dist >= 1000 ? (st.dist / 1000).toFixed(1) + ' km' : Math.round(st.dist) + ' m'],
    ['Favourite course', s.favCourse || '–'], ['Favourite trick', s.favTrick || '–']];
}
const MEDAL_INK = ['#c98a4b', '#c9d1db', '#ffcf3d'];

/* ----- rider card: a canvas PNG summary ----- */
function drawRiderCard(cv) {
  const s = profSummary(), g = cv.getContext('2d'), W = cv.width = 960, H = cv.height = 540;
  const bg = g.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#0e2038'); bg.addColorStop(1, '#2a1a3a'); g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(255,255,255,.05)'; g.beginPath(); g.moveTo(0, H); g.lineTo(W * .35, H * .55); g.lineTo(W * .55, H * .8); g.lineTo(W * .8, H * .4); g.lineTo(W, H * .7); g.lineTo(W, H); g.fill();
  const f = (w, px) => `${w} ${px}px "Big Shoulders Display", "Barlow Semi Condensed", Impact, sans-serif`;
  g.textBaseline = 'alphabetic'; g.fillStyle = '#ff8240'; g.font = f(700, 22); g.fillText('SOUTHERN LAKES PARK LAPS', 48, 60);
  g.fillStyle = '#fff'; g.font = f(900, 120); g.fillText(s.tag, 44, 170);
  g.fillStyle = '#ffcf5a'; g.font = f(700, 34); g.fillText(`LEVEL ${s.level} · ${s.tier.toUpperCase()}`, 48, 220);
  g.fillStyle = '#c9d8ea'; g.font = f(700, 24); g.fillText(`${s.kit} kit · ${s.gear === 'ski' ? 'skis' : 'snowboard'} · ${s.done}/${s.total} achievements`, 48, 256);
  g.fillStyle = 'rgba(255,255,255,.55)'; g.font = f(700, 18); g.fillText('BEST SCORES', 48, 320);
  s.bests.forEach((b, i) => {
    const x = 48 + (i % 2) * 300, y = 360 + Math.floor(i / 2) * 56;
    g.fillStyle = '#c9d8ea'; g.font = f(700, 20); g.fillText(b.name.toUpperCase(), x, y);
    g.fillStyle = '#fff'; g.font = f(900, 30); g.fillText(b.best ? fmt(b.best) : '–', x, y + 30);
  });
  const rx = 660;
  g.fillStyle = 'rgba(255,255,255,.07)'; g.fillRect(rx, 300, 252, 190);
  g.fillStyle = 'rgba(255,255,255,.55)'; g.font = f(700, 18); g.fillText('FAVOURITE TRICK', rx + 18, 335);
  g.fillStyle = '#fff'; g.font = f(900, 30); g.fillText((s.favTrick || '–').slice(0, 18), rx + 18, 375, 216);
  g.fillStyle = 'rgba(255,255,255,.55)'; g.font = f(700, 18); g.fillText('LAPS · TRICKS', rx + 18, 420);
  g.fillStyle = '#fff'; g.font = f(900, 30); g.fillText(`${fmt(s.st.laps)} · ${fmt(s.st.tricks)}`, rx + 18, 460, 216);
  return cv;
}
function saveRiderCard() {
  const cv = drawRiderCard(document.createElement('canvas'));
  cv.toBlob(b => {
    if (!b) return;
    const a = document.createElement('a'), d = new Date(), pad = n => String(n).padStart(2, '0');
    a.href = URL.createObjectURL(b); a.download = `rider-card-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}.png`;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }, 'image/png');
}

/* ----- the Profile tab ----- */
function profEl(tag, cls, txt) { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
function renderProfile() {
  const root = $('profileBody'); if (!root) return;
  root.innerHTML = '';
  const s = profSummary(), d = profGet();
  const head = profEl('section', 'panel prof-head');
  head.append(profEl('div', 'eyebrow', 'Rider profile'), profEl('h2', 'pane-h prof-tag', s.tag));
  head.append(profEl('p', 'pane-p', `Level ${s.level} ${s.tier} · ${fmt(s.xp)} XP · ${s.stars} career stars`),
    profEl('p', 'pane-p', `${s.kit} kit on a ${s.gear === 'ski' ? 'pair of skis' : 'snowboard'}`));
  const ab = profEl('div', 'achbar'), ai = document.createElement('i'); ai.style.width = (s.done / s.total * 100) + '%'; ab.append(ai);
  head.append(profEl('div', 'fine', `${s.done} of ${s.total} achievements`), ab);
  const stats = profEl('div', 'stats prof-stats');
  for (const [k, v] of profRows(s)) { const c = profEl('div', 'stat'); c.append(profEl('span', null, k), profEl('b', 'num', v)); stats.append(c); }
  const boards = profEl('section', 'panel'); boards.append(profEl('h2', null, 'Local leaderboards'), profEl('p', 'fine', 'Your best 10 runs on each course, on this device. The online board is separate.'));
  const grid = profEl('div', 'prof-boards');
  for (const k of ORDER) {
    const col = profEl('div', 'prof-board'), list = d.lb[k] || [];
    col.append(profEl('h3', null, RESORTS[k].name));
    if (!list.length) col.append(profEl('p', 'fine', 'No runs yet.'));
    else {
      const ol = profEl('ol', 'tlist');
      list.forEach((e, i) => {
        const li = profEl('li'), l = profEl('span', null, `${i + 1}. ${e.tag}`), m = profEl('span', 'prof-m');
        if (e.medal >= 0) { const dot = profEl('i', 'medal'); dot.style.background = MEDAL_INK[e.medal]; dot.title = MEDAL[e.medal][0]; m.append(dot); }
        m.append(`${fmt(e.score)} · ${fmtTime(e.time)} · ${profDate(e.at)}`); li.append(l, m); ol.append(li);
      });
      col.append(ol);
    }
    grid.append(col);
  }
  boards.append(grid);
  const card = profEl('section', 'panel'); card.append(profEl('h2', null, 'Rider card'), profEl('p', 'fine', 'A shareable picture of your profile.'));
  const cv = document.createElement('canvas'); cv.id = 'riderCard'; cv.className = 'prof-card'; cv.setAttribute('aria-label', 'Rider card preview'); drawRiderCard(cv);
  const row = profEl('div', 'row'), sb = profEl('button', 'btn small primary', 'Save image'); sb.type = 'button'; sb.id = 'cardSave'; sb.addEventListener('click', saveRiderCard); row.append(sb);
  card.append(cv, row);
  root.append(head, stats, boards, card);
}
{ // showTab is wrapped so the screen is fresh however the tab is opened
  const base = showTab;
  showTab = t => { base(t); if (t === 'profile') renderProfile(); };
  renderProfile();
}
