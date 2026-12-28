// Custom macOS auto-updater used in place of electron-updater's MacUpdater.
//
// electron-updater's MacUpdater refuses to apply an update unless the app is
// code-signed (it validates the new bundle's signature against the running
// one before swapping). Flowr ships unsigned on macOS (no Apple Developer
// account), so that path is dead on arrival there — it always errors out
// silently. This module replaces it with a from-scratch flow: poll GitHub
// Releases directly, download the .zip asset, and swap the .app bundle via a
// detached helper script that outlives this process. It matches the same
// event/method shape electron-updater exposes (checkForUpdates,
// quitAndInstall, 'update-available'/'update-downloaded'/'download-progress'/
// 'error' events) so electron/main.js and the renderer's flowrUpdater bridge
// need no changes.

const { app } = require('electron');
const { EventEmitter } = require('events');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, spawnSync } = require('child_process');

const REPO_OWNER = 'mishattsoy-netizen';
const REPO_NAME = 'flowr';
const LOG_DIR = path.join(os.homedir(), 'Library', 'Logs', 'Flowr');
const LOG_FILE = path.join(LOG_DIR, 'updater.log');

function log(...args) {
  const line = `[MacUpdater ${new Date().toISOString()}] ${args.join(' ')}`;
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    fs.appendFileSync(LOG_FILE, line + '\n');
  } catch (_) { /* best-effort */ }
}

// GET with redirect following (GitHub release asset downloads redirect to S3).
function httpsGet(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        httpsGet(res.headers.location, headers).then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`HTTP ${res.statusCode} for ${url}`));
        return;
      }
      resolve(res);
    });
    req.on('error', reject);
  });
}

async function fetchJson(url) {
  const res = await httpsGet(url, {
    'User-Agent': 'flowr-app-updater',
    Accept: 'application/vnd.github+json',
  });
  return new Promise((resolve, reject) => {
    let data = '';
    res.on('data', (chunk) => { data += chunk; });
    res.on('end', () => {
      try { resolve(JSON.parse(data)); } catch (e) { reject(e); }
    });
    res.on('error', reject);
  });
}

function downloadToFile(url, destPath, onProgress) {
  return new Promise((resolve, reject) => {
    httpsGet(url, { 'User-Agent': 'flowr-app-updater' }).then((res) => {
      const total = parseInt(res.headers['content-length'] || '0', 10);
      let received = 0;
      const out = fs.createWriteStream(destPath);
      res.on('data', (chunk) => {
        received += chunk.length;
        if (onProgress && total) {
          onProgress({
            percent: (received / total) * 100,
            transferred: received,
            total,
          });
        }
      });
      res.pipe(out);
      res.on('aborted', () => reject(new Error('Download aborted')));
      out.on('finish', () => out.close(() => {
        if (total && received !== total) {
          reject(new Error(`Download truncated (${received} of ${total} bytes)`));
          return;
        }
        resolve();
      }));
      out.on('error', reject);
      res.on('error', reject);
    }, reject);
  });
}

// Remove stale update temp folders left by earlier clicks/downloads, keeping the
// directory that holds the update we are about to install.
function cleanupUpdateTempDirs(keepZipPath) {
  const tmpBase = os.tmpdir();
  const keepDir = keepZipPath ? path.dirname(keepZipPath) : null;
  try {
    for (const entry of fs.readdirSync(tmpBase)) {
      if (!entry.startsWith('flowr-update-')) continue;
      const full = path.join(tmpBase, entry);
      if (keepDir && full === keepDir) continue;
      try { fs.rmSync(full, { recursive: true, force: true }); } catch (_) { /* best-effort */ }
    }
  } catch (_) { /* best-effort */ }
}

// Walk up from the running executable to find the enclosing `*.app` bundle
// root, rather than assuming /Applications — users can run from Downloads.
function findAppBundleRoot(execPath) {
  let dir = execPath;
  while (dir && dir !== path.dirname(dir)) {
    if (dir.endsWith('.app')) return dir;
    dir = path.dirname(dir);
  }
  return null;
}

function parseVersion(v) {
  const clean = String(v || '').trim().replace(/^v/i, '');
  const [core, ...rest] = clean.split('-');
  return {
    nums: core.split('.').map((n) => parseInt(n, 10) || 0),
    pre: rest.join('-'),
  };
}

// Semver precedence for prerelease tags: 0.1.0-alpha.1 < 0.1.0-alpha.2 < 0.1.0-beta.1 < 0.1.0.
function comparePrerelease(a, b) {
  if (a === b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  const as = a.split('.');
  const bs = b.split('.');
  for (let i = 0; i < Math.max(as.length, bs.length); i++) {
    const x = as[i];
    const y = bs[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const nx = /^\d+$/.test(x);
    const ny = /^\d+$/.test(y);
    if (nx && ny) {
      const d = Number(x) - Number(y);
      if (d !== 0) return d;
      continue;
    }
    if (nx !== ny) return nx ? -1 : 1;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  for (let i = 0; i < Math.max(pa.nums.length, pb.nums.length); i++) {
    const na = pa.nums[i] || 0;
    const nb = pb.nums[i] || 0;
    if (na !== nb) return na - nb;
  }
  return comparePrerelease(pa.pre, pb.pre);
}

class MacUpdater extends EventEmitter {
  constructor() {
    super();
    this._downloadedZipPath = null;
    this._downloadedVersion = null;
    this._checkPromise = null;
  }

  checkForUpdates() {
    // Single-flight: repeated clicks / background checks join the in-progress
    // check or download instead of spawning concurrent 170 MB downloads.
    if (this._checkPromise) {
      log('checkForUpdates already in progress — reusing in-flight request');
      return this._checkPromise;
    }
    this._checkPromise = this._checkForUpdates().finally(() => {
      this._checkPromise = null;
    });
    return this._checkPromise;
  }

  async _checkForUpdates() {
    log('checkForUpdates invoked');
    // Use the list endpoint (not /releases/latest) so alpha/beta tags marked as
    // GitHub pre-releases are still seen; drafts are always ignored.
    const list = await fetchJson(
      `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/releases?per_page=30`
    );
    const currentVersion = app.getVersion();
    const allowPre = this.allowPrerelease !== false;
    const candidates = (Array.isArray(list) ? list : [])
      .filter((r) => r && r.tag_name && !r.draft && (allowPre || !r.prerelease))
      .sort((x, y) => compareVersions(y.tag_name, x.tag_name));
    const release = candidates[0];
    if (!release) {
      log('No releases found on GitHub');
      throw new Error('Could not read any Flowr release from GitHub.');
    }

    const latestVersion = release.tag_name;
    log(`current=${currentVersion} latest=${latestVersion}`);

    if (compareVersions(latestVersion, currentVersion) <= 0) {
      log('No update available');
      return null;
    }

    const assetNames = (release.assets || []).map((a) => a.name);
    const asset = (release.assets || []).find((a) => a.name.endsWith('.zip'));
    if (!asset) {
      const detail = assetNames.length ? `assets: ${assetNames.join(', ')}` : 'the release has no assets yet';
      const message = `Release ${latestVersion} has no macOS update package (.zip) yet — ${detail}. The macOS build may still be running or failed; try again later or download the DMG from the release page.`;
      log(`No .zip asset for ${latestVersion} — ${detail}`);
      this.emit('error', new Error(message));
      throw new Error(message);
    }

    if (
      this._downloadedVersion === latestVersion &&
      this._downloadedZipPath &&
      fs.existsSync(this._downloadedZipPath)
    ) {
      log(`Update ${latestVersion} already downloaded at ${this._downloadedZipPath}`);
      this.emit('update-downloaded', { version: latestVersion });
      return { version: latestVersion };
    }

    this.emit('update-available', { version: latestVersion });

    cleanupUpdateTempDirs(this._downloadedZipPath);
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-update-'));
    const zipPath = path.join(tmpDir, asset.name);

    try {
      await downloadToFile(asset.browser_download_url, zipPath, (progress) => {
        this.emit('download-progress', progress);
      });
    } catch (err) {
      log(`Download failed for ${latestVersion}: ${err.message}`);
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) { /* best-effort */ }
      this.emit('error', err);
      throw err;
    }

    const stat = fs.statSync(zipPath);
    if (asset.size && stat.size !== asset.size) {
      const message = `Downloaded update for ${latestVersion} is incomplete (${stat.size} of ${asset.size} bytes). Please try again.`;
      log(message);
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) { /* best-effort */ }
      const err = new Error(message);
      this.emit('error', err);
      throw err;
    }

    // A truncated/HTML error page download would otherwise report “downloaded”
    // and then fail silently during the swap. Validate the archive before
    // presenting Relaunch to update.
    const zipCheck = spawnSync('/usr/bin/unzip', ['-tq', zipPath]);
    if (zipCheck.error || zipCheck.status !== 0) {
      const message = `Downloaded update for ${latestVersion} is corrupt (zip check failed). Please try again.`;
      log(message);
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) { /* best-effort */ }
      const err = new Error(message);
      this.emit('error', err);
      throw err;
    }

    this._downloadedZipPath = zipPath;
    this._downloadedVersion = latestVersion;
    cleanupUpdateTempDirs(zipPath);
    log(`Downloaded update to ${zipPath}`);
    this.emit('update-downloaded', { version: latestVersion });
    return { version: latestVersion };
  }

  quitAndInstall() {
    if (!this._downloadedZipPath) {
      log('quitAndInstall called with no downloaded update — ignoring');
      return;
    }

    const appBundle = findAppBundleRoot(process.execPath);
    if (!appBundle) {
      log('Could not resolve running .app bundle path — aborting install');
      this.emit('error', new Error('Could not resolve app bundle path'));
      return;
    }

    const zipPath = this._downloadedZipPath;
    const pid = process.pid;
    const swapTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-swap-'));
    const scriptPath = path.join(swapTmpDir, 'swap.sh');

    // Runs detached, after this process has exited, so it can safely replace
    // the bundle currently backing our own running executable. `ditto -x -k`
    // (not `unzip`) preserves the .app's extended attrs/resource forks.
    const script = `#!/bin/bash
exec >> "${LOG_FILE}" 2>&1
echo "[swap $(date)] waiting for pid ${pid} to exit"
while kill -0 ${pid} 2>/dev/null; do sleep 0.2; done
echo "[swap] extracting ${zipPath}"
ditto -x -k "${zipPath}" "${swapTmpDir}/extracted"
NEW_APP=$(find "${swapTmpDir}/extracted" -maxdepth 1 -name "*.app" | head -n 1)
if [ -z "$NEW_APP" ]; then
  echo "[swap] ERROR: no .app found in extracted update"
  exit 1
fi
echo "[swap] replacing ${appBundle} with $NEW_APP"
rm -rf "${appBundle}"
mv "$NEW_APP" "${appBundle}"
xattr -cr "${appBundle}"
echo "[swap] relaunching"
open "${appBundle}"
rm -rf "${swapTmpDir}"
`;

    fs.writeFileSync(scriptPath, script, { mode: 0o755 });
    log(`Spawning swap script ${scriptPath}`);

    const child = spawn('/bin/bash', [scriptPath], {
      detached: true,
      stdio: 'ignore',
    });
    child.unref();

    app.quit();
  }
}

const macUpdater = new MacUpdater();
macUpdater.autoDownload = true;
macUpdater.logger = {
  info: (msg) => log('[INFO]', msg),
  warn: (msg) => log('[WARN]', msg),
  error: (msg) => log('[ERROR]', msg),
};

// Mirror electron-updater's checkForUpdatesAndNotify() name used by main.js.
macUpdater.checkForUpdatesAndNotify = () => macUpdater.checkForUpdates();

module.exports = { autoUpdater: macUpdater };
