// Live multiplayer and leaderboards.
'use strict';
/* ============================================================
   Live multiplayer and leaderboards (needs a Park Laps server: see server/ in the repo).
   Riders in the same course or freeroam mountain see each other; park laps post scores.
   ============================================================ */
const MP = { want: false, tries: 0, timer: 0, ws: null, url: store.get('slpl-server') || '', id: null, peers: new Map(), room: null, sendNext: 0 };
function mpStatus(text, ok) { const el = $('mpStatus'); el.textContent = text; el.className = 'fine' + (ok ? ' ok' : ''); }
function mpConnect(url, retry) {
  url = (url || '').trim();
  if (!/^wss?:\/\/[^\s]+$/.test(url)) { mpStatus('Enter a server address starting with ws:// or wss://'); return; }
  if (location.protocol === 'https:' && url.startsWith('ws://')) { mpDisconnect(); mpStatus('This page is secure (https), so it needs a secure server (wss://) address.'); return; }
  if (!retry) MP.tries = 0;
  mpDisconnect(true); MP.url = url; MP.want = true; store.set('slpl-server', url);
  mpStatus(retry ? `Reconnecting (try ${retry})…` : 'Connecting…');
  let ws; try { ws = new WebSocket(url); } catch (e) { MP.want = false; mpStatus("Couldn't open that address."); return; }
  MP.ws = ws; let failed = false;
  ws.onopen = () => { MP.tries = 0; mpStatus('Connected. Riders on the same course or mountain will appear.', true); $('mpBtn').textContent = 'Disconnect'; if (mode === 'play' && !tut.on) mpJoin(); };
  ws.onclose = () => {
    if (MP.ws !== ws) return;
    MP.ws = null; MP.room = null; mpClearPeers(); $('mpBtn').textContent = MP.want ? 'Stop' : 'Connect';
    if (!MP.want) { if (!failed) mpStatus('Offline'); return; }
    const n = ++MP.tries, wait = Math.min(30000, 1000 * 2 ** Math.min(n - 1, 5)); // 1s, 2s, 4s ... capped at 30s
    if (!failed) mpStatus(`Disconnected. Retrying in ${Math.round(wait / 1000)}s…`);
    clearTimeout(MP.timer); MP.timer = setTimeout(() => { if (MP.want && !MP.ws) mpConnect(url, n); }, wait);
  };
  ws.onerror = () => { failed = true; mpStatus("Couldn't reach the server. Check the address and that it's running."); }; // onclose keeps this message
  ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch (_) { return; } if (m && typeof m === 'object') mpMessage(m); };
}
function mpDisconnect(keepWant) { if (!keepWant) { MP.want = false; clearTimeout(MP.timer); } if (MP.ws) { const w = MP.ws; MP.ws = null; w.close(); } mpClearPeers(); MP.room = null; $('mpBtn').textContent = 'Connect'; }
const mpOpen = () => MP.ws && MP.ws.readyState === 1;
function mpJoin() {
  if (!mpOpen() || tut.on) return;
  if (MP.room !== R.key) mpClearPeers();
  MP.room = R.key;
  const col = kitKey === 'custom' ? ['hoodie', 'pants', 'hat', 'gear', 'mitt'].map(k => KITS.custom[k]) : undefined;
  MP.ws.send(JSON.stringify({ t: 'join', room: R.key, name: cleanTag($('tagInput').value), gear, kit: kitKey, vip, col, style: riderStyle }));
}
function mpLeave() { if (mpOpen() && MP.room) MP.ws.send(JSON.stringify({ t: 'leave' })); MP.room = null; mpClearPeers(); }
function mpSendFrame(f) { if (!mpOpen() || !MP.room || run.time < MP.sendNext) return; MP.sendNext = run.time + 1 / 12; MP.ws.send(JSON.stringify({ t: 's', f })); }
function nameTag(text, star) { // VIP riders get a gold star and a gold edge
  const tex = canvasTex(256, 64, (g, w, h) => {
    g.fillStyle = 'rgba(10,20,34,.75)'; g.fillRect(0, 0, w, h);
    if (star) { g.strokeStyle = '#ffcf5a'; g.lineWidth = 4; g.strokeRect(2, 2, w - 4, h - 4); }
    g.fillStyle = star ? '#ffcf5a' : '#f2f6fa'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '900 40px "Big Shoulders Display", Impact, sans-serif'; g.fillText((star ? '\u2605 ' : '') + text, w / 2, h / 2 + 2, w - 16);
  });
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true })); sp.scale.set(1.6, .4, 1); sp.position.y = 2.4; sp.renderOrder = 5; return sp;
}
function mpMessage(m) {
  if (m.t === 'welcome') MP.id = m.id;
  else if (m.t === 'hello' && m.id !== MP.id && !MP.peers.has(m.id)) {
    const okCol = Array.isArray(m.col) && m.col.length === 5 && m.col.every(v => Number.isInteger(v) && v >= 0 && v <= 0xffffff);
    const kit = m.kit === 'custom' && okCol ? { name: 'Custom', hoodie: m.col[0], pants: m.col[1], hat: m.col[2], gear: m.col[3], mitt: m.col[4] } : (m.kit !== 'custom' && typeof m.kit === 'string' && Object.hasOwn(KITS, m.kit) && KITS[m.kit]) || KITS.tussock;
    const rd = makeRider(m.gear === 'ski' ? 'ski' : 'board', kit, m.style); linearize(rd.root);
    rd.root.add(nameTag(m.name, m.vip === true)); rd.root.visible = false; scene.add(rd.root);
    MP.peers.set(m.id, { rd, gear: m.gear === 'ski' ? 'ski' : 'board', frames: [], name: m.name });
  } else if (m.t === 's') {
    const p = MP.peers.get(m.id); if (!p || !Array.isArray(m.f)) return;
    const now = performance.now() / 1000, f = m.f.slice(); f[0] = now;
    p.frames.push(f); if (p.frames.length > 8) p.frames.shift();
  } else if (m.t === 'leave') {
    const p = MP.peers.get(m.id); if (!p) return;
    dropPeer(p); MP.peers.delete(m.id);
  } else if (m.t === 'full') mpStatus('That room is full right now.');
}
function dropPeer(p) { scene.remove(p.rd.root); disposeObject(p.rd.root); } // rider meshes plus the name-tag sprite and its canvas texture
function mpClearPeers() { for (const p of MP.peers.values()) dropPeer(p); MP.peers.clear(); }
function updatePeers(dt) {
  if (!MP.peers.size) return;
  const t = performance.now() / 1000 - .12; // render slightly in the past so movement stays smooth between packets
  for (const p of MP.peers.values()) {
    if (p.frames.length < 2) continue;
    p.rd.root.visible = mode === 'play' && t - p.frames[p.frames.length - 1][0] < 3;
    if (p.rd.root.visible) applyFrame(p.rd, p.frames, t, dt, p.gear);
  }
}
const mpHttp = () => MP.url.replace(/^ws/, 'http').replace(/\/+$/, '');
async function postLeaderboard(score, time) {
  const el = $('lbList'); $('lbPanel').hidden = !MP.url; if (!MP.url) return;
  el.innerHTML = '<li>Posting your score…</li>';
  try {
    const res = await fetch(mpHttp() + '/score', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ course: R.key, name: cleanTag($('tagInput').value), score, time, vip }) });
    const d = await res.json();
    if (!res.ok) throw new Error(d.error || 'server error');
    $('lbTitle').textContent = `${R.name} leaderboard · you're #${d.rank}`;
    el.innerHTML = '';
    d.top.forEach((e, i) => { const li = document.createElement('li'); const a = document.createElement('span'); a.textContent = `${i + 1}. ${e.vip ? '\u2605 ' : ''}${e.name}`; if (e.vip) a.style.color = '#ffcf5a'; const b = document.createElement('span'); b.textContent = `${fmt(e.score)} · ${fmtTime(e.time)}`; li.append(a, b); el.append(li); });
  } catch (e) { el.innerHTML = ''; const li = document.createElement('li'); li.textContent = `Leaderboard unavailable: ${e.message}`; el.append(li); }
}

