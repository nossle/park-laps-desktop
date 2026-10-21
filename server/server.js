// Southern Lakes Park Laps: multiplayer relay and leaderboards.
// Riders in the same room (a course or freeroam mountain) see each other live; finished park laps
// post to a per-course leaderboard kept in leaderboard.json.
// Run with: npm install && npm start   (PORT defaults to 8787)
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = +process.env.PORT || 8787;
const ROOMS = new Set(['cardrona', 'treble', 'remarks', 'coronet', 'cardronaBig', 'trebleBig', 'remarksBig', 'coronetBig']);
const COURSES = new Set(['cardrona', 'treble', 'remarks', 'coronet']);
const BOARD_FILE = path.join(__dirname, 'leaderboard.json');
const MAX_PER_ROOM = 16;

let board = {};
try { board = JSON.parse(fs.readFileSync(BOARD_FILE, 'utf8')); } catch (e) { board = {}; }
let saveTimer = null;
const saveBoard = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => fs.writeFile(BOARD_FILE, JSON.stringify(board), () => {}), 500); };

const cleanName = n => String(n || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12) || 'RIDER';
const num = (v, lo, hi) => (typeof v === 'number' && isFinite(v) && v >= lo && v <= hi ? v : null);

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

// tiny per-address rate limit for score posts
const posts = new Map();
const allowPost = ip => { const now = Date.now(), t = (posts.get(ip) || []).filter(x => now - x < 60000); t.push(now); posts.set(ip, t); return t.length <= 10; };

const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const url = new URL(req.url, 'http://x');
  const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
  if (req.method === 'GET' && url.pathname === '/leaderboard') {
    const course = url.searchParams.get('course');
    if (!COURSES.has(course)) return send(400, { error: 'unknown course' });
    return send(200, { course, top: topScores(course) });
  }
  if (req.method === 'POST' && url.pathname === '/score') {
    if (!allowPost(req.socket.remoteAddress)) return send(429, { error: 'too many scores, slow down' });
    let body = '';
    req.on('data', c => { body += c; if (body.length > 2000) req.destroy(); });
    req.on('end', () => {
      let d; try { d = JSON.parse(body); } catch (e) { return send(400, { error: 'bad JSON' }); }
      const course = d.course, score = num(d.score, 0, 5e6), time = num(d.time, 5, 3600);
      if (!COURSES.has(course) || score === null || time === null) return send(400, { error: 'invalid score' });
      const rank = addScore(course, cleanName(d.name), Math.round(score), Math.round(time * 10) / 10, d.vip === true);
      send(200, { rank, top: topScores(course) });
    });
    return;
  }
  if (url.pathname === '/health') return send(200, { ok: true, riders: wss.clients.size });
  send(404, { error: 'not found' });
});

const wss = new WebSocketServer({ server, maxPayload: 4096 });
let nextId = 1;
const broadcast = (room, msg, except) => { const s = JSON.stringify(msg); for (const c of wss.clients) if (c !== except && c.room === room && c.readyState === 1) c.send(s); };
wss.on('connection', ws => {
  ws.id = nextId++; ws.room = null; ws.lastState = 0;
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (m.t === 'join') {
      if (!ROOMS.has(m.room)) return;
      const count = [...wss.clients].filter(c => c.room === m.room).length;
      if (count >= MAX_PER_ROOM) return ws.send(JSON.stringify({ t: 'full' }));
      if (ws.room) broadcast(ws.room, { t: 'leave', id: ws.id }, ws);
      ws.room = m.room; ws.name = cleanName(m.name);
      ws.gear = m.gear === 'ski' ? 'ski' : 'board'; ws.kit = String(m.kit || '').slice(0, 16);
      ws.vip = m.vip === true; // VIP riders show a gold star by their name
      ws.col = ws.kit === 'custom' && Array.isArray(m.col) && m.col.length === 5 && m.col.every(v => Number.isInteger(v) && v >= 0 && v <= 0xffffff) ? m.col : undefined;
      ws.send(JSON.stringify({ t: 'welcome', id: ws.id }));
      for (const c of wss.clients) if (c !== ws && c.room === ws.room) ws.send(JSON.stringify({ t: 'hello', id: c.id, name: c.name, gear: c.gear, kit: c.kit, vip: c.vip, col: c.col }));
      broadcast(ws.room, { t: 'hello', id: ws.id, name: ws.name, gear: ws.gear, kit: ws.kit, vip: ws.vip, col: ws.col }, ws);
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
server.listen(PORT, () => console.log(`Park Laps server on :${PORT}`));
