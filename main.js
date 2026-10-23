const { app, BrowserWindow, shell, dialog, screen, session } = require('electron');
const path = require('path');
const fs = require('fs');

// A second launch focuses the running game instead of opening another copy.
if (!app.requestSingleInstanceLock()) app.quit();

// Allows the game's inline scripts/styles, Google Fonts, the multiplayer server (ws/wss and its http score API),
// and file:/data:/blob: assets; everything else (remote scripts, frames, plugins) is blocked.
const CSP = [
  "default-src 'self' file: data: blob:",
  "script-src 'self' 'unsafe-inline' file: blob:",
  "style-src 'self' 'unsafe-inline' file: https://fonts.googleapis.com",
  "font-src 'self' file: data: https://fonts.gstatic.com",
  "img-src 'self' file: data: blob:",
  "media-src 'self' file: data: blob:",
  "worker-src 'self' blob:",
  "connect-src 'self' file: data: blob: ws: wss: http: https:",
  "object-src 'none'",
  "base-uri 'none'"
].join('; ');

let win = null;
const stateFile = () => path.join(app.getPath('userData'), 'window-state.json');
function loadState() {
  try {
    const s = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
    if (!s || typeof s !== 'object') return {};
    const ok = v => Number.isFinite(v);
    const b = ok(s.width) && ok(s.height) ? { width: Math.max(800, s.width | 0), height: Math.max(500, s.height | 0) } : {};
    // only restore the position if it still lands on a connected display
    if (ok(s.x) && ok(s.y) && screen.getAllDisplays().some(d => { const a = d.workArea; return s.x >= a.x - 20 && s.y >= a.y - 20 && s.x < a.x + a.width - 100 && s.y < a.y + a.height - 100; })) { b.x = s.x | 0; b.y = s.y | 0; }
    b.maximized = s.maximized === true;
    return b;
  } catch (e) { return {}; }
}
function saveState(w) {
  try {
    if (!w || w.isDestroyed()) return;
    const b = w.getNormalBounds(); // un-maximized / un-fullscreen bounds
    fs.writeFileSync(stateFile(), JSON.stringify({ x: b.x, y: b.y, width: b.width, height: b.height, maximized: w.isMaximized() }));
  } catch (e) { /* losing window state is harmless */ }
}

function createWindow() {
  const st = loadState();
  win = new BrowserWindow({
    width: st.width || 1280,
    height: st.height || 800,
    x: st.x,
    y: st.y,
    minWidth: 800,
    minHeight: 500,
    backgroundColor: '#0a1422',
    autoHideMenuBar: true,
    title: 'Southern Lakes Park Laps',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { contextIsolation: true, sandbox: true }
  });
  if (st.maximized) win.maximize();
  const w = win, wc = w.webContents;
  w.loadFile(path.join(__dirname, 'app', 'index.html'));
  // Links open in the system browser (https only), never inside the game window.
  const external = url => { try { if (new URL(url).protocol === 'https:') shell.openExternal(url); } catch (e) { /* not a URL */ } };
  wc.setWindowOpenHandler(({ url }) => { external(url); return { action: 'deny' }; });
  wc.on('will-navigate', (e, url) => { if (!url.startsWith('file://')) { e.preventDefault(); external(url); } });
  // F11 toggles fullscreen on Windows; macOS uses the green button or Ctrl+Cmd+F.
  wc.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') { w.setFullScreen(!w.isFullScreen()); e.preventDefault(); }
  });
  // A GPU/renderer crash or hang leaves a blank window: offer a reload instead.
  let asking = false;
  const offerReload = (why, wait) => {
    if (asking || w.isDestroyed()) return; asking = true;
    dialog.showMessageBox(w, {
      type: 'warning', buttons: wait ? ['Reload', 'Wait', 'Quit'] : ['Reload', 'Quit'], defaultId: 0, cancelId: 1,
      title: 'Southern Lakes Park Laps', message: why, detail: 'Reloading restarts the game; your saved bests and settings are kept.'
    }).then(({ response }) => {
      asking = false;
      if (w.isDestroyed()) return;
      const choice = ['Reload', ...(wait ? ['Wait'] : []), 'Quit'][response];
      if (choice === 'Reload') wc.reloadIgnoringCache(); else if (choice === 'Quit') app.quit();
    }).catch(() => { asking = false; });
  };
  wc.on('render-process-gone', (e, d) => { if (d.reason !== 'clean-exit') offerReload('The game stopped unexpectedly (' + d.reason + ').', false); });
  wc.on('unresponsive', () => offerReload('The game has stopped responding.', true));
  wc.on('responsive', () => { asking = false; });
  // Remember size, position and maximized state (the un-maximized bounds are what get restored).
  let timer = null;
  const later = () => { clearTimeout(timer); timer = setTimeout(() => saveState(w), 400); };
  w.on('resize', later); w.on('move', later); w.on('maximize', later); w.on('unmaximize', later);
  w.on('close', () => { clearTimeout(timer); saveState(w); });
  w.on('closed', () => { if (win === w) win = null; });
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

app.whenReady().then(() => {
  session.defaultSession.webRequest.onHeadersReceived((details, cb) => {
    cb({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [CSP] } });
  });
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => app.quit()); // a game: closing its window (or the menu's Quit button) quits, on macOS too
