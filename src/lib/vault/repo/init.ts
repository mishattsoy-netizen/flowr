import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { stringify as stringifyYaml } from 'yaml';
import { FlowrConfig } from '../schemas';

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
- brain/<brain>/*.md     Memory nodes. Frontmatter: id, type (memory|entity|workspace|section), label,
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

export const DEFAULT_GITIGNORE = '.flowr/\n.DS_Store\nThumbs.db\n';

const BUNDLED_SKILLS = ['skills/deep-research/SKILL.md'];

const DIRS = [
  'notes',
  'tasks',
  'chats',
  'brain/main',
  'skills',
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
export async function initVault(dir: string): Promise<void> {
  const root = path.resolve(dir);
  for (const d of DIRS) await fs.mkdir(path.join(root, d), { recursive: true });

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

  // Bundled skills (Agent Skills format). Missing seed files are skipped so initVault never fails.
  for (const rel of BUNDLED_SKILLS) {
    try {
      const content = await fs.readFile(path.join(process.cwd(), 'src/lib/vault/seed', rel), 'utf8');
      await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
      await writeIfMissing(rel, content);
    } catch {
      // seed not present in this runtime — skip
    }
  }
}
