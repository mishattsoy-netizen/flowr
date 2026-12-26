import * as fs from 'node:fs';
import * as path from 'node:path';
import { parse as parseYaml } from 'yaml';

/** A skill as the app sees it: skills/<dir>/SKILL.md plus optional linked files. */
export interface SkillInfo {
  name: string;
  description: string;
  /** Folder name under skills/ (the stable key). */
  dir: string;
  /** Vault-relative path of the SKILL.md file. */
  path: string;
  /** Provenance from frontmatter `source` (bundled = shipped with the app, agent = created by Flowr). */
  source: 'bundled' | 'user' | 'agent';
  /** Optional library group from frontmatter `bundle` (e.g. coding, design). */
  bundle: string | null;
  /** False when the skill name or folder is listed in flowr.yaml skills.disabled (vital skills are always true). */
  enabled: boolean;
  /** Vital skills (flowr-guide, flowr-doctor, profile-keeper, design-workflow, design-curator) are always on and cannot be hidden or removed. */
  vital: boolean;
  /** Extra files inside the skill folder (relative to the folder; SKILL.md excluded), sorted. */
  files: string[];
}

function frontmatterLoose(raw: string): Record<string, unknown> {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw.replace(/^\uFEFF/, ''));
  if (!m) return {};
  try {
    return ((parseYaml(m[1]) ?? {}) as Record<string, unknown>) || {};
  } catch {
    return {};
  }
}

/** skills.disabled from flowr.yaml — loose sync read, never throws. */
export function readSkillsDisabled(vaultDir: string): string[] {
  try {
    const raw = fs.readFileSync(path.join(vaultDir, 'flowr.yaml'), 'utf8');
    const cfg = parseYaml(raw) as { skills?: { disabled?: unknown } } | null;
    const list = cfg && typeof cfg === 'object' ? cfg.skills?.disabled : undefined;
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string' && x.trim().length > 0) : [];
  } catch {
    return [];
  }
}

function collectFiles(dirAbs: string, relPrefix: string, out: string[]): void {
  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(dirAbs, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const rel = relPrefix ? `${relPrefix}/${e.name}` : e.name;
    if (e.isDirectory()) collectFiles(path.join(dirAbs, e.name), rel, out);
    else if (e.isFile()) out.push(rel);
  }
}

/** All skills in skills/<name>/SKILL.md with their metadata (enabled flag included). */
export function listSkills(vaultDir: string): SkillInfo[] {
  const out: SkillInfo[] = [];
  const root = path.join(vaultDir, 'skills');
  let dirs: fs.Dirent[] = [];
  try {
    dirs = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return out;
  }
  const disabled = new Set(readSkillsDisabled(vaultDir).map((s) => s.trim().toLowerCase()));
  for (const d of dirs) {
    if (!d.isDirectory() || d.name.startsWith('.')) continue;
    const dirAbs = path.join(root, d.name);
    let raw: string;
    try {
      raw = fs.readFileSync(path.join(dirAbs, 'SKILL.md'), 'utf8');
    } catch {
      continue;
    }
    const fm = frontmatterLoose(raw);
    const name = typeof fm.name === 'string' && fm.name.trim() ? fm.name.trim() : d.name;
    const description = typeof fm.description === 'string' ? fm.description : '';
    const sourceRaw = typeof fm.source === 'string' ? fm.source.trim().toLowerCase() : '';
    const source: SkillInfo['source'] = sourceRaw === 'bundled' || sourceRaw === 'agent' ? sourceRaw : 'user';
    const bundleRaw = typeof fm.bundle === 'string' ? fm.bundle.trim() : '';
    const vital = fm.vital === true;
    const files: string[] = [];
    collectFiles(dirAbs, '', files);
    out.push({
      name,
      description,
      dir: d.name,
      path: `skills/${d.name}/SKILL.md`,
      source,
      bundle: bundleRaw || null,
      enabled: vital || (!disabled.has(name.toLowerCase()) && !disabled.has(d.name.toLowerCase())),
      vital,
      files: files.filter((f) => f !== 'SKILL.md').sort(),
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Enabled skills only — what the model's Skills index gets. */
export function listEnabledSkills(vaultDir: string): SkillInfo[] {
  return listSkills(vaultDir).filter((s) => s.enabled);
}
