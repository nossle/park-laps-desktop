// Challenges: portable codes and shared board.
'use strict';
/* ============================================================
   Challenges: portable codes everywhere, shared board on the web
   ============================================================ */
const B36 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
function cleanTag(t) { return (t || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12) || 'RIDER'; }
function checksum(s) { let h = 7; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 1296; return h.toString(36).toUpperCase().padStart(2, '0'); }
function makeCode(resortKey, score, tag) {
  const body = RESORTS[resortKey].code + Math.round(score / 10).toString(36).toUpperCase() + '-' + cleanTag(tag);
  return 'PL-' + body + '-' + checksum(body);
}
function parseCode(raw) {
  const s = (raw || '').toUpperCase().replace(/\s+/g, '');
  const m = /^PL-([CTRN])([0-9A-Z]{1,7})-([A-Z0-9]{1,12})-([0-9A-Z]{2})$/.exec(s);
  if (!m) return null;
  const body = m[1] + m[2] + '-' + m[3];
  if (checksum(body) !== m[4]) return null;
  const key = ORDER.find(k => RESORTS[k].code === m[1]);
  return { resort: key, score: parseInt(m[2], 36) * 10, tag: m[3], code: s };
}
const Net = { db: null, user: null, uid: null, unsub: null, list: [] };
async function initNet() {
  if (!window.claude || typeof window.claude.use !== 'function') return;
  try {
    const db = await window.claude.use('db'); if (!db) return;
    Net.db = db;
    try { Net.user = await window.claude.use('user'); Net.uid = Net.user ? await Net.user.id() : null; } catch (e) {}
    $('boardWrap').hidden = false;
    Net.unsub = db.collection('challenges').orderBy('created', 'desc').limit(40).onSnapshot(snap => {
      Net.list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      renderBoard();
    }, () => { $('boardWrap').hidden = true; });
  } catch (e) { Net.db = null; }
}
function renderBoard() {
  const el = $('board'); el.innerHTML = '';
  const rows = Net.list.filter(c => c && typeof c.code === 'string' && parseCode(c.code));
  if (!rows.length) { const e = document.createElement('div'); e.className = 'empty'; e.textContent = 'No open challenges yet. Ride a lap and post the first one.'; el.append(e); return; }
  for (const c of rows) {
    const p = parseCode(c.code);
    const b = document.createElement('button'); b.type = 'button'; b.className = 'board-row';
    const who = document.createElement('b'); who.textContent = p.tag;
    const pts = document.createElement('div'); pts.className = 'pts num'; pts.textContent = fmt(p.score);
    const meta = document.createElement('span');
    const best = Array.isArray(c.replies) ? c.replies.filter(r => r && typeof r.score === 'number').sort((a, b2) => b2.score - a.score)[0] : null;
    meta.textContent = RESORTS[p.resort].name + (best ? ` · top reply ${cleanTag(best.tag)} ${fmt(best.score)}` : ' · no replies yet');
    b.append(who, pts, meta);
    b.addEventListener('click', () => acceptChallenge(c.code, c.id));
    el.append(b);
  }
}
async function postChallenge(code) {
  if (!Net.db) return false;
  try {
    const p = parseCode(code);
    await Net.db.collection('challenges').doc(code.replace(/[^A-Z0-9-]/g, '')).set({ code, resort: p.resort, score: p.score, tag: p.tag, by: Net.uid || null, created: Date.now(), replies: [] });
    return true;
  } catch (e) { return false; }
}
async function postReply(ch, score) {
  if (!Net.db || !ch.id) return false;
  try {
    const ref = Net.db.collection('challenges').doc(ch.id);
    const snap = await ref.get(); if (!snap.exists) return false;
    const replies = Array.isArray(snap.data().replies) ? snap.data().replies.slice(-30) : [];
    replies.push({ tag: cleanTag($('tagInput').value), score, by: Net.uid || null, at: Date.now() });
    await ref.update({ replies });
    return true;
  } catch (e) { return false; }
}
function acceptChallenge(raw, id) {
  const p = parseCode(raw);
  if (!p) { $('codeErr').textContent = 'That code doesn’t look right. It should look like PL-C9NW-NOAH-4K.'; return; }
  $('codeErr').textContent = '';
  challenge = { ...p, id: id || (Net.list.find(c => c.code === p.code) || {}).id || null };
  selectResort(p.resort);
  startRun();
}

