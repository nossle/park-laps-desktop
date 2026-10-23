// Smoke tests for Southern Lakes Park Laps. Run with `npm test`.
// Loads the built page (app/index.html) in a hidden, muted, offline Electron window, freezes requestAnimationFrame
// and steps frame() by hand, then drives the game through its globals. Exit code 0 = all passed.
const { app, BrowserWindow, session } = require('electron');
const path = require('path');
const fs = require('fs');

const STEP_MS = 16;            // simulated time per frame()
const MAX_INDEX_BYTES = 4e6;     // app/index.html embeds four terrain grids; packed they are ~1 MB each at most
const LOAD_BUDGET_MS = 15000;   // freeroam entry, first time (terrain bake); software GL machines are slower than real ones
const RELOAD_BUDGET_MS = 5000;  // re-entering the same mountain reuses the baked terrain
const SCENARIO_TIMEOUT = 90000; // wall-clock budget for one scenario
const T0 = Date.now();

// Never show in the dock or take focus, and never make a sound.
app.commandLine.appendSwitch('mute-audio');
app.commandLine.appendSwitch('autoplay-policy', 'user-gesture-required');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
if (process.platform === 'darwin' && app.dock) app.dock.hide();

const problems = [];   // errors seen anywhere (console.error, uncaught, failed loads)
let current = 'boot';
const results = [];

function note(kind, msg) { problems.push({ scenario: current, kind, msg: String(msg).slice(0, 400) }); }

async function main() {
  const ses = session.fromPartition('smoke-' + process.pid); // in-memory: never touches the player's saved bests
  // Offline: allow only the local file; block everything else and remember it.
  const blocked = [];
  ses.webRequest.onBeforeRequest((d, cb) => {
    if (d.url.startsWith('file://') || d.url.startsWith('devtools://') || d.url.startsWith('data:') || d.url.startsWith('blob:')) return cb({});
    blocked.push(d.url); cb({ cancel: true });
  });

  const win = new BrowserWindow({
    show: false, width: 640, height: 360, focusable: false, skipTaskbar: true,
    webPreferences: { session: ses, contextIsolation: true, sandbox: true, backgroundThrottling: false, autoplayPolicy: 'user-gesture-required' }
  });
  win.webContents.setAudioMuted(true);
  const wc = win.webContents;
  wc.on('console-message', (e, level, message) => {
    // Electron 33 passes (event, level, message, line, sourceId); newer versions pass one details object on the event.
    const lvl = typeof level === 'number' ? level : e.level, msg = typeof message === 'string' ? message : e.message;
    if (lvl === 3 || lvl === 'error') note('console.error', msg);
  });
  wc.on('render-process-gone', (e, d) => note('crash', d.reason));
  wc.on('did-fail-load', (e, code, desc, url) => note('load-fail', `${desc} ${url}`));
  // Freeze the game's own loop before any page script runs; frame() is stepped manually.
  wc.on('dom-ready', () => { wc.executeJavaScript(`
    window.__raf = []; window.requestAnimationFrame = f => { window.__raf.push(f); return window.__raf.length; };
    window.addEventListener('error', e => console.error('uncaught: ' + (e.error && e.error.stack || e.message)));
    window.addEventListener('unhandledrejection', e => console.error('unhandled rejection: ' + (e.reason && e.reason.stack || e.reason)));
  `).catch(() => {}); });

  await Promise.race([win.loadFile(path.join(__dirname, '..', 'app', 'index.html')), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout loading app/index.html')), 30000))]);
  const ev = code => wc.executeJavaScript(code, true);
  // Wait for boot() (runs after fonts are ready) to register its first frame.
  await waitFor(() => ev('window.__raf.length > 0 && typeof frame === "function" && mode === "menu"'), 20000, 'game boot');
  await ev(`Sfx.on = false; Music.on = false; Music.start = () => {}; Sfx.init = () => {}; vip = true; qualityKey = qualityKey; 0`);

  // Test helpers living in the page.
  await ev(`
    // Drawing dominates the run time in software GL, so only draw every 15th stepped frame (and the first of each
    // step() call): enough to catch shader or render-path errors without paying for every simulated frame.
    const realRender = renderScene;
    window.renderScene = (now, dt) => { if (T.draw) realRender(now, dt); };
    window.T = {
      draw: true,
      now: performance.now() + 1000,
      bad: [],
      check(tag) {
        const f = v => Number.isFinite(v), bad = [];
        for (const k of ['x', 'y', 'z', 's', 'vx', 'vy', 'vz', 'th']) if (k in P && !f(P[k])) bad.push('P.' + k + '=' + P[k]);
        for (const k of ['x', 'y', 'z']) if (!f(camera.position[k])) bad.push('camera.' + k + '=' + camera.position[k]);
        if (P.q && ![P.q.x, P.q.y, P.q.z, P.q.w].every(f)) bad.push('P.q');
        if (bad.length) { T.bad.push(tag + ': ' + bad.join(', ')); return false; }
        return true;
      },
      // Step n frames; script(i, seconds) may change inputs. Stops early if stop() returns true or NaN appears.
      step(n, script, stop) {
        const keysSet = keys;
        for (let i = 0; i < n; i++) {
          T.now += ${STEP_MS};
          T.draw = i % 15 === 0;
          if (script) script(i, i * ${STEP_MS} / 1000, keysSet);
          frame(T.now);
          window.__raf.length = 0;
          if (!T.check('frame ' + i)) return { frames: i + 1, nan: true };
          if (stop && stop()) return { frames: i + 1, stopped: true };
        }
        return { frames: n };
      }
    };
    0`);

  async function scenario(name, fn) {
    if (process.env.SMOKE_ONLY && !new RegExp(process.env.SMOKE_ONLY).test(name)) return; // e.g. SMOKE_ONLY='gamepad|blur' npm test
    current = name;
    const before = problems.length, t = Date.now();
    let status = 'PASS', detail = '';
    try {
      detail = (await Promise.race([fn(), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout after ' + SCENARIO_TIMEOUT / 1000 + 's')), SCENARIO_TIMEOUT))])) || '';
    } catch (e) { status = 'FAIL'; detail = e.message; }
    const bad = await ev('T.bad.splice(0)').catch(() => []);
    if (bad.length) { status = 'FAIL'; detail = (detail ? detail + '; ' : '') + 'NaN: ' + bad[0]; }
    if (problems.length > before) { status = 'FAIL'; detail = (detail ? detail + '; ' : '') + problems.slice(before).map(p => p.kind + ': ' + p.msg).join(' | '); }
    results.push({ name, status, ms: Date.now() - t, detail });
    // keep going from a clean slate
    if (status === 'FAIL') await ev(`try { freeroam = false; lift = null; goMenu(); } catch (e) {} 0`).catch(() => {});
  }
  const assert = (c, m) => { if (!c) throw new Error(m); };
  const mode = () => ev('mode');

  await scenario('build size', async () => {
    const size = fs.statSync(path.join(__dirname, '..', 'app', 'index.html')).size;
    assert(size < MAX_INDEX_BYTES, `app/index.html is ${(size / 1e6).toFixed(1)} MB (limit ${MAX_INDEX_BYTES / 1e6} MB)`);
    for (const f of ['fonts/big-shoulders-display-900-latin.woff2', 'fonts/OFL-BigShoulders.txt']) assert(fs.existsSync(path.join(__dirname, '..', 'app', f)), 'missing app/' + f);
    return `index.html ${(size / 1e6).toFixed(2)} MB`;
  });

  await scenario('boot to menu', async () => {
    assert(await mode() === 'menu', 'mode is not menu');
    const info = await ev(`({ kits: Object.keys(KITS).length, resorts: Object.keys(RESORTS).length, mtns: Object.keys(MOUNTAINS).length, menuShown: !$('menu').hidden })`);
    assert(info.menuShown, 'menu is hidden');
    assert(info.kits > 0 && info.resorts > 0 && info.mtns > 0, 'empty KITS/RESORTS/MOUNTAINS');
    const r = await ev('T.step(30)'); assert(!r.nan, 'NaN while idle on menu');
    assert(await mode() === 'menu', 'left menu by itself');
  });

  // Park courses: ride with injected input until the lap ends in results (or a sim-time cap).
  const parks = await ev(`Object.keys(RESORTS).filter(k => !RESORTS[k].big)`);
  for (const key of parks) {
    await scenario('park: ' + key, async () => {
      await ev(`selected = ${JSON.stringify(key)}; startRun(); 0`);
      assert(await mode() === 'play', 'startRun did not enter play, mode=' + await mode());
      // Ride with a little weaving, a jump and a grab every few seconds, steering back toward the centre line so the
      // rider stays on the course; 20 s of that, then keep going (tucked) until the lap ends.
      const ride = `(i, s, k) => {
        const ph = s % 6;
        k.clear();
        const tx = 3 * Math.sin(s * .8);                  // weave about the centre line
        const want = Math.max(-.35, Math.min(.35, -(P.x - tx) * .06)); // heading that drifts back toward the line
        const err = want - P.th;
        if (err > .04) k.add('KeyD'); else if (err < -.04) k.add('KeyA');
        if (s < 20) { if (ph > 2 && ph < 2.4) k.add('Space'); if (ph > 2.4 && ph < 3.4) k.add('KeyJ'); }
        else k.add('KeyW');
      }`;
      const r = await ev(`T.step(${Math.round(130000 / STEP_MS)}, ${ride}, () => mode === 'results')`);
      const r2 = await ev(`({ mode, finished: !!P.finished, oob: !!run.outOfBounds, time: run.time, z: P.z, x: P.x, score: run.score })`);
      // The lap must end in results (finished or not), not hang.
      assert(r2.mode === 'results', `run never reached results (z=${Math.round(r2.z)}, t=${r2.time.toFixed(1)}s)`);
      await ev('goMenu(); 0');
      return `${r2.finished ? 'finished' : r2.oob ? 'out of bounds' : 'ended'} after ${r2.time.toFixed(0)}s (z ${Math.round(r2.z)}, x ${r2.x.toFixed(0)}), score ${r2.score}`;
    });
  }

  // Freeroam on each mountain: ride, lift, respawn.
  const mtns = await ev(`Object.keys(MOUNTAINS)`);
  let loadNote = '';
  for (const mk of mtns) {
    await scenario('freeroam: ' + mk, async () => {
      const t0 = Date.now();
      await ev(`startFreeroam(${JSON.stringify(mk)}); 0`);
      await waitFor(() => ev(`mode === 'play'`), 30000, 'freeroam load');
      const loadMs = Date.now() - t0;
      assert(loadMs < LOAD_BUDGET_MS, `freeroam load took ${loadMs} ms (budget ${LOAD_BUDGET_MS})`);
      loadNote = `load ${loadMs} ms`;
      const lifts = await ev('bigLifts.length'); assert(lifts > 0, 'no lifts on ' + mk);
      await ev(`freeLift = bigLifts[0].name; respawnTop(); 0`); // first lift
      let r = await ev(`T.step(${Math.round(10000 / STEP_MS)}, (i, s, k) => { k.clear(); k.add(Math.sin(s) > 0 ? 'KeyD' : 'KeyA'); if (s > 4 && s < 4.4) k.add('Space'); })`);
      assert(!r.nan, 'NaN while riding');
      assert(await mode() === 'play', 'left play mode while riding: ' + await mode());
      await ev(`keys.clear(); startLift(bigLifts[0]); 0`);
      assert(await mode() === 'lift', 'startLift did not enter lift mode, mode=' + await mode());
      await ev(`lift.skip = true; 0`);
      r = await ev(`T.step(${Math.round(30000 / STEP_MS)}, null, () => mode !== 'lift')`);
      assert(!r.nan, 'NaN on lift');
      assert(await mode() === 'play', 'lift ride never finished, mode=' + await mode());
      await ev('respawnTop(); 0');
      r = await ev(`T.step(120)`); assert(!r.nan, 'NaN after respawn');
      const fin = await ev(`T.check('end') && Number.isFinite(rider.root.position.x)`);
      assert(fin, 'non-finite state after respawn');
      await ev('endRun(); 0'); // leaves results
      await ev('goMenu(); 0');
      // second entry reuses the cached bake
      const t1 = Date.now();
      await ev(`startFreeroam(${JSON.stringify(mk)}); 0`);
      await waitFor(() => ev(`mode === 'play'`), 30000, 'freeroam reload');
      const again = Date.now() - t1;
      assert(again < RELOAD_BUDGET_MS, `freeroam re-entry took ${again} ms (budget ${RELOAD_BUDGET_MS})`);
      await ev('endRun(); goMenu(); 0');
      return `${loadNote}, re-entry ${again} ms`;
    });
  }

  await scenario('bail and recovery', async () => {
    await ev(`selected = 'cardrona'; startRun(); 0`);
    await ev(`T.step(120, (i, s, k) => { k.add('KeyW'); })`);
    await ev('doBail(); 0');
    assert(await ev(`P.state`) === 'bail', 'doBail did not set bail state');
    const bails = await ev('run.bails'); assert(bails === 1, 'run.bails=' + bails);
    let r = await ev(`T.step(${Math.round(6000 / STEP_MS)}, null, () => P.state !== 'bail')`);
    assert(!r.nan, 'NaN in bail');
    assert(await ev(`P.state`) !== 'bail', 'never recovered from bail');
    r = await ev(`T.step(120)`); assert(!r.nan, 'NaN after recovery');
    assert(await mode() === 'play', 'not playing after bail, mode=' + await mode());
    await ev('goMenu(); 0');
  });

  await scenario('pause / resume', async () => {
    await ev(`selected = 'cardrona'; startRun(); 0`);
    await ev('T.step(60)');
    const z0 = await ev('P.z');
    await ev('togglePause(); 0');
    assert(await mode() === 'paused' && await ev(`!$('pause').hidden`), 'did not pause');
    await ev('T.step(60)');
    assert(await ev('P.z') === z0, 'player moved while paused');
    await ev('togglePause(); 0');
    assert(await mode() === 'play' && await ev(`$('pause').hidden`), 'did not resume');
    await ev('T.step(60)');
    assert(await ev('P.z') !== z0, 'player did not move after resume');
    await ev('goMenu(); 0');
  });

  await scenario('gear and rider rebuild', async () => {
    await ev(`selected = 'cardrona'; startRun(); 0`);
    const kits = await ev(`Object.keys(KITS)`);
    for (const g of ['ski', 'board']) {
      await ev(`gear = ${JSON.stringify(g)}; rebuildRider(); 0`);
      const r = await ev('T.step(30)'); assert(!r.nan, 'NaN after switching to ' + g);
      assert(await ev(`rider.root.parent === scene && Number.isFinite(rider.root.position.y)`), 'rider not in scene as ' + g);
    }
    for (const k of kits) {
      await ev(`kitKey = ${JSON.stringify(k)}; rebuildRider(); 0`);
      const r = await ev('T.step(3)'); assert(!r.nan, 'NaN with kit ' + k);
    }
    // the same buttons the player clicks
    await ev(`document.querySelector('[data-gear="ski"]').click(); document.querySelector('[data-gear="board"]').click(); 0`);
    await ev('goMenu(); 0');
  });

  await scenario('menu tabs', async () => {
    for (const t of await ev(`[...document.querySelectorAll('[data-tab]')].map(b => b.dataset.tab)`)) await ev(`showTab(${JSON.stringify(t)}); 0`);
    const r = await ev('T.step(10)'); assert(!r.nan, 'NaN after tabs');
  });

  // ---- input: gamepad, modifier keys, blur ----
  const padSetup = `
    window.FP = { connected: true, index: 0, id: 'Fake pad (STANDARD GAMEPAD)', mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    navigator.getGamepads = () => [window.FP, null, null, null];
    window.press = (i, n = 1) => { for (let k = 0; k < n; k++) { FP.buttons[i].pressed = true; T.now += 60; padPoll(T.now); FP.buttons[i].pressed = false; T.now += 60; padPoll(T.now); } };
    0`;
  const BTN = { a: 0, b: 1, lb: 4, rb: 5, start: 9, up: 12, down: 13 };

  await scenario('gamepad: menu -> run -> pause -> resume', async () => {
    await ev(padSetup);
    await ev(`showTab('park'); 0`);
    await ev(`T.now += 2000; padPoll(T.now); T.now += 600; padPoll(T.now); 0`);
    // the first-launch tutorial offer is on top: B declines it
    if (await ev(`!$('tutOffer').hidden`)) {
      await ev(`press(${BTN.b})`);
      assert(await ev(`$('tutOffer').hidden`), 'B did not dismiss the tutorial offer: ' + await ev(`JSON.stringify({l: uiLayer() && uiLayer().id, cur: uiCur && uiCur.id, since: uiSince, now: T.now, prev: padPrev, n: connectedPads().length, mode})`));
    }
    await ev(`press(${BTN.down})`); // first press focuses the selected tab
    assert(await ev(`document.activeElement && document.activeElement.dataset.tab === 'park'`), 'first D-pad press did not focus the Park tab');
    let reached = false;
    for (let i = 0; i < 25 && !reached; i++) { await ev(`press(${BTN.down})`); reached = await ev(`document.activeElement && document.activeElement.id === 'dropIn'`); }
    assert(reached, 'D-pad down never reached Drop in, focus on ' + await ev(`document.activeElement && (document.activeElement.id || document.activeElement.className)`));
    assert(await ev(`document.documentElement.classList.contains('nav-on')`), 'focus ring class missing');
    await ev(`T.now += 600; padPoll(T.now); press(${BTN.a})`);
    assert(await mode() === 'play', 'A on Drop in did not start the run, mode=' + await mode());
    await ev('T.step(30)');
    await ev(`press(${BTN.start})`);
    assert(await mode() === 'paused' && await ev(`!$('pause').hidden`), 'Start did not pause');
    await ev(`press(${BTN.start})`);
    assert(await mode() === 'play' && await ev(`$('pause').hidden`), 'Start did not resume');
    // pause, then B resumes; Menu asks for confirmation first
    await ev(`press(${BTN.start}); T.now += 600; padPoll(T.now); press(${BTN.b})`);
    assert(await mode() === 'play', 'B did not resume from pause');
    await ev(`press(${BTN.start}); T.now += 600; padPoll(T.now); 0`);
    await ev(`$('quitBtn').focus(); press(${BTN.a})`);
    assert(await mode() === 'paused', 'Menu left the run without confirmation');
    await ev(`press(${BTN.a})`);
    assert(await mode() === 'menu', 'second A did not confirm leaving, mode=' + await mode());
    // LB/RB switch menu tabs
    await ev(`T.now += 600; padPoll(T.now); press(${BTN.rb})`);
    assert(await ev(`document.querySelector('[data-tab][aria-selected="true"]').dataset.tab`) === 'free', 'RB did not switch tab');
    await ev(`press(${BTN.lb})`);
    // Start on the menu drops in
    await ev(`press(${BTN.start})`);
    assert(await mode() === 'play', 'Start on the menu did not drop in');
    await ev(`press(${BTN.start}); $('quitBtn').click(); $('quitBtn').click(); 0`);
    await ev(`FP.connected = false; navigator.getGamepads = () => []; 0`);
  });

  await scenario('gamepad disconnect pauses', async () => {
    await ev(`selected = 'cardrona'; startRun(); 0`);
    await ev(`window.dispatchEvent(new Event('gamepaddisconnected')); 0`);
    assert(await mode() === 'paused' && await ev(`!$('pauseNote').hidden`), 'disconnect did not pause with a note');
    await ev('togglePause(); goMenu(); 0');
  });

  await scenario('Meta+S leaves no key held', async () => {
    await ev(`selected = 'cardrona'; startRun(); 0`);
    await ev(`window.dispatchEvent(new KeyboardEvent('keydown', { code: 'MetaLeft', key: 'Meta', metaKey: true }));
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyS', key: 's', metaKey: true }));
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'MetaLeft', key: 'Meta' })); 0`);
    assert(await ev('keys.size') === 0, 'keys held after Meta+S: ' + await ev('[...keys]'));
    // a key already held when Cmd goes down is released with it
    await ev(`window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyD', key: 'd' }));
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'MetaRight', key: 'Meta', metaKey: true }));
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'MetaRight', key: 'Meta' })); 0`);
    assert(await ev('keys.size') === 0, 'KeyD stuck after Meta');
    await ev(`window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyS', key: 's' })); 0`);
    assert(await ev(`keys.has('KeyS')`), 'plain S no longer registers');
    await ev('keys.clear(); goMenu(); 0');
  });

  await scenario('blur auto-pauses', async () => {
    await ev(`selected = 'cardrona'; startRun(); 0`);
    await ev('T.step(20)');
    await ev(`window.dispatchEvent(new Event('blur')); 0`);
    assert(await mode() === 'paused' && await ev(`!$('pause').hidden && !$('pauseNote').hidden`), 'blur did not pause in play');
    await ev('togglePause(); 0');
    assert(await ev(`$('pauseNote').hidden`), 'note stayed after resume');
    await ev('goMenu(); 0');
    await ev(`window.dispatchEvent(new Event('blur')); 0`);
    assert(await mode() === 'menu', 'blur on the menu changed mode');
  });

  report(blocked);
}

function waitFor(fn, ms, what) {
  return new Promise((resolve, reject) => {
    const end = Date.now() + ms;
    const tick = async () => {
      try { if (await fn()) return resolve(); } catch (e) {}
      if (Date.now() > end) return reject(new Error('timeout waiting for ' + what));
      setTimeout(tick, 100);
    };
    tick();
  });
}

function report(blocked) {
  const w = Math.max(...results.map(r => r.name.length));
  const lines = results.map(r => `${r.status === 'PASS' ? ' PASS' : ' FAIL'}  ${r.name.padEnd(w)}  ${(r.ms / 1000).toFixed(1).padStart(5)}s${r.detail ? '  ' + r.detail : ''}`);
  const failed = results.filter(r => r.status !== 'PASS').length;
  const stray = problems.filter(p => !results.some(r => r.name === p.scenario && r.status === 'FAIL'));
  console.log('\nSmoke tests: Southern Lakes Park Laps');
  console.log(lines.join('\n'));
  for (const p of stray) console.log(` ERROR [${p.scenario}] ${p.kind}: ${p.msg}`);
  if (blocked.length) console.log(` (blocked ${blocked.length} network request(s), e.g. ${blocked[0]})`);
  const bad = failed + stray.length;
  console.log(`\n${bad ? 'FAILED' : 'OK'}: ${results.length - failed}/${results.length} scenarios passed in ${((Date.now() - T0) / 1000).toFixed(1)}s\n`);
  app.exit(bad ? 1 : 0);
}

// Unexpected harness failures must also fail the run.
process.on('uncaughtException', e => { console.error('harness error:', e); app.exit(1); });
process.on('unhandledRejection', e => { console.error('harness error:', e); app.exit(1); });
setTimeout(() => {
  console.error(`FAILED: whole run exceeded 6 minutes (stuck in "${current}")`);
  for (const r of results) console.error(` ${r.status}  ${r.name}  ${r.detail}`);
  for (const p of problems) console.error(` ERROR [${p.scenario}] ${p.kind}: ${p.msg}`);
  app.exit(1);
}, 360000).unref();

app.whenReady().then(main).catch(e => { console.error('harness error:', e); app.exit(1); });
