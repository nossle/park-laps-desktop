// Southern Lakes Park Laps: multiplayer relay and leaderboards.
// Riders in the same room (a course or freeroam mountain) see each other live; finished park laps
// post to a per-course leaderboard kept in leaderboard.json.
// Run with: npm install && npm start   (PORT defaults to 8787; PORT=0 picks a free port)
// Env: PORT, LEADERBOARD_FILE, CORS_ORIGINS (comma-separated origins, default *), TRUST_PROXY=1 (use X-Forwarded-For).
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT !== undefined && process.env.PORT !== '' && isFinite(+process.env.PORT) ? +process.env.PORT : 8787;
const ROOMS = new Set(['cardrona', 'treble', 'remarks', 'coronet', 'cardronaBig', 'trebleBig', 'remarksBig', 'coronetBig']);
const COURSES = new Set(['cardrona', 'treble', 'remarks', 'coronet']);
const BOARD_FILE = process.env.LEADERBOARD_FILE || path.join(__dirname, 'leaderboard.json');
const MAX_PER_ROOM = 16;
const MAX_WS_PAYLOAD = 4096;   // bytes per websocket frame
const MAX_POST_BODY = 2000;    // bytes per POST /score body
const HEARTBEAT_MS = 30000;    // ping interval; a socket that misses a pong is terminated
const SCORE_WINDOW_MS = 60000, SCORE_POSTS_PER_WINDOW = 10;
const SCORE_MAX = 1e6, SCORE_PER_SEC_MAX = 50000, TIME_MIN = 5, TIME_MAX = 1800; // plausible lap bounds
const CORS = (process.env.CORS_ORIGINS || '*').split(',').map(s => s.trim()).filter(Boolean);
const TRUST_PROXY = process.env.TRUST_PROXY === '1';

const log = (...a) => console.log(new Date().toISOString(), ...a);
// Backstop: a bug must never take the relay down for every rider.
process.on('uncaughtException', e => console.error(new Date().toISOString(), 'uncaughtException:', e && e.stack || e));
process.on('unhandledRejection', e => console.error(new Date().toISOString(), 'unhandledRejection:', e && e.stack || e));

let board = {};
try { const b = JSON.parse(fs.readFileSync(BOARD_FILE, 'utf8')); if (b && typeof b === 'object' && !Array.isArray(b)) board = b; } catch (e) { board = {}; }
let saveTimer = null;
function writeBoard() { // temp file + rename so a crash mid-write can't leave a truncated leaderboard.json
  const tmp = BOARD_FILE + '.' + process.pid + '.tmp';
  fs.writeFile(tmp, JSON.stringify(board), err => {
    if (err) return console.error('leaderboard write failed:', err.message);
    fs.rename(tmp, BOARD_FILE, err2 => { if (err2) { console.error('leaderboard rename failed:', err2.message); fs.unlink(tmp, () => {}); } });
  });
}
const saveBoard = () => { clearTimeout(saveTimer); saveTimer = setTimeout(writeBoard, 500); };

const cleanName = n => String(n || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12) || 'RIDER';
const num = (v, lo, hi) => (typeof v === 'number' && isFinite(v) && v >= lo && v <= hi ? v : null);
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);

function topScores(course) { return (board[course] || []).slice(0, 10); }
function addScore(course, name, score, time, vip) {
  const list = board[course] = board[course] || [];
  const prev = list.find(e => e.name === name);
  if (prev && prev.score >= score) return list.indexOf(prev) + 1;
  if (prev) list.splice(list.indexOf(prev), 1);
  list.push({ name, score, time, vip, at: Date.now() });
  list.sort((a, b) => b.score - a.score || a.time - b.time);
  board[course] = list.slice(0, 100);
  saveBoard();
  return board[course].findIndex(e => e.name === name) + 1;
}

// per-address rate limit for score posts; stale addresses are pruned so the map can't grow without bound
const posts = new Map();
const allowPost = ip => { const now = Date.now(), t = (posts.get(ip) || []).filter(x => now - x < SCORE_WINDOW_MS); t.push(now); posts.set(ip, t); return t.length <= SCORE_POSTS_PER_WINDOW; };
const prunePosts = () => { const now = Date.now(); for (const [ip, t] of posts) if (!t.length || now - t[t.length - 1] >= SCORE_WINDOW_MS) posts.delete(ip); };
const clientIp = req => {
  if (TRUST_PROXY) { const xf = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim(); if (xf) return xf; }
  return req.socket.remoteAddress || 'unknown';
};

const server = http.createServer((req, res) => {
  const origin = req.headers.origin;
  if (CORS.includes('*')) res.setHeader('Access-Control-Allow-Origin', '*');
  else { res.setHeader('Vary', 'Origin'); if (origin && CORS.includes(origin)) res.setHeader('Access-Control-Allow-Origin', origin); }
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  let url; try { url = new URL(req.url, 'http://x'); } catch (e) { res.writeHead(400); return res.end(); }
  const send = (code, obj) => { if (res.headersSent || res.writableEnded) return; res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
  if (req.method === 'GET' && url.pathname === '/leaderboard') {
    const course = url.searchParams.get('course');
    if (!COURSES.has(course)) return send(400, { error: 'unknown course' });
    return send(200, { course, top: topScores(course) });
  }
  if (req.method === 'POST' && url.pathname === '/score') {
    if (!allowPost(clientIp(req))) return send(429, { error: 'too many scores, slow down' });
    let body = '', tooBig = false;
    req.on('data', c => {
      if (tooBig) return;
      body += c;
      if (body.length > MAX_POST_BODY) { tooBig = true; send(413, { error: 'body too large' }); req.destroy(); }
    });
    req.on('error', () => {});
    req.on('end', () => {
      if (tooBig) return;
      let d; try { d = JSON.parse(body); } catch (e) { return send(400, { error: 'bad JSON' }); }
      if (!isObj(d)) return send(400, { error: 'invalid score' });
      const course = d.course, score = num(d.score, 0, SCORE_MAX), time = num(d.time, TIME_MIN, TIME_MAX);
      if (typeof course !== 'string' || !COURSES.has(course) || score === null || time === null || score > time * SCORE_PER_SEC_MAX) return send(400, { error: 'invalid score' });
      const rank = addScore(course, cleanName(d.name), Math.round(score), Math.round(time * 10) / 10, d.vip === true);
      send(200, { rank, top: topScores(course) });
    });
    return;
  }
  if (url.pathname === '/health') return send(200, { ok: true, riders: wss.clients.size });
  send(404, { error: 'not found' });
});
server.on('clientError', (err, sock) => { try { sock.destroy(); } catch (e) {} });

const wss = new WebSocketServer({ server, maxPayload: MAX_WS_PAYLOAD });
wss.on('error', e => console.error('wss error:', e && e.message));
let nextId = 1;
const safeSend = (c, s) => { if (c.readyState === 1) { try { c.send(s); } catch (e) {} } };
const broadcast = (room, msg, except) => { const s = JSON.stringify(msg); for (const c of wss.clients) if (c !== except && c.room === room) safeSend(c, s); };
wss.on('connection', ws => {
  ws.id = nextId++; ws.room = null; ws.lastState = 0; ws.alive = true;
  ws.on('error', () => {}); // oversized frames and malformed protocol bytes land here; the socket closes itself
  ws.on('pong', () => { ws.alive = true; });
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (!isObj(m)) return;
    if (m.t === 'join') {
      if (typeof m.room !== 'string' || !ROOMS.has(m.room)) return;
      let count = 0; for (const c of wss.clients) if (c !== ws && c.room === m.room) count++;
      if (count >= MAX_PER_ROOM) return safeSend(ws, JSON.stringify({ t: 'full' }));
      if (ws.room) broadcast(ws.room, { t: 'leave', id: ws.id }, ws);
      ws.room = m.room; ws.name = cleanName(m.name);
      ws.gear = m.gear === 'ski' ? 'ski' : 'board'; ws.kit = String(m.kit || '').slice(0, 16);
      ws.style = ['park', 'racer', 'suit', 'pack'].includes(m.style) ? m.style : 'park'; ws.vip = m.vip === true; // VIP riders show a gold star by their name
      ws.col = ws.kit === 'custom' && Array.isArray(m.col) && m.col.length === 5 && m.col.every(v => Number.isInteger(v) && v >= 0 && v <= 0xffffff) ? m.col : undefined;
      safeSend(ws, JSON.stringify({ t: 'welcome', id: ws.id }));
      for (const c of wss.clients) if (c !== ws && c.room === ws.room) safeSend(ws, JSON.stringify({ t: 'hello', id: c.id, name: c.name, gear: c.gear, kit: c.kit, style: c.style, vip: c.vip, col: c.col }));
      broadcast(ws.room, { t: 'hello', id: ws.id, name: ws.name, gear: ws.gear, kit: ws.kit, style: ws.style, vip: ws.vip, col: ws.col }, ws);
    } else if (m.t === 's' && ws.room && Array.isArray(m.f) && m.f.length === 16 && m.f.every(v => typeof v === 'number' && isFinite(v))) {
      const now = Date.now(); if (now - ws.lastState < 60) return; ws.lastState = now; // ~15 Hz cap
      broadcast(ws.room, { t: 's', id: ws.id, f: m.f }, ws);
    } else if (m.t === 'leave' && ws.room) {
      broadcast(ws.room, { t: 'leave', id: ws.id }, ws); ws.room = null;
    } else if (m.t === 'trick' && ws.room && typeof m.name === 'string') {
      broadcast(ws.room, { t: 'trick', id: ws.id, name: m.name.slice(0, 60) }, ws);
    }
  });
  ws.on('close', () => { if (ws.room) broadcast(ws.room, { t: 'leave', id: ws.id }); });
});

// Heartbeat: dead sockets (closed laptop, dropped wifi) would otherwise hold room slots forever.
const heartbeat = setInterval(() => {
  for (const c of wss.clients) {
    if (!c.alive) { c.terminate(); continue; }
    c.alive = false; try { c.ping(); } catch (e) {}
  }
  prunePosts();
}, HEARTBEAT_MS);
heartbeat.unref();
wss.on('close', () => clearInterval(heartbeat));

function shutdown() { clearTimeout(saveTimer); try { const tmp = BOARD_FILE + '.' + process.pid + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(board)); fs.renameSync(tmp, BOARD_FILE); } catch (e) {} process.exit(0); }
if (require.main === module) { process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown); }

server.listen(PORT, () => log(`Park Laps server on :${server.address().port}`));
module.exports = { server, wss };
