// electron-builder afterPack hook.
//
// Next's standalone output carries its own traced copy of better-sqlite3
// (`.next/standalone/node_modules/better-sqlite3`), made during `next build` — i.e. the
// Node-ABI prebuild. electron-builder only rebuilds the root `node_modules/better-sqlite3`
// for Electron's Node, and the forked Next server runs under Electron (ELECTRON_RUN_AS_NODE),
// so the standalone copy must be the Electron build too — otherwise `require('better-sqlite3')`
// throws NODE_MODULE_VERSION mismatch and every vault API answers 500.
// Copy the rebuilt binary over every better_sqlite3.node inside the packed app (before signing).
const fs = require('fs');
const path = require('path');

function findNodeFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) findNodeFiles(full, out);
    else if (entry.name === 'better_sqlite3.node') out.push(full);
  }
  return out;
}

exports.default = async function afterPack(context) {
  const rebuilt = path.join(
    context.packager.projectDir,
    'node_modules', 'better-sqlite3', 'build', 'Release', 'better_sqlite3.node',
  );
  if (!fs.existsSync(rebuilt)) {
    console.warn('[afterPack] rebuilt better_sqlite3.node not found — skipping');
    return;
  }

  const appOutDir = context.appOutDir;
  const product = context.packager.appInfo.productFilename;
  const resources = [
    path.join(appOutDir, `${product}.app`, 'Contents', 'Resources'),
    path.join(appOutDir, 'resources'),
  ].find((p) => fs.existsSync(p));
  if (!resources) {
    console.warn('[afterPack] resources dir not found — skipping');
    return;
  }
  const unpacked = path.join(resources, 'app.asar.unpacked');
  const root = fs.existsSync(unpacked) ? unpacked : resources;

  const targets = findNodeFiles(root);
  let copied = 0;
  for (const target of targets) {
    fs.copyFileSync(rebuilt, target);
    copied++;
  }
  console.log(`[afterPack] better_sqlite3.node (${fs.statSync(rebuilt).size} bytes) copied to ${copied} place(s)`);
};
