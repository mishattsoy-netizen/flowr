import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash } from 'node:crypto';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import type { VaultRepo } from '@/lib/vault/repo';
import { listSkills } from '@/lib/vault/skills';

/**
 * Bundled skills library: seeding, install, remove, enable/disable.
 *
 * The library ships in src/lib/skills/library/<slug>/SKILL.md. Installing a skill copies the
 * folder into the vault's skills/ directory — afterwards it is a plain vault file the user
 * owns (the app never overwrites it). flowr.yaml keeps `skills.seeded` (names already offered
 * once, so a removed skill is not re-added) and `skills.disabled` (hidden from the prompt).
 *
 * `.flowr/cache/skills-state.json` remembers the sha256 of every bundled SKILL.md the app
 * installed. When the library ships a newer version, seedBundledSkills refreshes a vault copy
 * with the version bump rule: the bundled skill wins unless the vault copy is newer (its
 * frontmatter `version` is higher than the library's). An untouched old copy (hash matches the
 * last installed one, or its frontmatter still says `source: bundled`) is refreshed even when
 * the library changed without bumping its version; a copy whose version is at least the
 * library's is left alone.
 */

export interface LibrarySkill {
  /** Skill name (= library folder name). */
  name: string;
  description: string;
  /** Library group from frontmatter `bundle`: core | coding | … */
  bundle: string;
  version: string;
  /** Vital skills are always on and cannot be hidden or removed by the user. */
  vital: boolean;
  /** Folder name inside the library. */
  dir: string;
}

export interface SkillActionOutcome {
  ok: boolean;
  installed?: string[];
  message?: string;
}

/** Bundles seeded into every vault by default. */
export const DEFAULT_SEED_BUNDLES = ['core', 'coding', 'design'];

export function libraryRoot(): string {
  return path.join(process.cwd(), 'src', 'lib', 'skills', 'library');
}

function parseFrontmatter(raw: string): Record<string, unknown> {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw.replace(/^\uFEFF/, ''));
  if (!m) return {};
  try {
    return ((parseYaml(m[1]) ?? {}) as Record<string, unknown>) || {};
  } catch {
    return {};
  }
}

function readSkillFrontmatter(skillMd: string): Record<string, unknown> {
  try {
    return parseFrontmatter(fs.readFileSync(skillMd, 'utf8'));
  } catch {
    return {};
  }
}

/** Every skill available in the bundled library (sorted by name). Missing library → []. */
export function listLibrary(root: string = libraryRoot()): LibrarySkill[] {
  const out: LibrarySkill[] = [];
  let dirs: fs.Dirent[] = [];
  try {
    dirs = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return out;
  }
  const add = (dirRel: string, fallbackName: string) => {
    const skillMd = path.join(root, dirRel, 'SKILL.md');
    if (!fs.existsSync(skillMd)) return;
    const fm = readSkillFrontmatter(skillMd);
    const name = typeof fm.name === 'string' && fm.name.trim() ? fm.name.trim() : fallbackName;
    out.push({
      name,
      description: typeof fm.description === 'string' ? fm.description.trim() : '',
      bundle: typeof fm.bundle === 'string' && fm.bundle.trim() ? fm.bundle.trim() : 'core',
    vital: fm.vital === true,
      version: fm.version !== undefined ? String(fm.version) : '1',
      dir: dirRel,
    });
  };
  for (const d of dirs) {
    if (!d.isDirectory() || d.name.startsWith('.')) continue;
    if (fs.existsSync(path.join(root, d.name, 'SKILL.md'))) {
      add(d.name, d.name);
      continue;
    }
    // Bundle folder (e.g. library/design/<skill>/SKILL.md): one level of grouping.
    let subs: fs.Dirent[] = [];
    try {
      subs = fs.readdirSync(path.join(root, d.name), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const sub of subs) {
      if (!sub.isDirectory() || sub.name.startsWith('.')) continue;
      add(`${d.name}/${sub.name}`, sub.name);
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Library skills grouped by bundle (core first, then coding, then any others alphabetically). */
export function listLibraryBundles(root: string = libraryRoot()): { bundle: string; skills: LibrarySkill[] }[] {
  const groups = new Map<string, LibrarySkill[]>();
  for (const s of listLibrary(root)) {
    const list = groups.get(s.bundle) ?? [];
    list.push(s);
    groups.set(s.bundle, list);
  }
  const order = (b: string) => (b === 'core' ? 0 : b === 'coding' ? 1 : b === 'design' ? 2 : 3);
  return [...groups.entries()]
    .map(([bundle, skills]) => ({ bundle, skills }))
    .sort((a, b) => order(a.bundle) - order(b.bundle) || a.bundle.localeCompare(b.bundle));
}

function copyDir(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const s = path.join(src, e.name);
    const d = path.join(dest, e.name);
    if (e.isDirectory()) copyDir(s, d);
    else if (e.isFile()) fs.copyFileSync(s, d);
  }
}

function readSeededFromFile(vaultDir: string): string[] {
  try {
    const cfg = parseYaml(fs.readFileSync(path.join(vaultDir, 'flowr.yaml'), 'utf8')) as { skills?: { seeded?: unknown } } | null;
    const list = cfg && typeof cfg === 'object' ? cfg.skills?.seeded : undefined;
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function statePath(vaultDir: string): string {
  return path.join(vaultDir, '.flowr', 'cache', 'skills-state.json');
}

/** Recorded hashes of installed bundled SKILL.md files (name → sha256). Missing file → {}. */
function readHashes(vaultDir: string): Record<string, string> {
  try {
    const raw = JSON.parse(fs.readFileSync(statePath(vaultDir), 'utf8')) as { hashes?: Record<string, unknown> };
    const out: Record<string, string> = {};
    if (raw && typeof raw.hashes === 'object' && raw.hashes) {
      for (const [k, v] of Object.entries(raw.hashes)) if (typeof v === 'string') out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

function writeHashes(vaultDir: string, hashes: Record<string, string>): void {
  try {
    fs.mkdirSync(path.dirname(statePath(vaultDir)), { recursive: true });
    fs.writeFileSync(statePath(vaultDir), JSON.stringify({ hashes }, null, 2), 'utf8');
  } catch {
    // best effort — a missing state file only means the next library bump treats the copy
    // through the one-time version rule, never that a user edit becomes fair game
  }
}

function librarySkillHash(root: string, dir: string): string {
  return sha256(fs.readFileSync(path.join(root, dir, 'SKILL.md'), 'utf8'));
}

function versionOf(fm: Record<string, unknown>): number {
  const n = Number(fm.version);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

/** Overwrite an old bundled copy with the library version (SKILL.md + sub-folders like references/). */
function refreshBundledFolder(root: string, dir: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  fs.copyFileSync(path.join(root, dir, 'SKILL.md'), path.join(dest, 'SKILL.md'));
  for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    if (e.name === 'SKILL.md' || e.name.startsWith('.')) continue;
    const s = path.join(root, dir, e.name);
    const d = path.join(dest, e.name);
    if (e.isDirectory()) copyDir(s, d);
    else if (e.isFile()) fs.copyFileSync(s, d);
  }
}

/** init-time variant of the config update (no repo yet): add names to flowr.yaml skills.seeded. */
function writeSeededToFile(vaultDir: string, seeded: string[]): void {
  const file = path.join(vaultDir, 'flowr.yaml');
  let cfg: Record<string, unknown> = { version: 1 };
  try {
    const parsed = parseYaml(fs.readFileSync(file, 'utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) cfg = parsed as Record<string, unknown>;
  } catch {
    // start from defaults
  }
  const skills =
    cfg.skills && typeof cfg.skills === 'object' && !Array.isArray(cfg.skills) ? (cfg.skills as Record<string, unknown>) : {};
  cfg.skills = { dirs: ['skills'], ...skills, seeded };
  fs.writeFileSync(file, stringifyYaml(cfg, { lineWidth: 0 }), 'utf8');
}

/**
 * Copy library skills of the given bundles into the vault's skills/ folder.
 * New names not yet recorded in skills.seeded are installed; an existing folder is refreshed
 * only when it is an untouched, older bundled copy (see the header note) and is never
 * overwritten once the user edited it. Removed skills are not re-added. Idempotent — used by
 * initVault and the vault-open migration. Returns the names it newly installed.
 */
export function seedBundledSkills(
  vaultDir: string,
  bundles: string[] = DEFAULT_SEED_BUNDLES,
  root: string = libraryRoot(),
): string[] {
  const lib = listLibrary(root).filter((s) => bundles.includes(s.bundle));
  if (!lib.length) return [];
  const seeded = readSeededFromFile(vaultDir);
  const seededSet = new Set(seeded);
  const hashes = readHashes(vaultDir);
  let hashesChanged = false;
  const installed: string[] = [];
  let seededChanged = false;
  for (const s of lib) {
    const dest = path.join(vaultDir, 'skills', path.basename(s.dir));
    const destMd = path.join(dest, 'SKILL.md');
    const libHash = librarySkillHash(root, s.dir);
    if (!fs.existsSync(destMd)) {
      if (seededSet.has(s.name)) continue; // removed by the user — never re-add
      copyDir(path.join(root, s.dir), dest);
      installed.push(s.name);
      seeded.push(s.name);
      seededSet.add(s.name);
      seededChanged = true;
      hashes[s.name] = libHash;
      hashesChanged = true;
      continue;
    }
    if (!seededSet.has(s.name)) {
      seeded.push(s.name);
      seededSet.add(s.name);
      seededChanged = true;
    }
    const installedRaw = fs.readFileSync(destMd, 'utf8');
    const installedHash = sha256(installedRaw);
    if (installedHash === libHash) {
      if (hashes[s.name] !== libHash) {
        hashes[s.name] = libHash;
        hashesChanged = true;
      }
      continue;
    }
    // Different from the library copy. Version bump rule: the bundled skill wins unless the vault
    // copy is newer (higher frontmatter version — the user bumped it). An untouched copy is
    // refreshed too, so a library change that did not bump the version still reaches the vault.
    const stored = hashes[s.name];
    const fm = parseFrontmatter(installedRaw);
    const libVersion = versionOf({ version: s.version });
    // Only an explicit numeric frontmatter version counts — a file the user rewrote without
    // frontmatter has no version and must not be treated as an older bundled copy.
    const rawVaultVersion = Number(fm.version);
    const vaultVersion = Number.isFinite(rawVaultVersion) && rawVaultVersion > 0 ? rawVaultVersion : null;
    if (vaultVersion !== null && vaultVersion > libVersion) continue;
    const untouched = stored
      ? stored === installedHash
      : typeof fm.source === 'string' && fm.source === 'bundled';
    if ((vaultVersion !== null && vaultVersion < libVersion) || untouched) {
      refreshBundledFolder(root, s.dir, dest);
      hashes[s.name] = libHash;
      hashesChanged = true;
    }
  }
  if (seededChanged) writeSeededToFile(vaultDir, seeded);
  if (hashesChanged) writeHashes(vaultDir, hashes);
  return installed;
}

/** Install one library skill into the vault (no overwrite). Records it in skills.seeded. */
export async function installSkill(repo: VaultRepo, name: string, root: string = libraryRoot()): Promise<SkillActionOutcome> {
  const wanted = name.trim().toLowerCase();
  const skill = listLibrary(root).find((s) => s.name.toLowerCase() === wanted || s.dir.toLowerCase() === wanted);
  if (!skill) return { ok: false, installed: [], message: `No library skill named "${name}".` };
  const dest = path.join(repo.vaultDir, 'skills', path.basename(skill.dir));
  const already = fs.existsSync(path.join(dest, 'SKILL.md'));
  if (!already) {
    copyDir(path.join(root, skill.dir), dest);
    const hashes = readHashes(repo.vaultDir);
    hashes[skill.name] = librarySkillHash(root, skill.dir);
    writeHashes(repo.vaultDir, hashes);
  }
  const cfg = await repo.getConfig();
  if (!cfg.skills.seeded.includes(skill.name)) {
    await repo.updateConfig({ skills: { seeded: [...cfg.skills.seeded, skill.name] } });
  }
  return {
    ok: true,
    installed: already ? [] : [skill.name],
    message: already ? `Skill "${skill.name}" is already installed.` : undefined,
  };
}

/** Install every library skill of a bundle (e.g. "coding"). */
export async function installBundle(repo: VaultRepo, bundle: string, root: string = libraryRoot()): Promise<SkillActionOutcome> {
  const skills = listLibrary(root).filter((s) => s.bundle === bundle);
  if (!skills.length) return { ok: false, installed: [], message: `No library bundle named "${bundle}".` };
  const installed: string[] = [];
  for (const s of skills) {
    const r = await installSkill(repo, s.name, root);
    if (r.installed?.length) installed.push(...r.installed);
  }
  return { ok: true, installed };
}

/** Remove an installed skill's folder. The name stays in skills.seeded, so it is not re-seeded. */
export async function removeSkill(repo: VaultRepo, name: string): Promise<SkillActionOutcome> {
  const wanted = name.trim().toLowerCase();
  const vitalHit = listSkills(repo.vaultDir).find(
    (s) => s.vital && (s.name.toLowerCase() === wanted || s.dir.toLowerCase() === wanted),
  );
  if (vitalHit) {
    return { ok: false, message: `"${vitalHit.name}" is a vital skill — it is always on and cannot be removed.` };
  }
  const dir = path.join(repo.vaultDir, 'skills');
  let target: string | null = null;
  let canonical = name.trim();
  try {
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!d.isDirectory() || d.name.startsWith('.')) continue;
      const fm = readSkillFrontmatter(path.join(dir, d.name, 'SKILL.md'));
      const fmName = typeof fm.name === 'string' ? fm.name.trim() : '';
      if (d.name.toLowerCase() === wanted || fmName.toLowerCase() === wanted) {
        target = path.join(dir, d.name);
        canonical = fmName || d.name;
        break;
      }
    }
  } catch {
    // no skills/ folder
  }
  if (!target) return { ok: false, installed: [], message: `Skill "${name}" is not installed.` };
  fs.rmSync(target, { recursive: true, force: true });
  const hashes = readHashes(repo.vaultDir);
  const hashKeys = Object.keys(hashes).filter((k) => k.toLowerCase() === canonical.toLowerCase() || k.toLowerCase() === wanted);
  if (hashKeys.length) {
    for (const k of hashKeys) delete hashes[k];
    writeHashes(repo.vaultDir, hashes);
  }
  const cfg = await repo.getConfig();
  const disabled = cfg.skills.disabled.filter((n) => n.toLowerCase() !== canonical.toLowerCase() && n.toLowerCase() !== wanted);
  if (disabled.length !== cfg.skills.disabled.length) {
    await repo.updateConfig({ skills: { disabled } });
  }
  return { ok: true, installed: [], message: `Removed "${canonical}".` };
}

/** Hide or show a skill in the prompt index (flowr.yaml skills.disabled). */
export async function setSkillEnabled(repo: VaultRepo, name: string, enabled: boolean): Promise<SkillActionOutcome> {
  const wanted = name.trim();
  if (!wanted) return { ok: false, message: 'A skill name is required.' };
  const vitalHit = listSkills(repo.vaultDir).find(
    (s) => s.vital && (s.name.toLowerCase() === wanted.toLowerCase() || s.dir.toLowerCase() === wanted.toLowerCase()),
  );
  if (vitalHit && !enabled) {
    return { ok: false, message: `"${vitalHit.name}" is a vital skill — it is always on and cannot be hidden.` };
  }
  const cfg = await repo.getConfig();
  const cur = cfg.skills.disabled;
  const has = cur.some((n) => n.toLowerCase() === wanted.toLowerCase());
  const changed = enabled ? has : !has;
  if (!changed) return { ok: true };
  const next = enabled ? cur.filter((n) => n.toLowerCase() !== wanted.toLowerCase()) : [...cur, wanted];
  await repo.updateConfig({ skills: { disabled: next } });
  return { ok: true };
}
