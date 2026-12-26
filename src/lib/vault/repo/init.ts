import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { stringify as stringifyYaml } from 'yaml';
import { FlowrConfig } from '../schemas';
import { seedBundledSkills } from '@/lib/skills/install';
import { seedBundledDesignSystems } from '@/lib/design/library';

export const AGENTS_MD = `# Flowr vault

This folder is a Flowr workspace. Everything is plain files. Flowr (the app) is a viewer/editor
over this folder — you do not need it to read or write anything here.

## Layout
- notes/**.md            Notes. Markdown body with YAML frontmatter (id, title, tags, created, updated).
- notes/**/*.flowr.json  Canvas documents (JSON blocks, shapes, arrows). Do not hand-edit unless asked.
- tasks/*.md             One task per file. Frontmatter: id, title, status (todo|in-progress|done),
                         priority (low|medium|high), due (YYYY-MM-DD), workspace, tags[].
                         Today / Overdue are computed from \`due\` — never write them as status.
- chats/*.md             Saved conversations. Append new turns as \`## User\` / \`## Flowr\` sections.
- memories/*.md          Long-term memories about the user (frontmatter: id, title, group, tags,
                         priority low|normal|high|core, pinned, scope, status, source, created, updated;
                         body = the memory text). Use the memory tools (search_memories, create_memory,
                         update_memory, delete_memory) when they are available; never edit memory files
                         with run_command.
- brain/<brain>/*.md     Brain canvas graph nodes (type memory|entity|folder|section), frontmatter
                         label, priority, pinned, position {x,y}, links[{to,label}]. Drawn on the Brain
                         canvas — NOT auto-loaded as agent memory.
- skills/<name>/SKILL.md Agent Skills (name + description frontmatter) — playbooks loaded on demand.
- plugins/<name>/        Flowr plugins (plugin.yaml + plugin.mjs).
- assets/                Images / video / attachments referenced from notes and canvases.
- flowr.yaml             Settings: model, mcp servers, sync.  NEVER put secrets here.
- .flowr/                App internals (index, keys, logs). Never read/write .flowr/.env.

## Rules
- Creating a task → add a new tasks/<slug>.md (see frontmatter above). Don't reorder or rewrite others.
- Updating a task → edit its frontmatter in place. Never rename a file to change status.
- Memories live in memories/<slug>.md; brain canvas nodes live in brain/<brain>/<slug>.md with links.
- New ids: \`<prefix>_<8 hex>\` (n_ note, t_ task, m_ memory, b_ brain node, c_ chat).
- Keep frontmatter valid YAML. Keep unknown frontmatter fields you find.
`;

/** The guide Flowr seeded before memories/ existed (kept only so old vaults can be migrated). */
export const LEGACY_AGENTS_MD_V1 = `# Flowr vault

This folder is a Flowr workspace. Everything is plain files. Flowr (the app) is a viewer/editor
over this folder — you do not need it to read or write anything here.

## Layout
- notes/**.md            Notes. Markdown body with YAML frontmatter (id, title, tags, created, updated).
- notes/**/*.flowr.json  Canvas documents (JSON blocks, shapes, arrows). Do not hand-edit unless asked.
- tasks/*.md             One task per file. Frontmatter: id, title, status (todo|in-progress|done),
                         priority (low|medium|high), due (YYYY-MM-DD), workspace, tags[].
                         Today / Overdue are computed from \`due\` — never write them as status.
- chats/*.md             Saved conversations. Append new turns as \`## User\` / \`## Flowr\` sections.
- brain/<brain>/*.md     Memory nodes. Frontmatter: id, type (memory|entity|folder|section), label,
                         priority, pinned, position {x,y}, links[{to,label}], ref. Body = the memory text.
- skills/<name>/SKILL.md Skills and slash commands (Agent Skills format: name + description frontmatter).
- plugins/<name>/        Flowr plugins (plugin.yaml + plugin.mjs).
- assets/                Images / video / attachments referenced from notes and canvases.
- flowr.yaml             Settings: model, mcp servers, sync.  NEVER put secrets here.
- .flowr/                App internals (index, keys, logs). Never read/write .flowr/.env.

## Rules
- Creating a task → add a new tasks/<slug>.md (see frontmatter above). Don't reorder or rewrite others.
- Updating a task → edit its frontmatter in place. Never rename a file to change status.
- Adding a memory → brain/<brain>/<slug>.md and link it from related nodes via \`links:\`.
- New ids: \`<prefix>_<8 hex>\` (n_ note, t_ task, b_ brain node, c_ chat).
- Keep frontmatter valid YAML. Keep unknown frontmatter fields you find.
`;

/** Every guide text an earlier Flowr version seeded verbatim (safe to replace). */
export const LEGACY_AGENTS_MD: string[] = [LEGACY_AGENTS_MD_V1];

const normalizeGuide = (text: string): string => text.replace(/\r\n/g, '\n').trim();

/**
 * Upgrade a vault's AGENTS.md only when it is still the exact guide Flowr seeded
 * earlier (old seed hash-equivalent after newline/whitespace normalisation).
 * Any edit the user made — even one character — leaves the file untouched.
 */
export async function migrateAgentsGuide(dir: string): Promise<boolean> {
  const abs = path.join(dir, 'AGENTS.md');
  let current: string;
  try {
    current = await fs.readFile(abs, 'utf8');
  } catch {
    return false;
  }
  const normalized = normalizeGuide(current);
  if (!LEGACY_AGENTS_MD.some((legacy) => normalizeGuide(legacy) === normalized)) return false;
  await fs.writeFile(abs, AGENTS_MD, 'utf8');
  return true;
}

export const DEFAULT_GITIGNORE = '.flowr/\n.DS_Store\nThumbs.db\n';

export const VAULT_DIRS = [
  'notes',
  'tasks',
  'chats',
  'brain/main',
  'skills',
  'design',
  'profiles',
  'plugins',
  'assets',
  '.flowr/cache/web',
  '.flowr/logs',
  '.flowr/backups',
];

/**
 * Create the vault skeleton. Idempotent: never overwrites an existing file
 * (AGENTS.md, flowr.yaml and .gitignore are user-editable).
 */
/** Create any missing skeleton folders (used by initVault and flowr_repair reseed_missing_dirs). */
export async function ensureVaultDirs(dir: string): Promise<string[]> {
  const root = path.resolve(dir);
  const missing: string[] = [];
  for (const d of VAULT_DIRS) {
    const abs = path.join(root, d);
    const exists = await fs.stat(abs).then((st) => st.isDirectory(), () => false);
    if (!exists) missing.push(d);
    await fs.mkdir(abs, { recursive: true });
  }
  return missing;
}

export async function initVault(dir: string): Promise<void> {
  const root = path.resolve(dir);
  await ensureVaultDirs(dir);

  const writeIfMissing = async (rel: string, content: string) => {
    const abs = path.join(root, rel);
    try {
      await fs.writeFile(abs, content, { encoding: 'utf8', flag: 'wx' });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    }
  };

  await writeIfMissing('AGENTS.md', AGENTS_MD);
  await writeIfMissing('flowr.yaml', stringifyYaml(FlowrConfig.parse({ version: 1 }), { lineWidth: 0 }));
  await writeIfMissing('.gitignore', DEFAULT_GITIGNORE);

  // Bundled skills: copy the library's default bundles (core + coding) into skills/ as plain files.
  try {
    seedBundledSkills(root);
    seedBundledDesignSystems(root);
  } catch {
    // seeding is best-effort — initVault never fails because of the skills library
  }
}
