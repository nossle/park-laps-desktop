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
    const only = process.env.SMOKE_ONLY; // e.g. SMOKE_ONLY=memory,gamepad or SMOKE_ONLY='gamepad|blur'
    if (only && !(only.split(',').some(o => name.includes(o)) || (() => { try { return new RegExp(only).test(name); } catch (e) { return false; } })())) return;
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

  // Freeroam goals: kea feathers, the session summary and the daily challenge.
  await scenario('freeroam goals: feathers spawn inside the boundary on all 4 mountains', async () => {
    const notes = [];
    for (const mk of mtns) {
      await ev(`startFreeroam(${JSON.stringify(mk)}); 0`);
      await waitFor(() => ev(`mode === 'play'`), 30000, 'freeroam load ' + mk);
      const r = await ev(`(() => {
        const L = frList, again = frPlan(${JSON.stringify(mk)});
        return { n: L.length, bad: L.filter(f => !(R.boundary ? inPoly(f.x, f.z, R.boundary) : true) || !inBig(f.x, f.z, 0) || !Number.isFinite(f.y)).length,
          dup: new Set(L.map(f => Math.round(f.x) + ',' + Math.round(f.z))).size, same: again.length === L.length && again.every((f, i) => Math.abs(f.x - L[i].x) < 1e-6 && Math.abs(f.z - L[i].z) < 1e-6),
          kinds: [...new Set(L.map(f => f.kind))].join('/'), meshes: frGroup.children.length, hasB: !!R.boundary };
      })()`);
      assert(r.hasB, mk + ' has no boundary to check against');
      assert(r.n === 15, `${mk}: ${r.n} feathers, want 15`);
      assert(r.bad === 0, `${mk}: ${r.bad} feathers outside the boundary or terrain`);
      assert(r.dup === 15, `${mk}: feathers overlap`);
      assert(r.same, `${mk}: the plan is not deterministic`);
      notes.push(`${mk} ${r.kinds}`);
      await ev('endRun(); goMenu(); 0');
    }
    return notes.join('; ');
  });
  await scenario('freeroam goals: collecting a feather updates storage', async () => {
    await ev(`store.remove('slpl-feathers-v1'); frFeathers = frFeatherLoad(); 0`);
    await ev(`startFreeroam('cardrona'); 0`); await waitFor(() => ev(`mode === 'play'`), 30000, 'freeroam load');
    const before = await ev(`store.json('slpl-feathers-v1', {})`);
    assert(!before.m, 'storage should start empty');
    await ev(`{ const f = frList[0]; P.x = f.x; P.z = f.z; P.y = f.mesh.position.y - .9; P.state = 'ground'; frS.px = null; } 0`);
    await ev('T.step(3)');
    const after = await ev(`store.json('slpl-feathers-v1', {})`);
    assert(after.v === 1 && Array.isArray(after.m.cardrona) && after.m.cardrona.length === 1 && after.m.cardrona[0] === 0, 'feather 0 not saved: ' + JSON.stringify(after));
    assert(await ev('frFeatherCount("cardrona") === 1 && frList[0].got && !frList[0].mesh'), 'feather not marked collected');
    assert(await ev(`frAreaTag().includes('1/15')`), 'HUD tag missing');
    // a restart keeps it collected
    await ev('endRun(); goMenu(); 0'); await ev(`startFreeroam('cardrona'); 0`); await waitFor(() => ev(`mode === 'play'`), 30000, 'freeroam reload');
    assert(await ev('frList[0].got && frGroup.children.length === 14'), 'collected feather came back after a restart');
    // all fifteen unlock the mountain achievement
    await ev(`frFeathers.m.cardrona = [...Array(15).keys()]; frSyncAch('cardrona'); 0`);
    assert(await ev(`!!achDone.feathers_cardrona`), 'mountain achievement not unlocked');
    await ev(`delete achDone.feathers_cardrona; saveAch(); store.remove('slpl-feathers-v1'); frFeathers = frFeatherLoad(); endRun(); goMenu(); 0`);
  });
  await scenario('freeroam goals: summary, pause panel and daily challenge', async () => {
    await ev(`store.remove('slpl-fr-v1'); frData = frDataLoad(); 0`);
    await ev(`startFreeroam('treble'); 0`); await waitFor(() => ev(`mode === 'play'`), 30000, 'freeroam load');
    await ev(`respawnTop(); 0`);
    await ev(`T.step(${Math.round(8000 / STEP_MS)}, (i, s, k) => { k.clear(); k.add(Math.sin(s) > 0 ? 'KeyD' : 'KeyA'); })`);
    const d = await ev(`frDailyFor('treble')`);
    assert(d && d.type && d.tgt > 0, 'no daily challenge');
    assert(await ev(`!$('frGoal').hidden && $('frGoal').textContent.startsWith('Daily:')`), 'HUD daily line missing');
    assert(await ev(`frCards(); document.querySelector('.mtn[data-free="treble"] .m-goal').textContent.includes('Feathers 0/15')`), 'card progress missing');
    await ev('togglePause(); 0');
    assert(await ev(`!$('frSess').hidden && $('frSess').querySelectorAll('.fr-grid > div').length === 8`), 'pause session panel missing');
    await ev('togglePause(); 0');
    await ev('endRun(); 0');
    assert(await mode() === 'results', 'did not reach results');
    const r = await ev(`({ sum: !$('frSummary').hidden, lap: $('lapStats').hidden, tr: $('resTricks').hidden, n: $('frStats').children.length, life: $('frLife').textContent, stored: store.json('slpl-fr-v1', {}).m })`);
    assert(r.sum && r.lap && r.tr, 'freeroam summary not shown in place of the lap stats');
    assert(r.n === 8 && r.life.startsWith('Lifetime here: 1 session'), 'summary content wrong: ' + r.life);
    assert(r.stored && r.stored.treble.sessions === 1 && r.stored.treble.dist > 20, 'lifetime totals not persisted');
    // a park lap shows the normal stats again
    await ev(`goMenu(); selected = 'cardrona'; startRun(); 0`); await ev('endRun(); 0');
    assert(await ev(`$('frSummary').hidden && !$('lapStats').hidden`), 'park results lost its lap stats');
    await ev('goMenu(); 0');
    // completing the challenge pays career XP once
    await ev(`startFreeroam('cardrona'); 0`); await waitFor(() => ev(`mode === 'play'`), 30000, 'freeroam load');
    const xp0 = await ev('career.data.xp');
    await ev(`{ const dd = frDailyFor('cardrona'); dd.done = false; dd.prog = 0; dd.type = 'speed'; dd.tgt = 50; frDaily('speed', 60); } 0`);
    assert(await ev('career.data.xp') === xp0 + 150 && await ev(`frDailyFor('cardrona').done`), 'daily reward not paid');
    await ev(`frDaily('speed', 90); 0`); assert(await ev('career.data.xp') === xp0 + 150, 'daily paid twice');
    await ev(`career.data.xp = ${xp0}; careerSave(); store.remove('slpl-fr-v1'); frData = frDataLoad(); endRun(); goMenu(); 0`);
  });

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
    // down into the action bar, then (when a narrow window wraps the bar onto two rows) up/left to Drop in, as a player would
    for (let i = 0; i < 30 && !reached; i++) {
      const inBar = await ev(`!!(document.activeElement && document.activeElement.closest('.actionbar'))`);
      const btn = inBar ? (i % 2 ? BTN.up : 14) : BTN.down; // 14 = D-pad left
      await ev(`press(${btn})`);
      reached = await ev(`document.activeElement && document.activeElement.id === 'dropIn'`);
    }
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

  // ---- robustness ----
  await scenario('frame survives an injected throw', async () => {
    await ev(`selected = 'cardrona'; startRun(); 0`);
    await ev('T.step(10)');
    const r = await ev(`(() => {
      const orig = updateSpray; let n = 0;
      updateSpray = () => { n++; throw new Error('injected'); };
      const before = window.__raf.length;
      let threw = false;
      try { frame(T.now += 16); } catch (e) { threw = true; }
      const rearmed = window.__raf.length > before;
      window.__raf.length = 0;
      // ten failing frames in a row send the player back to the menu
      for (let i = 0; i < 12; i++) { frame(T.now += 16); window.__raf.length = 0; }
      const menuAfter = mode === 'menu';
      updateSpray = orig;
      return { threw, rearmed, menuAfter, toast: !!document.getElementById('errToast') };
    })()`);
    assert(!r.threw, 'frame() let the exception escape');
    assert(r.rearmed, 'requestAnimationFrame was not re-armed after a throw');
    assert(r.menuAfter, 'repeated failures did not return to the menu');
    assert(r.toast, 'no error toast shown');
    const ok = await ev('T.step(30)'); assert(!ok.nan, 'NaN after recovery');
    // problems logged by the page via console.warn are fine; the scenario only fails on console.error
  });

  await scenario('corrupt-shape storage does not crash', async () => {
    await ev(`localStorage.setItem('slpl-ach', '5'); localStorage.setItem('slpl-stats', '"x"'); reloadAch(); 0`);
    await ev(`localStorage.setItem('slpl-ach', '{"first_trick":"yes","__proto__":1}'); localStorage.setItem('slpl-stats', '{"grabs-board":5,"medals":[1],"tricks-board":"a"}'); reloadAch(); 0`);
    const r = await ev(`(() => {
      try { unlock('lap'); statSet('grabs-board', 'Indy'); achLap(1000, 1); achTrick({ info: { spinDeg: 720, grabs: ['Indy'] }, counts: true }, 'clean'); return 'ok ' + Object.keys(achDone).length; }
      catch (e) { return 'threw ' + e.message; }
    })()`);
    assert(String(r).startsWith('ok'), 'achievement code threw: ' + r);
    await ev(`localStorage.removeItem('slpl-ach'); localStorage.removeItem('slpl-stats'); reloadAch(); 0`);
    // a malformed park code or stored list is rejected, never built
    const pc = await ev(`[readParkCode('PB1-' + btoa('{"m":"__proto__","i":[]}')), readParkCode('PB1-' + btoa('{"m":"cardrona","i":[["kS",NaN,1,2]]}'))].map(v => v === null)`);
    assert(pc.every(Boolean), 'bad park codes were accepted: ' + pc);
  });

  await scenario('career gives nothing for unranked laps', async () => {
    const r = await ev(`(() => {
      const ev0 = CAREER_EVENTS[0], before = JSON.stringify(career.data);
      career.active = { ev: ev0, st: careerFresh() };
      newRun(); run.slowmo = true;
      const st = career.active.st; st.tricks = 99; st.spin = 9999; st.air = 99; st.mult = 99; st.bank = 1e9; st.speed = 999; run.score = 1e9;
      careerEnd();
      const after = JSON.stringify(career.data);
      career.active = null; run.slowmo = false;
      return before === after;
    })()`).catch(e => 'err ' + e.message);
    assert(r === true, 'unranked lap changed career data: ' + r);
    await ev('goMenu(); 0');
  });

  await scenario('profile: a run updates lifetime stats and the local board', async () => {
    await ev(`localStorage.removeItem('slpl-profile-v1'); $('tagInput').value = 'TESTER'; 0`);
    await ev(`selected = 'cardrona'; startRun(); 0`);
    await ev(`T.step(30)`);
    await ev(`scoreTrick({ name: 'Backflip', key: 'Backflip', pts: 500, counts: true, cats: [], info: { spinDeg: 720, inv: 1, air: 2.1, grabs: [] } }, 'clean'); doBail(); run.score = 12345; run.time = 42; run.maxAir = 2.4; endRun(); 0`);
    const r = await ev(`(() => { const d = profGet(); return { laps: d.st.laps, tricks: d.st.tricks, spin: d.st.spin, bails: d.st.bails, score: d.st.score, fav: profSummary().favTrick, lb: (d.lb.cardrona || []).map(e => e.tag + ':' + e.score), place: $('resPlace').textContent, raw: !!store.get('slpl-profile-v1') }; })()`);
    assert(r.laps === 1 && r.tricks === 1 && r.spin === 720 && r.bails === 1 && r.score === 12345, 'lifetime stats wrong: ' + JSON.stringify(r));
    assert(r.fav === 'Backflip' && r.raw, 'favourite trick or persistence wrong: ' + JSON.stringify(r));
    assert(r.lb.length === 1 && r.lb[0] === 'TESTER:12345', 'local board wrong: ' + JSON.stringify(r.lb));
    assert(/#1 on your Cardrona board/.test(r.place), 'results line: ' + r.place);
    await ev('goMenu(); 0');
  });

  await scenario('profile screen renders and the rider card draws', async () => {
    await ev(`showTab('profile'); 0`);
    const r = await ev(`(() => { const b = $('profileBody'), c = $('riderCard'); return { vis: !document.querySelector('[data-pane="profile"]').hidden, stats: b.querySelectorAll('.stat').length, boards: b.querySelectorAll('.prof-board').length, rows: b.querySelectorAll('.prof-board li').length, url: c.toDataURL('image/png').length, save: !!$('cardSave') }; })()`);
    assert(r.vis && r.stats === 11 && r.boards === 4 && r.rows >= 1 && r.save, 'profile screen incomplete: ' + JSON.stringify(r));
    assert(r.url > 2000, 'rider card canvas looks empty');
    await ev(`showTab('park'); 0`);
  });

  await scenario('reset progress clears the profile', async () => {
    assert(await ev(`!!store.get('slpl-profile-v1')`), 'no profile saved to reset');
    await ev(`Save.resetProgress(); 0`);
    const r = await ev(`(() => { const d = profGet(); return { raw: store.get('slpl-profile-v1'), laps: d.st.laps, lb: Object.keys(d.lb).length }; })()`);
    assert(r.raw === null && r.laps === 0 && r.lb === 0, 'profile survived reset: ' + JSON.stringify(r));
    await ev(`localStorage.setItem('slpl-profile-v1', '{"v":1,"st":5,"lb":{"cardrona":[1,{"score":"x"}]}}'); renderProfile(); localStorage.removeItem('slpl-profile-v1'); 0`); // corrupt shape must not crash
  });

  await scenario('accessibility settings apply and persist', async () => {
    const r = await ev(`(() => {
      const out = {}, d = document.documentElement;
      openSettings('menu', 'display');
      const rng = document.getElementById('set-textScale'); rng.value = '1.3'; rng.dispatchEvent(new Event('input', { bubbles: true }));
      const seg = label => [...document.querySelectorAll('#stBody .set-row')].find(r => r.querySelector('.set-lbl').textContent === label);
      seg('Colour-blind friendly').querySelector('[data-v="cb"]').click();
      seg('Reduce motion').querySelector('[data-v="on"]').click();
      out.txt = d.style.getPropertyValue('--txt'); out.cb = d.classList.contains('cb'); out.rm = d.classList.contains('rm'); out.rmFn = reduceMotion();
      out.medal = getComputedStyle(d).getPropertyValue('--medal-0').trim();
      out.valuetext = rng.getAttribute('aria-valuetext');
      out.tabpanel = !!document.querySelector('#stPane-display[role="tabpanel"][aria-labelledby="stTab-display"]');
      flushSettings();
      const saved = JSON.parse(localStorage.getItem('slpl-settings'));
      out.saved = [saved.textScale, saved.palette, saved.reduceMotion];
      const back = sanitizeSettings(saved); out.back = [back.textScale, back.palette, back.reduceMotion];
      out.bad = sanitizeSettings({ textScale: 9, palette: 'x' }); out.bad = [out.bad.textScale, out.bad.palette];
      // reduced motion stops the score roll-up and the FOV kick input
      newRun(); run.score = 5000; hud.scoreV = 0; updateHUD(.016); out.rolled = hud.scoreV === 5000;
      hudNote('test note', 'k'); out.note = document.getElementById('hudNote').textContent;
      // restore defaults
      seg('Colour-blind friendly').querySelector('[data-v="std"]').click(); seg('Reduce motion').querySelector('[data-v="auto"]').click(); rng.value = '1'; rng.dispatchEvent(new Event('input', { bubbles: true })); flushSettings();
      out.reset = !d.classList.contains('cb') && d.style.getPropertyValue('--txt') === '1';
      closeSettings(); return out;
    })()`);
    assert(r.txt === '1.3', 'text size not applied: ' + r.txt);
    assert(r.cb && r.medal === '#d55e00', 'colour-blind palette not applied: ' + r.cb + ' ' + r.medal);
    assert(r.rm && r.rmFn, 'reduce motion not applied');
    assert(r.valuetext === '130%' && r.tabpanel, 'aria roles missing: ' + r.valuetext + ' ' + r.tabpanel);
    assert(r.saved.join() === '1.3,cb,on' && r.back.join() === '1.3,cb,on', 'settings did not persist: ' + r.saved + ' / ' + r.back);
    assert(r.bad.join() === '1.4,std', 'bad values not sanitised: ' + r.bad);
    assert(r.rolled, 'score still rolls up under reduced motion');
    assert(r.note === 'test note' && r.reset, 'hud note or reset failed');
    await ev('goMenu(); 0');
  });

  // ---- contests: Big Air and Halfpipe ----
  // Scripted rider: tuck on the ground, spin and grab on the way up, let go before touching down.
  const contestRide = (spinKey, spinFor, flipKey) => `(i, s, k) => {
    k.clear();
    if (P.state === 'ground') { k.add('KeyW'); return; }
    if (P.state !== 'air' || !P.air) return;
    const t = P.air.t, low = P.vy < 0 && P.y - H(P.x, P.z) < 5;
    if (low) return;
    if (${spinKey ? 'true' : 'false'} && t < ${spinFor}) k.add(${JSON.stringify(spinKey || 'KeyD')});
    if (${flipKey ? 'true' : 'false'} && t > .2 && t < .9) k.add(${JSON.stringify(flipKey || 'KeyS')});
    if (t > .3) k.add('KeyJ');
  }`;
  await scenario('contest: big air', async () => {
    await ev(`ctData = ctLoad(); ctData.bigair.plays[1] = 0; ctBegin('bigair', 1); 0`);
    assert(await mode() === 'play', 'Big Air did not start, mode=' + await mode());
    const spins = [['KeyD', 1.1, null], ['KeyA', 1.5, 'KeyS'], [null, 0, null]];
    const out = [];
    for (let j = 0; j < 3; j++) {
      const [sk, sf, fk] = spins[j];
      const r = await ev(`T.step(${Math.round(40000 / STEP_MS)}, ${contestRide(sk, sf, fk)}, () => contest.phase === 'card')`);
      const st = await ev(`({ phase: contest.phase, mode, att: contest.att, res: contest.results[contest.att] && { name: contest.results[contest.att].name, q: contest.results[contest.att].q, score: contest.results[contest.att].score, air: contest.results[contest.att].airT, peak: contest.results[contest.att].peak, judges: contest.results[contest.att].judges }, card: !$('contestCard').hidden, shown: $('ctCardScore').textContent, chips: $('ctJudges').children.length, parts: $('ctParts').children.length, spd: P.s })`);
      out.push(JSON.stringify(st.res));
      assert(st.phase === 'card', `jump ${j + 1} never reached the judges (frames ${r.frames}, state ${JSON.stringify(st)})`);
      assert(st.card && st.chips === 5 && st.parts === 4, 'judges card did not render: ' + JSON.stringify(st));
      assert(Number.isFinite(st.res.score) && st.res.score >= 0 && st.res.score <= 100, 'bad judges score ' + st.res.score);
      await ev('T.step(40)'); // the replay plays behind the card
      await ev(`$('ctNext').click(); 0`);
    }
    const fin = await ev(`({ res: !$('contestRes').hidden, rows: $('ctRows').children.length, you: document.querySelectorAll('#ctRows tr.you').length, medal: $('ctResMedal').textContent, phase: contest.phase, total: ctPlayerTotal() })`);
    assert(fin.res && fin.rows === 8 && fin.you === 1, 'standings did not render: ' + JSON.stringify(fin));
    await ev('goMenu(); 0');
    return out.map(o => { const j = JSON.parse(o); return `${j.q} ${j.score}`; }).join(', ') + ' => ' + fin.medal;
  });

  await scenario('contest: halfpipe', async () => {
    await ev(`ctData = ctLoad(); ctData.halfpipe.plays[0] = 0; ctBegin('halfpipe', 0); 0`);
    assert(await mode() === 'play', 'Halfpipe did not start, mode=' + await mode());
    // pump along the walls to build speed, air out over the coping, spin and grab, let go low
    const ride = `(i, s, k) => {
      k.clear();
      const pk = pipes[0], l = (P.x - pk.sx) * pk.rx + (P.z - pk.sz) * pk.rz, top = pk.flatW / 2 + pk.r * .985;
      if (P.state === 'ground') {
        if (!P.pipe) { k.add('KeyW'); return; }
        k.add(P.pv > 0 ? 'KeyD' : 'KeyA');
        return;
      }
      if (P.state !== 'air' || !P.air) return;
      const t = P.air.t, low = P.vy < 0 && ctLipHeight() < 1.2;
      if (low) return;
      if (t < .9) k.add(P.x > 0 ? 'KeyA' : 'KeyD');
      if (t > .3) k.add('KeyJ');
    }`;
    const out = [];
    for (let r = 0; r < 2; r++) {
      const fr = await ev(`T.step(${Math.round(90000 / STEP_MS)}, ${ride}, () => contest.phase === 'card')`);
      const st = await ev(`({ phase: contest.phase, att: contest.att, hits: contest.results[contest.att] && contest.results[contest.att].hits.map(h => h.name + ' ' + h.amp.toFixed(1) + ' ' + h.q), score: contest.results[contest.att] && contest.results[contest.att].score, card: !$('contestCard').hidden, chips: $('ctJudges').children.length, parts: $('ctParts').children.length, hud: $('contestHud').hidden })`);
      assert(st.phase === 'card', `run ${r + 1} never reached the judges (frames ${fr.frames}): ` + JSON.stringify(st));
      assert(st.hits.length >= 3, `run ${r + 1} landed only ${st.hits.length} hits: ` + JSON.stringify(st));
      assert(st.card && st.parts === 4 && Number.isFinite(st.score) && st.score >= 0 && st.score <= 100, 'run card did not render: ' + JSON.stringify(st));
      out.push(`${st.score} (${st.hits.length} hits)`);
      await ev('T.step(40)');
      await ev(`$('ctNext').click(); 0`);
    }
    const fin = await ev(`({ res: !$('contestRes').hidden, rows: $('ctRows').children.length, you: document.querySelectorAll('#ctRows tr.you').length, medal: $('ctResMedal').textContent })`);
    assert(fin.res && fin.rows === 8 && fin.you === 1, 'standings did not render: ' + JSON.stringify(fin));
    await ev('goMenu(); 0');
    return out.join(', ') + ' => ' + fin.medal;
  });

  await scenario('contest: results, bests, XP and achievements', async () => {
    const r = await ev(`(() => {
      ctData = ctLoad(); ctData.bigair.plays[2] = 0; ctData.bigair.best[2] = 0; ctData.bigair.place[2] = 0; delete achDone.ct_podium; delete achDone.ct_wc_gold; delete achDone.ct_1440; delete achDone.ct_judges;
      const xp0 = career.data.xp, rows = document.querySelectorAll('#ctList .btn').length, tabBtn = !!document.querySelector('[data-tab="contests"]');
      const f1 = JSON.stringify(ctField('bigair', 2, 5)), f2 = JSON.stringify(ctField('bigair', 2, 5)), f3 = JSON.stringify(ctField('bigair', 2, 6));
      const mean = lv => { const a = []; for (let s = 0; s < 40; s++) ctField('halfpipe', lv, s).forEach(x => a.push(x.total)); return a.reduce((p, q) => p + q, 0) / a.length; };
      const means = [0, 1, 2].map(mean);
      // a perfect World Cup Big Air: 1440 clean at 95, three different tricks
      Object.assign(contest, { on: true, id: 'bigair', level: 2, att: 2, phase: 'card', prevSel: 'cardrona', results: [] });
      for (const [i, sd] of [[0, 1440], [1, 1080], [2, 900]]) { const rec = { name: 'Test ' + sd, q: 'clean', info: { spinDeg: sd, inv: 0, grabs: ['Indy'], tweak: true, air: 3.6 }, airT: 3.6, peak: 15, pts: 5000, sig: sd + '.0.0..0.R' }; Object.assign(rec, ctJudgeJump(rec, i + 1)); contest.results[i] = rec; unlock('ct_1440'); }
      contest.results[0].score = 96; contest.results[1].score = 95; contest.results[2].score = 94;
      ctFinish();
      const out = { rows, tabBtn, det: f1 === f2, seeded: f1 !== f3, means, place: contest.place, medal: $('ctResMedal').textContent, table: $('ctRows').children.length, total: ctPlayerTotal(),
        saved: JSON.parse(store.get(CONTEST_KEY) || '{}'), xp: career.data.xp - xp0, podium: !!achDone.ct_podium, gold: !!achDone.ct_wc_gold, k1440: !!achDone.ct_1440, judges: !!achDone.ct_judges };
      contestStop(); mode = 'menu'; $('contestRes').hidden = true;
      // best 2 different tricks: the same trick twice only counts once
      const mk = (sig, score, q = 'clean') => ({ sig, score, q });
      out.dup = ctBigTotal([mk('a', 80), mk('a', 70), mk('b', 60)]).total;
      out.fell = ctBigTotal([mk('a', 80), mk('b', 90, 'bail'), mk('c', 50)]).total;
      return out;
    })()`);
    assert(r.tabBtn && r.rows === 2, 'Contests tab is missing its two cards: ' + JSON.stringify(r));
    assert(r.det && r.seeded, 'rival field is not deterministic per seed');
    assert(r.means[0] < r.means[1] && r.means[1] < r.means[2], 'rivals do not scale with the field: ' + r.means);
    assert(r.dup === 140 && r.fell === 130, `best-two-different rule wrong: ${r.dup} / ${r.fell}`);
    assert(r.place === 1 && r.table === 8 && r.total === 191, 'standings wrong: ' + JSON.stringify(r));
    assert(r.saved.v === 1 && r.saved.bigair.place[2] === 1 && r.saved.bigair.best[2] === 191, 'personal best not saved under the versioned key: ' + JSON.stringify(r.saved));
    assert(r.xp > 0, 'no career XP for a gold');
    assert(r.podium && r.gold && r.k1440, 'achievements not unlocked: ' + JSON.stringify(r));
    await ev('goMenu(); 0');
    return `means ${r.means.map(m => m.toFixed(0)).join('/')}, ${r.medal}, +${r.xp} XP`;
  });

  await scenario('GPU memory returns to baseline', async () => {
    const mem = () => ev(`({ g: renderer.info.memory.geometries, t: renderer.info.memory.textures })`);
    const draw = () => ev('T.step(1)');
    // 10 world rebuilds
    await ev(`selected = 'cardrona'; goMenu(); 0`); await draw();
    await ev(`buildWorld(selected); 0`); await draw();
    const base = await mem();
    for (let i = 0; i < 10; i++) { await ev(`buildWorld(selected); 0`); await draw(); }
    const w = await mem();
    assert(w.g <= base.g + 2 && w.t <= base.t + 2, `world rebuilds leaked: geometries ${base.g}->${w.g}, textures ${base.t}->${w.t}`);
    // 10 fake multiplayer peers joining and leaving; one warm-up cycle first, because the menu camera keeps
    // orbiting and uploads world geometry it hadn't drawn yet, which would otherwise read as a leak
    await ev(`mpMessage({ t: 'hello', id: 'warm', name: 'Warm', gear: 'board', kit: 'tussock', vip: false }); MP.peers.get('warm').rd.root.visible = true; 0`);
    for (let k = 0; k < 40; k++) await draw();
    await ev(`mpMessage({ t: 'leave', id: 'warm' }); 0`); await draw();
    const pb = await mem();
    for (let i = 0; i < 10; i++) {
      await ev(`mpMessage({ t: 'hello', id: 'peer' + ${i}, name: 'Tester', gear: ${i % 2 ? "'ski'" : "'board'"}, kit: 'tussock', vip: false }); MP.peers.get('peer' + ${i}).rd.root.visible = true; 0`);
      await draw();
      await ev(`MP.peers.get('peer' + ${i}).rd.root.visible = true; mpMessage({ t: 'leave', id: 'peer' + ${i} }); 0`);
      await draw();
    }
    const pa = await mem();
    assert(pa.g <= pb.g + 2 && pa.t <= pb.t + 2, `peers leaked: geometries ${pb.g}->${pa.g}, textures ${pb.t}->${pa.t}`);
    // 10 lift rides
    await ev(`startFreeroam('cardrona'); 0`);
    await waitFor(() => ev(`mode === 'play'`), 60000, 'freeroam load');
    await ev(`respawnTop(); 0`); await draw();
    await ev(`keys.clear(); startLift(bigLifts[0]); lift.skip = true; 0`);
    await ev(`T.step(${Math.round(30000 / STEP_MS)}, null, () => mode !== 'lift')`);
    const lb = await mem();
    for (let i = 0; i < 10; i++) {
      await ev(`keys.clear(); startLift(bigLifts[0]); lift.skip = true; 0`);
      await ev(`T.step(${Math.round(30000 / STEP_MS)}, null, () => mode !== 'lift')`);
      assert(await mode() === 'play', 'lift ride ' + i + ' did not finish');
    }
    const la = await mem();
    assert(la.g <= lb.g + 2 && la.t <= lb.t + 2, `lift rides leaked: geometries ${lb.g}->${la.g}, textures ${lb.t}->${la.t}`);
    await ev('endRun(); 0'); await ev('goMenu(); 0');
    return `world ${base.g}/${base.t}->${w.g}/${w.t}, peers ${pb.g}/${pb.t}->${pa.g}/${pa.t}, lifts ${lb.g}/${lb.t}->${la.g}/${la.t} (geometries/textures)`;
  });

  // Last, because it reloads the page: a returning player's save (data from every feature) must boot cleanly.
  // Load-order bugs (a file's top-level code reading a const declared further down) only show with stored data.
  await scenario('boot with a full save from every feature', async () => {
    await ev(`(() => {
      const day = (d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'))(new Date());
      localStorage.setItem('slpl-fr-v1', JSON.stringify({ v: 1, m: { cardrona: { sessions: 2, vert: 900, dist: 4000, top: 30, air: 2, combo: 3, lifts: 2, time: 300, dailies: 1, daily: { day, type: 'runs', tgt: 3, prog: 1, seen: ['Main Street'], done: false } } } }));
      localStorage.setItem('slpl-feathers-v1', JSON.stringify({ v: 1, m: { cardrona: [0, 3] } }));
      localStorage.setItem('slpl-tutorial-v1', JSON.stringify({ v: 1, done: true, skipped: false, at: Date.now() }));
      if (typeof profEnd === 'function') { newRun(); run.score = 4000; run.time = 60; } // profile, career, contests keys are left from earlier scenarios
      return 0;
    })()`);
    const before = await ev(`Object.keys(localStorage).filter(k => k.startsWith('slpl-')).length`);
    await wc.reload();
    await waitFor(() => ev('window.__raf && window.__raf.length > 0 && typeof frame === "function" && mode === "menu"'), 20000, 'boot after reload');
    await ev(`window.T = { bad: [] }; 0`); // the reloaded page has no test helpers; the scenario wrapper reads T.bad
    const r = await ev(`(() => { const t = document.getElementById('errToast'); return { toast: !!(t && !t.hidden && t.textContent), fr: !!(frData && frData.m.cardrona && frData.m.cardrona.daily), feathers: frFeatherCount('cardrona') }; })()`);
    assert(!r.toast, 'error toast after booting with a saved game');
    assert(r.fr && r.feathers === 2, 'saved freeroam data not loaded: ' + JSON.stringify(r));
    return before + ' saved keys';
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
  console.error(`FAILED: whole run exceeded 12 minutes (stuck in "${current}")`);
  for (const r of results) console.error(` ${r.status}  ${r.name}  ${r.detail}`);
  for (const p of problems) console.error(` ERROR [${p.scenario}] ${p.kind}: ${p.msg}`);
  app.exit(1);
}, 720000).unref();

app.whenReady().then(main).catch(e => { console.error('harness error:', e); app.exit(1); });
