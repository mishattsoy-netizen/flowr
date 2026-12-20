// Production build: next build, then copy static assets into the standalone
// output (Electron's runner serves .next/standalone).
const { spawnSync } = require('child_process');
const fs = require('fs');

console.log('[build] next build');
const result = spawnSync('npx', ['next', 'build'], { stdio: 'inherit', shell: true });
let status = result.status ?? 1;

if (status === 0) {
  try {
    fs.cpSync('public', '.next/standalone/public', { recursive: true, force: true });
    fs.cpSync('.next/static', '.next/standalone/.next/static', { recursive: true, force: true });
    fs.cpSync('src/lib/vault/seed', '.next/standalone/src/lib/vault/seed', { recursive: true, force: true });
    console.log('[build] static files copied to standalone output');
  } catch (e) {
    console.error('[build] failed to copy static files to standalone:', e);
    status = 1;
  }
}

process.exit(status);
