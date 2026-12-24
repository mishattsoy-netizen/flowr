import * as fs from 'node:fs';
import * as path from 'node:path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import type { VaultRepo } from '@/lib/vault/repo';

/**
 * Bundled skills library: seeding, install, remove, enable/disable.
 *
 * The library ships in src/lib/skills/library/<slug>/SKILL.md. Installing a skill copies the
 * folder into the vault's skills/ directory — afterwards it is a plain vault file the user
 * owns (the app never overwrites it). flowr.yaml keeps `skills.seeded` (names already offered
 * once, so a removed skill is not re-added) and `skills.disabled` (hidden from the prompt).
 */

export interface LibrarySkill {
  /** Skill name (= library folder name). */
  name: string;
  description: string;
  /** Library group from frontmatter `bundle`: core | coding | … */
  bundle: string;
  version: string;
  /** Folder name inside the library. */
  dir: string;
}

export interface SkillActionOutcome {
  ok: boolean;
  installed?: string[];
  message?: string;
}

/** Bundles seeded into every vault by default. */
export const DEFAULT_SEED_BUNDLES = ['core', 'coding'];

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
  for (const d of dirs) {
    if (!d.isDirectory() || d.name.startsWith('.')) continue;
    const skillMd = path.join(root, d.name, 'SKILL.md');
    if (!fs.existsSync(skillMd)) continue;
    const fm = readSkillFrontmatter(skillMd);
    const name = typeof fm.name === 'string' && fm.name.trim() ? fm.name.trim() : d.name;
    out.push({
      name,
      description: typeof fm.description === 'string' ? fm.description.trim() : '',
      bundle: typeof fm.bundle === 'string' && fm.bundle.trim() ? fm.bundle.trim() : 'core',
      version: fm.version !== undefined ? String(fm.version) : '1',
      dir: d.name,
    });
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
  const order = (b: string) => (b === 'core' ? 0 : b === 'coding' ? 1 : 2);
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
 * Only names not yet recorded in skills.seeded are offered; an existing skills/<slug>
 * folder is never overwritten. Idempotent — used by initVault and the vault-open migration.
 * Returns the names it actually installed.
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
  const installed: string[] = [];
  let seededChanged = false;
  for (const s of lib) {
    if (seededSet.has(s.name)) continue; // already offered once — never re-add or overwrite
    const dest = path.join(vaultDir, 'skills', s.dir);
    if (!fs.existsSync(path.join(dest, 'SKILL.md'))) {
      copyDir(path.join(root, s.dir), dest);
      installed.push(s.name);
    }
    seeded.push(s.name);
    seededSet.add(s.name);
    seededChanged = true;
  }
  if (seededChanged) writeSeededToFile(vaultDir, seeded);
  return installed;
}

/** Install one library skill into the vault (no overwrite). Records it in skills.seeded. */
export async function installSkill(repo: VaultRepo, name: string, root: string = libraryRoot()): Promise<SkillActionOutcome> {
  const wanted = name.trim().toLowerCase();
  const skill = listLibrary(root).find((s) => s.name.toLowerCase() === wanted || s.dir.toLowerCase() === wanted);
  if (!skill) return { ok: false, installed: [], message: `No library skill named "${name}".` };
  const dest = path.join(repo.vaultDir, 'skills', skill.dir);
  const already = fs.existsSync(path.join(dest, 'SKILL.md'));
  if (!already) copyDir(path.join(root, skill.dir), dest);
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
  const cfg = await repo.getConfig();
  const cur = cfg.skills.disabled;
  const has = cur.some((n) => n.toLowerCase() === wanted.toLowerCase());
  const changed = enabled ? has : !has;
  if (!changed) return { ok: true };
  const next = enabled ? cur.filter((n) => n.toLowerCase() !== wanted.toLowerCase()) : [...cur, wanted];
  await repo.updateConfig({ skills: { disabled: next } });
  return { ok: true };
}
