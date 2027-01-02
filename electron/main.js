const { app, BrowserWindow, ipcMain, dialog, shell, Menu, Notification } = require('electron');
// macOS ships unsigned (no Apple Developer account) and electron-updater's
// MacUpdater refuses to apply updates to an unsigned app — it silently fails
// every check. ./updater-mac.js is a from-scratch replacement for mac only,
// exposing the same shape (checkForUpdatesAndNotify/quitAndInstall + events)
// so the rest of this file doesn't need to branch beyond this require.
const { autoUpdater } = process.platform === 'darwin'
  ? require('./updater-mac')
  : require('electron-updater');
const path = require('path');
const fs = require('fs');
const fsp = require('fs/promises');
const net = require('net');
const os = require('os');
const http = require('http');
const { spawnSync } = require('child_process');

// Must match PAGE_MARGIN_MM in src/components/modals/PdfExportModal.tsx.
const PAGE_MARGIN_MM_EXPORT = 15;

// ── flowr:// deep links ("Open in Flowr" on shared web pages) ────────────────
// A published page's footer links to flowr://import?url=<page url>; the OS hands that
// URL to this app (macOS open-url, Windows/Linux argv of a second instance or a fresh
// launch). It is forwarded to the renderer, which imports the page into the vault.
let pendingDeepLink = null;
const FLOWR_PROTOCOL = 'flowr';
function deepLinkFromArgv(argv) {
  if (!Array.isArray(argv)) return null;
  return argv.find((a) => typeof a === 'string' && a.toLowerCase().startsWith(FLOWR_PROTOCOL + '://')) || null;
}
function registerFlowrProtocol() {
  try {
    if (process.defaultApp && process.argv.length >= 2) {
      app.setAsDefaultProtocolClient(FLOWR_PROTOCOL, process.execPath, [path.resolve(process.argv[1])]);
    } else {
      app.setAsDefaultProtocolClient(FLOWR_PROTOCOL);
    }
  } catch (err) {
    debugLog('[DEEPLINK] protocol registration failed: ' + (err && err.message));
  }
}
function deliverDeepLink(url) {
  if (!url) return;
  debugLog('[DEEPLINK] received ' + String(url).slice(0, 140));
  try {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isLoading()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
      mainWindow.webContents.send('flowr:deep-link', url);
    } else {
      pendingDeepLink = url;
    }
  } catch (err) {
    debugLog('[DEEPLINK] deliver failed: ' + (err && err.message));
  }
}
if (process.platform === 'darwin') {
  app.on('open-url', (event, url) => {
    try { event.preventDefault(); } catch (_) {}
    deliverDeepLink(url);
  });
}

// Windows toast notifications / taskbar identity: must match electron-builder appId so packaged
// builds attribute notifications to "Flowr" instead of the generic Electron host.
if (process.platform === 'win32') {
  try { app.setAppUserModelId('com.flowr.app'); } catch (_) { /* older Windows */ }
}

// Configure autoUpdater
autoUpdater.autoDownload = true;
// Update preferences (Settings → About) pushed from the renderer via `updater:configure`.
let updaterPrefs = { auto: true, channel: 'alpha' };
let updaterCheckPromise = null;
autoUpdater.logger = {
  info: (msg) => debugLog('[UPDATER INFO] ' + msg),
  warn: (msg) => debugLog('[UPDATER WARN] ' + msg),
  error: (msg) => debugLog('[UPDATER ERROR] ' + msg),
};

// ── Global error handlers (MUST be registered before any risky requires) ────
// These catch errors that happen before our own handlers below are set up.
let earlyCrashLog = '';
try {
  earlyCrashLog = path.join(os.tmpdir(), 'flowr-crash.log');
} catch (_) { /* best-effort */ }

process.on('uncaughtException', (err) => {
  const msg = err && (err.stack || err.message);
  try { fs.appendFileSync(earlyCrashLog, `[FATAL ${Date.now()}] ${msg}\n`); } catch (_) {}
  
  // Do not crash on autoUpdater/electron-updater errors
  if (msg && (msg.includes('electron-updater') || msg.includes('MacUpdater') || msg.includes('AppUpdater'))) {
    debugLog('[UPDATER SILENT ERROR] Ignored fatal updater crash:', msg);
    return;
  }

  dialog.showErrorBox('Flowr Fatal Error', msg || String(err));
  app.quit();
});

process.on('unhandledRejection', (reason) => {
  const msg = (reason && (reason.stack || reason.message)) || String(reason);
  try { fs.appendFileSync(earlyCrashLog, `[FATAL ${Date.now()}] UNHANDLED: ${msg}\n`); } catch (_) {}
  
  // Do not crash on autoUpdater/electron-updater errors
  if (msg && (msg.includes('electron-updater') || msg.includes('MacUpdater') || msg.includes('AppUpdater'))) {
    debugLog('[UPDATER SILENT ERROR] Ignored fatal updater rejection:', msg);
    return;
  }

  dialog.showErrorBox('Flowr Fatal Error', msg);
  app.quit();
});

// Software rendering (no GPU) is only a workaround for white-screen bugs on some Windows
// machines/GPUs. Forcing it on macOS made the Retina/120Hz build software-rasterise every
// scroll frame → very laggy scrolling. Keep hardware acceleration on macOS/Linux; Windows keeps
// the old workaround unless explicitly opted out with FLOWR_HW_ACCEL=1.
const hwAccelDisabledForPlatform = process.platform === 'win32' && process.env.FLOWR_HW_ACCEL !== '1';
const hwAccelForceOff = process.env.FLOWR_DISABLE_HW_ACCEL === '1';
if (hwAccelDisabledForPlatform || hwAccelForceOff) {
  app.disableHardwareAcceleration();
}

// ── Diagnostic logger ───────────────────────────────────────────────────────
const LOG_FILE = path.join(os.tmpdir(), 'flowr-startup.log');
function debugLog(...args) {
  const line = `[Flowr ${new Date().toISOString()}] ${args.join(' ')}`;
  try { fs.appendFileSync(LOG_FILE, line + '\n'); } catch (_) { /* best-effort */ }
}

const originalConsoleLog = console.log;
const originalConsoleError = console.error;
console.log = (...args) => {
  debugLog('[MAIN_LOG]', ...args);
  originalConsoleLog(...args);
};
console.error = (...args) => {
  debugLog('[MAIN_ERROR]', ...args);
  originalConsoleError(...args);
};

console.log('=== Flowr starting ===');

// Disable GPU sandbox on Windows to prevent GPU process crash under restricted folder permissions
if (process.platform === 'win32') {
  app.commandLine.appendSwitch('disable-gpu-sandbox');
  app.commandLine.appendSwitch('no-sandbox');
  debugLog('GPU sandbox and Main sandbox disabled');
}

let mainWindow;
// Dev mode loads an already-running dev server (override with PORT=); packaged
// builds pick a free port and start the forked Next server themselves.
let nextPort = Number(process.env.PORT) || 3000;
let quitCleanupStarted = false;
let rendererCrashReloads = [];

function postFlushAndWait(port, timeoutMs = 1500) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    try {
      const req = http.request(
        { host: '127.0.0.1', port, path: '/api/vault/flush', method: 'POST', headers: { 'content-length': 0 }, timeout: timeoutMs },
        (res) => { res.resume(); res.on('end', finish); res.on('error', finish); },
      );
      req.on('timeout', () => { try { req.destroy(); } catch (_) {} finish(); });
      req.on('error', finish);
      req.end();
    } catch (_) { finish(); }
    setTimeout(finish, timeoutMs + 250);
  });
}

function killServerTree() {
  if (!nextServer) return;
  const srv = nextServer;
  nextServer = null;
  try {
    if (process.platform === 'win32' && srv.pid) {
      spawnSync('taskkill', ['/pid', String(srv.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    } else {
      srv.kill('SIGKILL');
    }
  } catch (_) {
    try { srv.kill(); } catch (__) {}
  }
}

function recoverRenderer(win, reason) {
  const now = Date.now();
  rendererCrashReloads = rendererCrashReloads.filter((t) => now - t < 60_000);
  if (rendererCrashReloads.length >= 2) {
    debugLog('[CRASH] renderer reload limit reached — not reloading again');
    return;
  }
  rendererCrashReloads.push(now);
  debugLog('[CRASH] reloading renderer after: ' + reason);
  setTimeout(() => {
    try { if (win && !win.isDestroyed()) win.webContents.reload(); } catch (e) { debugLog('[CRASH] reload failed: ' + e.message); }
  }, 400);
}

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const url = deepLinkFromArgv(argv);
    if (url) deliverDeepLink(url);
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function getFreePort() {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.listen(0, () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

// ── Start Next.js directly in the main process ──────────────────────────────
// Previously this spawned a child process with ELECTRON_RUN_AS_NODE=1, but that
// disabled ASAR filesystem support, so require('next') would fail because all
// node_modules live inside app.asar. Running Next.js in the main process keeps
// ASAR support intact.
//
// We lazy-require 'next' here (rather than at the top of the file) so that the
// error handlers above are fully registered before we load any module that
// depends on large ASAR-backed packages.
let nextServer;

// ── Desktop config (userData/flowr.json) ────────────────────────────────────
// Only the vault location lives here; settings are in flowr.yaml and secrets in
// <vault>/.flowr/.env. Tiny on purpose: the vault path must be known before any
// vault file can be read.
function desktopConfigPath() {
  return path.join(app.getPath('userData'), 'flowr.json');
}
function readDesktopConfig() {
  try {
    return JSON.parse(fs.readFileSync(desktopConfigPath(), 'utf8')) || {};
  } catch (_) {
    return {};
  }
}
// Wired to the vault picker in Slice 2 (first-run wizard).
function writeDesktopConfig(patch) {
  const next = { ...readDesktopConfig(), ...patch };
  try {
    fs.mkdirSync(path.dirname(desktopConfigPath()), { recursive: true });
    fs.writeFileSync(desktopConfigPath(), JSON.stringify(next, null, 2), 'utf8');
  } catch (e) {
    debugLog('desktop config write failed: ' + e.message);
  }
  return next;
}

// ── OS Trash requests from the forked Next server ───────────────────────────
// The server cannot call Electron's shell directly; it asks over Node IPC and we validate that
// the target is a normal user-content path inside the currently open vault before trashing it.
const TRASHABLE_TOP_LEVEL = new Set([
  'notes',
  'tasks',
  'chats',
  'brain',
  'memories',
  'assets',
  'skills',
  'plugins',
  'flowr.yaml',
]);

function resolveVaultTrashTarget(targetPath) {
  if (typeof targetPath !== 'string' || !targetPath) throw new Error('missing path');
  const desktopConfig = readDesktopConfig();
  const rootRaw = desktopConfig.vaultPath || process.env.FLOWR_VAULT;
  if (typeof rootRaw !== 'string' || !rootRaw.trim()) throw new Error('no active vault');
  const root = path.resolve(rootRaw);
  const abs = path.resolve(targetPath);
  if (abs === root || !abs.startsWith(root + path.sep)) {
    throw new Error('refusing to trash a path outside the vault');
  }
  const rel = path.relative(root, abs).split(path.sep).join('/');
  const segments = rel.split('/');
  if (!TRASHABLE_TOP_LEVEL.has(segments[0]) || segments.some((s) => !s || s.startsWith('.'))) {
    throw new Error(`refusing to trash protected vault path: ${rel}`);
  }
  return abs;
}

/** A whole registered vault folder (never the active one) may be sent to the OS trash. */
function resolveRegisteredVaultTrashTarget(targetPath) {
  if (typeof targetPath !== 'string' || !targetPath) throw new Error('missing path');
  const desktopConfig = readDesktopConfig();
  const abs = path.resolve(targetPath);
  const norm = (p) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
  const active = desktopConfig.vaultPath || process.env.FLOWR_VAULT;
  if (typeof active === 'string' && active.trim() && norm(active) === norm(abs)) {
    throw new Error('refusing to trash the active vault');
  }
  const known = [];
  if (Array.isArray(desktopConfig.vaults)) known.push(...desktopConfig.vaults);
  for (const k of ['defaultVaultPath', 'lastVaultPath', 'vaultPath']) {
    if (typeof desktopConfig[k] === 'string') known.push(desktopConfig[k]);
  }
  if (!known.some((p) => typeof p === 'string' && p.trim() && norm(p) === norm(abs))) {
    throw new Error('refusing to trash a folder that is not a registered vault');
  }
  return abs;
}

async function handleVaultTrashMessage(child, msg) {
  if (!msg || (msg.type !== 'flowr:trash' && msg.type !== 'flowr:trash-vault')) return;
  const isVaultFolder = msg.type === 'flowr:trash-vault';
  const id = msg.id;
  const reply = (payload) => {
    try {
      if (child && child.connected) child.send({ type: 'flowr:trash-result', id, ...payload });
    } catch (err) {
      debugLog('[trash] reply failed: ' + (err && err.message ? err.message : String(err)));
    }
  };
  try {
    const target = isVaultFolder ? resolveRegisteredVaultTrashTarget(msg.path) : resolveVaultTrashTarget(msg.path);
    let exists = true;
    try {
      await fsp.lstat(target);
    } catch (err) {
      if (err && err.code === 'ENOENT') exists = false;
      else throw err;
    }
    if (exists) await shell.trashItem(target);
    debugLog('[trash] moved to OS bin: ' + target);
    reply({ ok: true });
  } catch (err) {
    const message = err && err.message ? err.message : String(err);
    debugLog('[trash] failed: ' + message);
    reply({ ok: false, error: message });
  }
}

async function startNextServer(port) {
  const isPackaged = app.isPackaged;
  const appPath = app.getAppPath();
  
  debugLog('isPackaged:', isPackaged);
  debugLog('appPath:', appPath);

  return new Promise((resolve, reject) => {
    const { fork } = require('child_process');
    let standalonePath = path.join(appPath, '.next/standalone');
    if (isPackaged && appPath.endsWith('.asar')) {
      standalonePath = path.join(appPath + '.unpacked', '.next/standalone');
    }
    const serverPath = isPackaged 
      ? path.join(standalonePath, 'server.js')
      : path.join(appPath, 'node_modules/next/dist/bin/next');

    // Secrets and settings live in the vault (<vault>/.flowr/.env, flowr.yaml).
    // The desktop config (userData/flowr.json) only remembers where the vault is.
    const desktopConfig = readDesktopConfig();
    // Which vault opens at app start (Settings → System → Vaults): last opened, or the default vault.
    const openOnStart = desktopConfig.openOnStart === 'default' ? 'default' : 'last';
    const startupVault =
      (openOnStart === 'default'
        ? desktopConfig.defaultVaultPath || desktopConfig.vaultPath || desktopConfig.lastVaultPath
        : desktopConfig.lastVaultPath || desktopConfig.vaultPath || desktopConfig.defaultVaultPath) || '';
    if (startupVault) debugLog('Vault: ' + startupVault + ' (' + openOnStart + ')');

    const STDERR_LOG = path.join(os.tmpdir(), 'flowr-server-stderr.log');
    let resolved = false;

    nextServer = fork(serverPath, [], {
      cwd: isPackaged ? standalonePath : appPath,
      env: {
        ...process.env,
        PORT: port.toString(),
        HOSTNAME: '127.0.0.1',
        NODE_ENV: 'production',
        ELECTRON_RUN_AS_NODE: '1',
        FLOWR_DESKTOP: '1',
        FLOWR_CONFIG_PATH: desktopConfigPath(),
        ...(startupVault ? { FLOWR_VAULT: startupVault } : {}),
      },
      stdio: 'pipe'
    });
    nextServer.on('message', (msg) => {
      void handleVaultTrashMessage(nextServer, msg);
    });

    nextServer.stdout.on('data', (data) => {
      const str = data.toString();
      debugLog('[Next.js STDOUT]', str.trim());
      if (!resolved && (str.includes('Ready') || str.includes('Listening on port') || str.includes('listening on port') || str.includes('ready'))) {
        resolved = true;
        resolve();
      }
    });

    nextServer.stderr.on('data', (data) => {
      const str = data.toString().trim();
      debugLog('[Next.js STDERR]', str);
      try { fs.appendFileSync(STDERR_LOG, `[${new Date().toISOString()}] ${str}\n`); } catch (_) {}
    });

    nextServer.on('error', (err) => {
      debugLog('Next.js fork error:', err.message);
      if (!resolved) { resolved = true; reject(err); }
    });

    nextServer.on('exit', (code, signal) => {
      debugLog('Next.js process exited with code:', code, 'signal:', signal);
      if (!resolved) {
        resolved = true;
        reject(new Error(`Next.js server exited immediately with code ${code}. Check ${STDERR_LOG} for details.`));
      }
    });
    
    // Safety timeout — only resolve if server is still alive after 8s
    setTimeout(() => {
      if (!resolved && nextServer && !nextServer.killed) {
        debugLog('Next.js timeout — assuming ready (no ready message received)');
        resolved = true;
        resolve();
      }
    }, 8000);
  });
}

async function createWindow() {
  const { nativeTheme } = require('electron');
  const isDark = nativeTheme.shouldUseDarkColors;
  const sysColor = isDark ? '#1E1E1D' : '#F7F7F6';
  const bone3 = isDark ? 'rgba(255, 255, 255, 0.03)' : 'rgba(0, 0, 0, 0.03)';
  const brandBlue = '#2A78D6';

  let loadingWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    backgroundColor: sysColor,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: 'rgba(0,0,0,0)',
      symbolColor: '#636363',
      height: 44
    },
    icon: path.join(__dirname, '../icons/icon.png'),
    show: true,
  });

  const loadingHtml = `
    <!DOCTYPE html>
    <html>
    <head>
    <style>
      body {
        background-color: ${sysColor};
        margin: 0;
        display: flex;
        flex-direction: column;
        justify-content: center;
        align-items: center;
        gap: 16px;
        height: 100vh;
        -webkit-app-region: drag;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      }
      .loading-text {
        font-size: 15px;
        font-weight: 500;
        color: ${isDark ? 'rgba(255,255,255,0.7)' : 'rgba(0,0,0,0.7)'};
      }
      .progress-container {
        width: 300px;
        height: 6px;
        background-color: ${bone3};
        border-radius: 3px;
        overflow: hidden;
      }
      .progress-bar {
        width: 100px;
        height: 100%;
        background-color: ${brandBlue};
        border-radius: 3px;
        animation: indeterminate 1.5s infinite ease-in-out;
      }
      @keyframes indeterminate {
        0% { transform: translateX(-100px); }
        100% { transform: translateX(300px); }
      }
    </style>
    </head>
    <body>
      <div class="loading-text">Starting Flowr...</div>
      <div class="progress-container">
        <div class="progress-bar"></div>
      </div>
    </body>
    </html>
  `;
  loadingWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(loadingHtml)}`);

  if (app.isPackaged) {
    nextPort = await getFreePort();
    debugLog(`Selected free port: ${nextPort}`);
    try {
      await startNextServer(nextPort);
    } catch (err) {
      debugLog('startNextServer failed:', err.message);
      if (loadingWindow && !loadingWindow.isDestroyed()) {
        loadingWindow.close();
      }
      throw err; // caught by the .catch() in app.whenReady
    }
  } else {
    debugLog('Dev mode — skipping Next.js startup, expecting external dev server');
  }

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    backgroundColor: sysColor,
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: 'rgba(0,0,0,0)',
      symbolColor: '#636363', // A nice subtle color for the window controls
      height: 44 // Matches the 44px HeaderBar
    },
    icon: path.join(__dirname, '../icons/icon.png'),
    show: false, // Hide until ready
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
      // Slice 5l.6: the split-view Browser pane uses a <webview> guest (user-only, no agent control).
      webviewTag: true,
      // Chromium's built-in PDF viewer is a plugin; without this, PDFs in the file preview iframe
      // render as an empty dark surface in Electron.
      plugins: true,
    },
  });

  // Harden any <webview> the renderer attaches: no preload, no node, http(s) only.
  mainWindow.webContents.on('will-attach-webview', (event, webPreferences, params) => {
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;
    try {
      const u = new URL(params.src);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') event.preventDefault();
    } catch {
      event.preventDefault();
    }
  });

  mainWindow.once('ready-to-show', () => {
    if (loadingWindow && !loadingWindow.isDestroyed()) {
      loadingWindow.close();
    }
    // Never start pinned above other windows: a topmost Flowr window blocks Alt+Tab switching
    // (other apps open behind it and look unreachable). Clears any stale pin as well.
    try { mainWindow.setAlwaysOnTop(false); } catch (_) {}
    mainWindow.show();
  });

  mainWindow.webContents.on('render-process-gone', (event, details) => {
    debugLog('[CRASH] render-process-gone: ' + JSON.stringify(details));
    if (details && details.reason && details.reason !== 'clean-exit') recoverRenderer(mainWindow, details.reason);
  });
  mainWindow.on('unresponsive', () => {
    debugLog('[CRASH] window unresponsive');
  });
  mainWindow.on('enter-full-screen', () => {
    mainWindow.webContents.send('window:fullscreen-change', true);
  });
  mainWindow.on('leave-full-screen', () => {
    mainWindow.webContents.send('window:fullscreen-change', false);
  });
  mainWindow.webContents.on('plugin-crashed', (event, name, version) => {
    debugLog('[CRASH] plugin-crashed: ' + name);
  });
  mainWindow.webContents.on('console-message', (event, level, message, line, sourceId) => {
    debugLog(`[CONSOLE] level ${level}: ${message} (${sourceId}:${line})`);
  });
  mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL) => {
    debugLog(`[PAGE-ERROR] did-fail-load: ${errorCode} ${errorDescription} on ${validatedURL}`);
  });

  mainWindow.webContents.on('console-message', (event, level, message, line, sourceId) => {
    debugLog(`[RENDERER CONSOLE] ${message} (${sourceId}:${line})`);
  });

  mainWindow.webContents.on('did-finish-load', () => {
    debugLog(`[WEB-CONTENTS] did-finish-load`);
    if (pendingDeepLink) {
      const url = pendingDeepLink;
      pendingDeepLink = null;
      try { mainWindow.webContents.send('flowr:deep-link', url); } catch (_) {}
    }
    // Interface zoom is owned by the renderer (Settings → Appearance → Interface scale, saved in
    // flowr.yaml, applied through `window:set-zoom`). Do NOT reset the zoom factor here — that
    // used to pin the app at 100% after every reload.
    if (app.isPackaged && updaterPrefs.auto) {
      autoUpdater.checkForUpdatesAndNotify().catch(err => {
        debugLog('Updater: initial check failed: ' + err.message);
      });
    }
  });

  mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL) => {
    debugLog(`[WEB-CONTENTS] did-fail-load ${errorCode} ${errorDescription} ${validatedURL}`);
  });

  mainWindow.webContents.on('crashed', () => {
    debugLog(`[WEB-CONTENTS] CRASHED!`);
    recoverRenderer(mainWindow, 'crashed event');
  });

  const { session } = require('electron');
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    // Let local file previews (PDF/HTML/raw) keep their own headers — injecting the app CSP onto
    // the PDF response stops Chromium's built-in PDF viewer from rendering it inside the iframe.
    if (details.url && details.url.includes('/api/files/raw')) {
      return callback({ responseHeaders: details.responseHeaders });
    }
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          "default-src 'self' 'unsafe-inline' 'unsafe-eval' http://127.0.0.1:* ws://127.0.0.1:* https://fonts.googleapis.com https://fonts.gstatic.com https: data: blob:; frame-src 'self' data: blob: about:; child-src 'self' data: blob: about:",
        ],
      },
    });
  });

  session.defaultSession.webRequest.onErrorOccurred((details) => {
    debugLog(`[NETWORK ERROR] ${details.url} - ${details.error}`);
  });

  session.defaultSession.webRequest.onCompleted((details) => {
    debugLog(`[HTTP] ${details.statusCode} ${details.url}`);
  });

  // mainWindow.webContents.openDevTools();
  // External links always open in the system default browser — never a new Electron window/tab.
  const appOrigin = `http://127.0.0.1:${nextPort}`;
  const openExternalUrl = (url) => {
    try {
      const u = new URL(url);
      if (u.protocol === 'http:' || u.protocol === 'https:' || u.protocol === 'mailto:') void shell.openExternal(url);
    } catch {
      /* ignore malformed URLs */
    }
  };
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openExternalUrl(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(appOrigin)) {
      event.preventDefault();
      openExternalUrl(url);
    }
  });

  debugLog(`Loading URL: http://127.0.0.1:${nextPort}`);
  mainWindow.loadURL(`http://127.0.0.1:${nextPort}`);

  // Dump DOM after 5 seconds to debug black screen
  setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.executeJavaScript(`
        ({
          body: document.body ? document.body.innerHTML.substring(0, 500) : 'null',
          styles: document.styleSheets.length,
          scripts: document.scripts.length,
          url: window.location.href,
        })
      `).then(res => debugLog('[DOM-DUMP] ' + JSON.stringify(res))).catch(err => debugLog('[DOM-DUMP-ERR] ' + err));
    }
  }, 6000);
}

// Embedded browser runtime settings, pushed from the renderer (browser:set-settings).
// Permission toggles default off; cookie mode 'allow' | 'block_third_party' | 'block_all'.
const browserPaneSettings = {
  cookies: 'allow',
  permissions: { location: false, camera: false, microphone: false, notifications: false, clipboard: false },
};

function browserPermissionAllowed(permission, details) {
  const p = browserPaneSettings.permissions;
  switch (permission) {
    case 'geolocation':
      return p.location === true;
    case 'notifications':
      return p.notifications === true;
    case 'media': {
      const types = Array.isArray(details && details.mediaTypes) ? details.mediaTypes : [];
      if (types.length === 0) return p.camera === true || p.microphone === true;
      if (types.includes('video') && p.camera !== true) return false;
      if (types.includes('audio') && p.microphone !== true) return false;
      return true;
    }
    case 'clipboard-read':
    case 'clipboard-sanitized-write':
      return p.clipboard === true;
    case 'fullscreen':
      return true;
    default:
      return false;
  }
}

// Browser-pane webview guests: popups/new windows go to the system browser, http(s) only.
app.on('web-contents-created', (_event, contents) => {
  if (contents.getType() !== 'webview') return;
  contents.setWindowOpenHandler(({ url }) => {
    try {
      const u = new URL(url);
      if (u.protocol === 'http:' || u.protocol === 'https:') void shell.openExternal(url);
    } catch {
      /* ignore malformed URLs */
    }
    return { action: 'deny' };
  });
  contents.on('will-navigate', (event, url) => {
    try {
      const u = new URL(url);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') event.preventDefault();
    } catch {
      event.preventDefault();
    }
  });
});

app.whenReady().then(() => {
  // Browser-pane guest sessions: normal (persistent logins) and Safe browsing (in-memory, no saved logins).
  // Both deny camera/mic/geolocation/notifications and present a plain Chrome User-Agent — Electron's
  // default UA token makes Google & co. refuse sign-in inside embedded browsers.
  try {
    const { session } = require('electron');
    const chromeVersion = process.versions.chrome || '140.0.0.0';
    const platform =
      process.platform === 'win32'
        ? 'Windows NT 10.0; Win64; x64'
        : process.platform === 'darwin'
          ? 'Macintosh; Intel Mac OS X 10_15_7'
          : 'X11; Linux x86_64';
    const browserUA = `Mozilla/5.0 (${platform}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVersion} Safari/537.36`;
    for (const part of ['persist:flowr-browser', 'flowr-browser-private']) {
      const browserSession = session.fromPartition(part);
      browserSession.setPermissionRequestHandler((_wc, permission, callback, details) =>
        callback(browserPermissionAllowed(permission, details)),
      );
      try {
        browserSession.setPermissionCheckHandler((_wc, permission, _origin, details) =>
          browserPermissionAllowed(permission, details),
        );
      } catch (_) {
        /* older Electron */
      }
      // Cookie policy: strip Cookie / Set-Cookie for blocked requests.
      try {
        browserSession.webRequest.onBeforeSendHeaders((details, callback) => {
          const mode = browserPaneSettings.cookies;
          const site = String((details.requestHeaders && details.requestHeaders['Sec-Fetch-Site']) || '').toLowerCase();
          if (mode === 'block_all' || (mode === 'block_third_party' && site === 'cross-site')) {
            const headers = { ...details.requestHeaders };
            for (const key of Object.keys(headers)) if (key.toLowerCase() === 'cookie') delete headers[key];
            return callback({ requestHeaders: headers });
          }
          callback({ requestHeaders: details.requestHeaders });
        });
        browserSession.webRequest.onHeadersReceived((details, callback) => {
          const mode = browserPaneSettings.cookies;
          const site = String((details.requestHeaders && details.requestHeaders['Sec-Fetch-Site']) || '').toLowerCase();
          if (mode === 'block_all' || (mode === 'block_third_party' && site === 'cross-site')) {
            const headers = { ...details.responseHeaders };
            for (const key of Object.keys(headers)) if (key.toLowerCase() === 'set-cookie') delete headers[key];
            return callback({ responseHeaders: headers });
          }
          callback({ responseHeaders: details.responseHeaders });
        });
      } catch (_) {
        /* webRequest unavailable */
      }
      browserSession.setUserAgent(browserUA);
    }
  } catch {
    /* older Electron or missing session API */
  }

  // app.quit() from a lost single-instance race is asynchronous — without this
  // guard the losing instance still boots a full server + window before dying,
  // leaving the user staring at a window whose server is gone.
  if (!gotTheLock) return;

  debugLog('app.whenReady');
  registerFlowrProtocol();
  const initialLink = deepLinkFromArgv(process.argv);
  if (initialLink) pendingDeepLink = initialLink;

  // Minimal app menu without Electron's built-in zoom roles: those pinned zoomOut/zoomIn to
  // Ctrl+-/Ctrl+Plus on the default menu and fought the renderer's interface-zoom setting
  // (only "zoom out" appeared to work). Zoom keys are handled in the renderer instead.
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
      {
        label: 'Edit',
        submenu: [
          { role: 'undo' },
          { role: 'redo' },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'selectAll' },
        ],
      },
      {
        label: 'View',
        submenu: [
          { role: 'reload' },
          { role: 'forceReload' },
          { role: 'toggleDevTools' },
          { type: 'separator' },
          { role: 'togglefullscreen' },
        ],
      },
      { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'close' }] },
    ]),
  );

  ipcMain.handle('window:is-fullscreen', async () => {
    return mainWindow ? mainWindow.isFullScreen() : false;
  });

  // Settings → Appearance → Interface scale: percent 90–110, clamped and rounded to steps of 5.
  ipcMain.handle('window:set-zoom', async (_event, pct) => {
    const rounded = typeof pct === 'number' && Number.isFinite(pct) ? Math.round(pct / 5) * 5 : 100;
    const clamped = Math.min(110, Math.max(90, rounded));
    try {
      if (mainWindow && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
        mainWindow.webContents.setZoomFactor(clamped / 100);
      }
    } catch (err) {
      debugLog(`Zoom factor failed: ${err.message}`);
    }
    return clamped;
  });

  // Settings → Notifications: real OS notification (test button, task reminders, AI finished).
  ipcMain.handle('notify:show', async (_event, opts) => {
    try {
      if (!Notification.isSupported()) return { shown: false };
      const title = String(opts && opts.title ? opts.title : 'Flowr').slice(0, 120);
      const body = String(opts && opts.body ? opts.body : '').slice(0, 400);
      // Flowr icon instead of the default Electron icon (Windows + macOS).
      const iconCandidates = [
        path.join(__dirname, '../icons/icon.png'),
        path.join(process.resourcesPath || '', 'icons/icon.png'),
      ];
      const iconPath = iconCandidates.find((p) => { try { return fs.existsSync(p); } catch (_) { return false; } });
      const n = new Notification({ title, body, silent: !!(opts && opts.silent), ...(iconPath ? { icon: iconPath } : {}) });
      n.on('click', () => {
        try {
          if (mainWindow) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.show();
            mainWindow.focus();
          }
        } catch (_) { /* best-effort */ }
      });
      n.show();
      debugLog('notify:show sent ' + title);
      return { shown: true };
    } catch (err) {
      debugLog('notify:show failed: ' + (err && err.message));
      return { shown: false };
    }
  });

  // Reveal a file/folder inside the vault in the OS file manager.
  ipcMain.handle('shell:reveal', async (_event, targetPath) => {
    if (typeof targetPath !== 'string' || !targetPath) return false;
    shell.showItemInFolder(targetPath);
    return true;
  });

  // Embedded browser preferences from the browser pane settings popover.
  ipcMain.handle('browser:set-settings', async (_event, next) => {
    if (next && typeof next === 'object') {
      if (next.cookies === 'allow' || next.cookies === 'block_third_party' || next.cookies === 'block_all') {
        browserPaneSettings.cookies = next.cookies;
      }
      if (next.permissions && typeof next.permissions === 'object') {
        for (const key of ['location', 'camera', 'microphone', 'notifications', 'clipboard']) {
          if (typeof next.permissions[key] === 'boolean') {
            browserPaneSettings.permissions[key] = next.permissions[key];
          }
        }
      }
    }
    return { ok: true, settings: browserPaneSettings };
  });

  // Clear cookies + site data/cache for both embedded-browser partitions.
  ipcMain.handle('browser:clear-data', async () => {
    try {
      const { session } = require('electron');
      for (const part of ['persist:flowr-browser', 'flowr-browser-private']) {
        try {
          const s = session.fromPartition(part);
          await s.clearStorageData({
            storages: ['appcache', 'cookies', 'filesystem', 'indexdb', 'localstorage', 'shadercache', 'websql', 'serviceworkers', 'cachestorage'],
          });
          await s.clearCache();
        } catch (_) {
          /* partition not initialised yet */
        }
      }
      return true;
    } catch (_) {
      return false;
    }
  });

  // Native folder picker (first-run wizard, settings). createDirectory lets
  // the user make a new folder (e.g. a fresh "Flowr" vault) from the dialog.
  ipcMain.handle('dialog:pickFolder', async (_event, opts) => {
    const options = { title: 'Choose a folder', properties: ['openDirectory', 'createDirectory'] };
    if (opts && typeof opts.title === 'string' && opts.title) options.title = opts.title;
    // The wizard may pass a folder that does not exist yet (e.g. ~/Flowr).
    // Windows then shows "The folder name is not valid." — walk up to the
    // nearest existing directory so the picker always opens somewhere valid.
    if (opts && typeof opts.defaultPath === 'string' && opts.defaultPath) {
      let candidate = path.resolve(opts.defaultPath);
      let usable = false;
      for (let i = 0; i < 40; i++) {
        try {
          if (fs.statSync(candidate).isDirectory()) { usable = true; break; }
        } catch (_) { /* keep walking up */ }
        const parent = path.dirname(candidate);
        if (parent === candidate) break;
        candidate = parent;
      }
      if (usable) options.defaultPath = candidate;
    }
    if (!options.defaultPath) options.defaultPath = os.homedir();
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, options);
    return { canceled, path: canceled ? null : (filePaths && filePaths[0]) || null };
  });

  // Generates a PDF via Electron's native printToPDF, then prompts a save location - no OS
  // print dialog. pageWidthMicrons/pageHeightMicrons let custom page sizes (square,
  // presentation) print at their exact dimensions instead of a named size like 'A4'.
  // printToPDF does NOT reliably apply @media print / doesn't re-run paged.js's on-screen
  // pagination, so the export path renders un-paginated source content (margin applied via
  // the `margins` option below, not CSS @page, since that interaction is undocumented) and
  // lets Chromium's native print engine fragment it - rather than reusing paged.js's
  // pre-built page boxes, which risks doubled/blank sheets when re-flowed by Electron's own
  // print pipeline.
  //
  // IMPORTANT: printToPDF's custom `pageSize` object takes width/height in INCHES, not
  // microns - passing microns (e.g. 210000) throws "Failed to generate PDF: Printing failed"
  // with no indication of why. Verified empirically: pageSize as a string ('A4') or an
  // inches object both work; a microns-scale object fails every time. `margins` is
  // separately documented as inches, matching this.
  ipcMain.handle('pdf:export', async (_, { defaultFileName, pageWidthMicrons, pageHeightMicrons, pageBackground }) => {
    const { filePath, canceled } = await dialog.showSaveDialog(mainWindow, {
      defaultPath: defaultFileName || 'export.pdf',
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (canceled || !filePath) return { canceled: true };

    const marginIn = (PAGE_MARGIN_MM_EXPORT / 25.4);
    const pageWidthIn = pageWidthMicrons / 1000 / 25.4;
    const pageHeightIn = pageHeightMicrons / 1000 / 25.4;
    // Chromium paints the @page margin area (the page "padding" around the content box)
    // with the web contents' base background color - which Electron takes from the
    // BrowserWindow backgroundColor (#F7F7F6 light / #1E1E1D dark), NOT from CSS. That
    // made the exported pages' margins visibly darker than the white/dark content area.
    // Temporarily switch the window background to the export's own page background so
    // the paddings match the sheet, then restore it.
    const exportBg = typeof pageBackground === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(pageBackground)
      ? pageBackground
      : null;
    let prevBg = null;
    if (exportBg) {
      try {
        prevBg = mainWindow.getBackgroundColor();
        mainWindow.setBackgroundColor(exportBg);
      } catch (err) {
        debugLog(`pdf:export setBackgroundColor failed: ${err && err.message}`);
        prevBg = null;
      }
    }
    let pdfBuffer;
    try {
      pdfBuffer = await mainWindow.webContents.printToPDF({
        pageSize: { width: pageWidthIn, height: pageHeightIn },
        printBackground: true,
        margins: { top: marginIn, bottom: marginIn, left: marginIn, right: marginIn },
      });
    } finally {
      if (prevBg) {
        try {
          mainWindow.setBackgroundColor(prevBg);
        } catch (err) {
          debugLog(`pdf:export restore background failed: ${err && err.message}`);
        }
      }
    }
    await fsp.writeFile(filePath, pdfBuffer);
    return { canceled: false, filePath };
  });

  ipcMain.handle('updater:configure', async (_event, opts) => {
    const auto = opts && opts.auto === false ? false : true;
    const channel = opts && (opts.channel === 'stable' || opts.channel === 'beta') ? opts.channel : 'alpha';
    updaterPrefs = { auto, channel };
    autoUpdater.autoDownload = auto;
    // Stable only accepts full releases; beta and alpha accept prereleases too.
    try { autoUpdater.allowPrerelease = channel !== 'stable'; } catch (_) { /* older mac updater shim */ }
    debugLog('Updater: configured ' + JSON.stringify(updaterPrefs));
    return updaterPrefs;
  });

  ipcMain.handle('updater:checkForUpdates', () => {
    debugLog('Updater: checkForUpdates invoked');
    if (!app.isPackaged) {
      // Dev mode has no releases to check; never fake an available update.
      debugLog('Updater: skipped in dev mode (no releases)');
      return null;
    }
    if (updaterCheckPromise) {
      debugLog('Updater: check already in progress — reusing in-flight request');
      return updaterCheckPromise;
    }
    if (!updaterPrefs.auto) {
      // Manual check: don't download automatically, just report availability.
      autoUpdater.autoDownload = false;
    }
    updaterCheckPromise = Promise.resolve()
      .then(() => autoUpdater.checkForUpdatesAndNotify())
      .catch((err) => {
        debugLog('Updater error checking: ' + (err && err.message ? err.message : String(err)));
        return { error: err && err.message ? err.message : 'Update check failed' };
      })
      .finally(() => {
        updaterCheckPromise = null;
      });
    return updaterCheckPromise;
  });

  ipcMain.handle('updater:installUpdate', async () => {
    debugLog('Updater: installUpdate invoked');
    if (!app.isPackaged) {
      debugLog('Updater: skipped in dev mode (no releases)');
      return;
    }
    autoUpdater.quitAndInstall();
  });

  let lastUpdaterProgressPercent = -1;

  autoUpdater.on('update-available', (info) => {
    lastUpdaterProgressPercent = -1;
    debugLog('Updater: update-available ' + JSON.stringify(info));
    if (mainWindow) {
      mainWindow.webContents.send('updater:update-available', info);
    }
  });

  autoUpdater.on('update-downloaded', (info) => {
    lastUpdaterProgressPercent = -1;
    debugLog('Updater: update-downloaded ' + JSON.stringify(info));
    if (mainWindow) {
      mainWindow.webContents.send('updater:update-downloaded', info);
    }
  });

  autoUpdater.on('download-progress', (progressObj) => {
    // Send every progress tick to the UI, but only log each whole percent so a
    // 170 MB download doesn't bloat flowr-startup.log with tens of thousands of lines.
    const pct = Math.round(Number(progressObj && progressObj.percent) || 0);
    if (pct !== lastUpdaterProgressPercent) {
      lastUpdaterProgressPercent = pct;
      debugLog('Updater: download-progress ' + JSON.stringify(progressObj));
    }
    if (mainWindow) {
      mainWindow.webContents.send('updater:download-progress', progressObj);
    }
  });

  autoUpdater.on('error', (err) => {
    const message = err && err.message ? err.message : String(err);
    debugLog('Updater: error ' + message);
    if (mainWindow) {
      mainWindow.webContents.send('updater:error', message);
    }
  });

  createWindow().catch((err) => {
    debugLog('createWindow failed:', err.message);
    dialog.showErrorBox('Flowr Startup Error', err.stack || err.message);
    app.quit();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
  debugLog('=== Flowr exiting ===');
});

// Flush active turns/pending approvals, kill tracked shell children and stop the forked server before exit.
app.on('before-quit', (event) => {
  if (quitCleanupStarted) return;
  event.preventDefault();
  quitCleanupStarted = true;
  debugLog('before-quit: flushing vault and stopping server');
  postFlushAndWait(nextPort, 1500).finally(() => {
    killServerTree();
    debugLog('Next.js server closed');
    app.quit();
  });
});
