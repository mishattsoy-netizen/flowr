// Production build: next build, then copy static assets into the standalone
// output (Electron's runner serves .next/standalone) and repair Turbopack's
// external-package aliases.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

console.log('[build] next build');
const result = spawnSync('npx', ['next', 'build'], { stdio: 'inherit', shell: true });
let status = result.status ?? 1;

// Turbopack (Next 16) compiles every `serverExternalPackages` entry (better-sqlite3,
// pdfjs-dist, @napi-rs/canvas) into a hashed alias symlink
// `.next/node_modules/<pkg>-<hash>` pointing at THIS machine's node_modules. Those alias
// links are not shipped in the packaged app (nested node_modules, absolute targets), so the
// packaged server died with `Cannot find module 'better-sqlite3-90e2652d1716b047'` and
// every vault route answered 500. Rewrite the alias ids back to the real package names
// (they resolve to `.next/standalone/node_modules/<pkg>`) and drop the links.
function fixTurbopackExternalAliases() {
  const aliasRoots = ['.next/node_modules', '.next/standalone/.next/node_modules'];
  const aliases = new Map();
  const collect = (dir, prefix) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        const target = fs.readlinkSync(full).split(path.sep).join('/');
        const marker = '/node_modules/';
        const at = target.lastIndexOf(marker);
        const real = at >= 0 ? target.slice(at + marker.length) : path.basename(target);
        aliases.set(prefix + entry.name, real);
      } else if (entry.isDirectory()) {
        collect(full, `${prefix}${entry.name}/`);
      }
    }
  };
  for (const root of aliasRoots) if (fs.existsSync(root)) collect(root, '');
  if (aliases.size === 0) return 0;

  let edited = 0;
  const rewrite = (file) => {
    const before = fs.readFileSync(file, 'utf8');
    let after = before;
    for (const [alias, real] of aliases) after = after.split(alias).join(real);
    if (after !== before) {
      fs.writeFileSync(file, after);
      edited++;
    }
  };
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.js')) rewrite(full);
    }
  };
  for (const dir of ['.next/server', '.next/standalone/.next/server']) {
    if (fs.existsSync(dir)) walk(dir);
  }
  for (const root of aliasRoots) fs.rmSync(root, { recursive: true, force: true });
  return edited;
}

if (status === 0) {
  try {
    fs.cpSync('public', '.next/standalone/public', { recursive: true, force: true });
    fs.cpSync('.next/static', '.next/standalone/.next/static', { recursive: true, force: true });
    console.log('[build] static files copied to standalone output');
    const edited = fixTurbopackExternalAliases();
    console.log(`[build] turbopack external aliases rewritten in ${edited} file(s)`);
  } catch (e) {
    console.error('[build] post-build step failed:', e);
    status = 1;
  }
}

process.exit(status);
