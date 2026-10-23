// Server hardening tests (plain node). Run with `npm test` or `node tests/server.test.js`.
// Starts server/server.js on a free port with a temp leaderboard, throws malformed input at it and
// asserts the process stays up and keeps serving. Needs the server's deps: (cd server && npm install).
const { spawn } = require('child_process');
const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const assert = require('assert');

let WebSocket;
try { WebSocket = require(path.join(__dirname, '..', 'server', 'node_modules', 'ws')); }
catch (e) { try { WebSocket = require('ws'); } catch (e2) { console.error('server tests need ws: run `cd server && npm install`'); process.exit(1); } }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'slpl-server-'));
const board = path.join(tmp, 'leaderboard.json');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let child, port, exited = null, out = '';

function start(env = {}) {
  return new Promise((resolve, reject) => {
    child = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'server.js')], { env: { ...process.env, PORT: '0', LEADERBOARD_FILE: board, ...env } });
    child.on('exit', (code, sig) => { exited = { code, sig }; });
    const onData = d => { out += d; const m = /on :(\d+)/.exec(out); if (m && !port) { port = +m[1]; resolve(); } };
    child.stdout.on('data', onData); child.stderr.on('data', d => { out += d; });
    setTimeout(() => reject(new Error('server did not start: ' + out)), 8000);
  });
}
function req(method, p, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({ port, host: '127.0.0.1', method, path: p, headers }, res => {
      let b = ''; res.on('data', c => b += c); res.on('end', () => { let j = null; try { j = JSON.parse(b); } catch (e) {} resolve({ status: res.statusCode, json: j, headers: res.headers }); });
    });
    r.on('error', e => resolve({ status: 0, error: e.code || e.message }));
    if (body !== undefined) r.write(body); r.end();
  });
}
function wsOpen() { return new Promise((resolve, reject) => { const ws = new WebSocket('ws://127.0.0.1:' + port); ws.on('open', () => resolve(ws)); ws.on('error', reject); }); }
const alive = () => assert.strictEqual(exited, null, 'server process died: ' + JSON.stringify(exited) + '\n' + out);
const health = async () => { alive(); const r = await req('GET', '/health'); assert.strictEqual(r.status, 200, 'health check failed'); return r.json; };

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('null / array / scalar / bad JSON websocket messages are ignored', async () => {
  const ws = await wsOpen(); ws.on('error', () => {});
  for (const m of ['null', '[]', '1', '"x"', '{bad json', '', '{"t":null}', '{"t":"join"}', '{"t":"join","room":{}}', '{"t":"s","f":null}']) ws.send(m);
  await sleep(150); await health(); assert.strictEqual(ws.readyState, 1, 'socket should survive junk messages'); ws.close();
});
test('oversized websocket frame does not kill the server', async () => {
  const ws = await wsOpen(); ws.on('error', () => {});
  const closed = new Promise(r => ws.on('close', r));
  ws.send('x'.repeat(5000));
  await Promise.race([closed, sleep(2000)]); await sleep(100); await health();
});
test('join / state relay still works between two riders', async () => {
  const a = await wsOpen(), b = await wsOpen(), got = [];
  b.on('message', d => got.push(JSON.parse(d)));
  a.send(JSON.stringify({ t: 'join', room: 'cardrona', name: 'amy' })); b.send(JSON.stringify({ t: 'join', room: 'cardrona', name: 'bo' }));
  await sleep(200); a.send(JSON.stringify({ t: 's', f: new Array(16).fill(1) })); await sleep(200);
  assert(got.some(m => m.t === 'welcome'), 'welcome'); assert(got.some(m => m.t === 'hello' && m.name === 'AMY'), 'hello'); assert(got.some(m => m.t === 's'), 'state');
  a.close(); b.close();
});
test('POST /score with null, array, scalar, bad JSON and empty bodies returns 400', async () => {
  for (const body of ['null', '[]', '5', '"s"', '{oops', '']) {
    const r = await req('POST', '/score', body, { 'Content-Type': 'application/json' });
    assert.strictEqual(r.status, 400, `body ${JSON.stringify(body)} -> ${r.status} ${r.error || ''}`);
    await health();
  }
});
test('oversized POST body is rejected and the server stays up', async () => {
  const r = await req('POST', '/score', JSON.stringify({ course: 'cardrona', junk: 'x'.repeat(5000) }));
  assert([413, 0].includes(r.status), 'status ' + r.status); await sleep(100); await health();
});
test('implausible scores are rejected, plausible ones accepted', async () => {
  const post = o => req('POST', '/score', JSON.stringify(o));
  // distinct clients are not available locally, so this test stays under the 10/min per-IP limit (used so far: 7)
  assert.strictEqual((await post({ course: 'cardrona', score: 9e9, time: 60 })).status, 400);
  assert.strictEqual((await post({ course: 'nope', score: 100, time: 60 })).status, 400);
  const ok = await post({ course: 'cardrona', name: 'tester', score: 12345, time: 61.234 });
  assert.strictEqual(ok.status, 200); assert.strictEqual(ok.json.rank, 1);
  const lb = await req('GET', '/leaderboard?course=cardrona'); assert.strictEqual(lb.json.top[0].name, 'TESTER');
});
test('per-IP rate limit on /score', async () => {
  let last; for (let i = 0; i < 12; i++) last = await req('POST', '/score', JSON.stringify({ course: 'cardrona', score: 1, time: 60 }));
  assert.strictEqual(last.status, 429);
});
test('leaderboard is written atomically (valid JSON, no temp files left)', async () => {
  for (let i = 0; i < 40 && !fs.existsSync(board); i++) await sleep(100);
  const j = JSON.parse(fs.readFileSync(board, 'utf8')); assert.strictEqual(j.cardrona[0].name, 'TESTER');
  assert.deepStrictEqual(fs.readdirSync(tmp).filter(f => f.endsWith('.tmp')), []);
});
test('CORS defaults to *', async () => { const r = await req('GET', '/health'); assert.strictEqual(r.headers['access-control-allow-origin'], '*'); });
test('CORS allowlist restricts origins when CORS_ORIGINS is set', async () => {
  const keep = { child, port, exited }; child = null; port = null; exited = null; out = '';
  await start({ CORS_ORIGINS: 'https://good.example', LEADERBOARD_FILE: path.join(tmp, 'other.json') });
  const good = await req('GET', '/health', undefined, { Origin: 'https://good.example' }), bad = await req('GET', '/health', undefined, { Origin: 'https://evil.example' });
  assert.strictEqual(good.headers['access-control-allow-origin'], 'https://good.example'); assert.strictEqual(bad.headers['access-control-allow-origin'], undefined);
  child.kill(); await sleep(100); ({ child, port, exited } = keep);
});

(async () => {
  let failed = 0;
  try { await start(); } catch (e) { console.error(e.message); process.exit(1); }
  for (const [name, fn] of tests) {
    try { await fn(); console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + String(e.message).split('\n').join('\n     ')); }
  }
  try { child.kill(); } catch (e) {}
  for (let i = 0; i < 30 && !exited; i++) await sleep(100);
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }); } catch (e) {}
  console.log(failed ? `\n${failed} server test(s) failed` : '\nall server tests passed');
  process.exit(failed ? 1 : 0);
})();
