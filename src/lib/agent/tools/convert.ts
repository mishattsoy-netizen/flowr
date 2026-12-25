import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ToolDef } from '../engine';
import type { VaultRepo } from '@/lib/vault/repo';
import { convertMarkdown, type ConvertFrom } from '@/lib/import/convert';

/**
 * `convert_markdown` (5m.9a) — deterministic import conversion for the `import-to-note` skill:
 * Obsidian / HTML / plain text → clean Flowr note Markdown, resolving wiki links against the
 * vault (notes) and embeds against `assets/`. Never writes anything; the model creates the
 * note afterwards with `create_content`.
 */

const MAX_CHARS = 200_000;
const FORMATS: ConvertFrom[] = ['obsidian', 'html', 'plain'];
const MAX_ASSET_SCAN = 4000;

function errorResult(error: string): string {
  return JSON.stringify({ error });
}

function forwardSlashes(p: string): string {
  return p.split(path.sep).join('/').replace(/\\/g, '/');
}

/** Walk `assets/` (bounded) and map lower-cased basenames → vault-relative path. */
function scanAssets(vaultDir: string): Map<string, string> {
  const map = new Map<string, string>();
  const root = path.join(vaultDir, 'assets');
  let seen = 0;
  const walk = (dir: string, depth: number) => {
    if (seen >= MAX_ASSET_SCAN || depth > 6) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (seen >= MAX_ASSET_SCAN) return;
      if (e.name.startsWith('.')) continue;
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) {
        walk(abs, depth + 1);
      } else if (e.isFile()) {
        seen += 1;
        const key = e.name.toLowerCase();
        if (!map.has(key)) map.set(key, forwardSlashes(path.relative(vaultDir, abs)));
      }
    }
  };
  walk(root, 0);
  return map;
}

export function createConvertTools(deps: { repo: Pick<VaultRepo, 'listTree'>; vaultDir?: string }): ToolDef[] {
  return [
    {
      name: 'convert_markdown',
      description:
        'Deterministic converter for imported content (Obsidian notes, HTML pages, plain text) into clean Flowr note Markdown. Returns JSON `{ markdown, title?, tags, changes }`. It converts: [[Note|alias]] wiki links → Flowr note links when that note exists in the vault (plain text otherwise); ![[image.png]] embeds → image/asset links when the file exists in assets/; > [!note] callouts → blockquotes with a bold lead; ==highlight== → bold; YAML frontmatter → title/tags (never in the body); inline #tags → tags; dataview code blocks removed; H4–H6 flattened to H3; ~sub~/^sup~ → plain text; [^1] footnotes → a numbered list; HTML → Markdown. Code blocks are left untouched. It writes NOTHING: after converting, create the note with create_content(title from the result or the source, tags from the result, content = markdown).',
      parameters: {
        type: 'object',
        required: ['content'],
        properties: {
          content: {
            type: 'string',
            description: 'The raw source text/markdown/HTML to convert (paste the full file or article text).',
          },
          from: {
            type: 'string',
            enum: ['obsidian', 'html', 'plain'],
            description: 'Source dialect: "obsidian" (default — any Obsidian/markdown note), "html" (HTML page/markup), "plain" (.txt).',
          },
        },
      },
      capability: 'app',
      parallelSafe: true,
      timeoutMs: 20_000,
      async execute(args, ctx) {
        const content = typeof args.content === 'string' ? args.content : '';
        if (!content.trim()) return errorResult('content is required (the source text to convert).');
        if (content.length > MAX_CHARS) {
          return errorResult(`content is ${content.length} chars — the converter accepts at most ${MAX_CHARS}. Split the import or shorten it first.`);
        }
        const rawFrom = typeof args.from === 'string' ? args.from.trim().toLowerCase() : 'obsidian';
        const from = (rawFrom || 'obsidian') as ConvertFrom;
        if (!FORMATS.includes(from)) return errorResult('from must be "obsidian", "html" or "plain".');

        // Note lookup: by path, path without notes/ prefix or .md, basename, or title.
        let noteMap: Map<string, string> | null = null;
        const ensureNotes = async () => {
          if (noteMap) return noteMap;
          noteMap = new Map();
          try {
            const tree = await deps.repo.listTree();
            for (const e of tree) {
              if (e.kind !== 'note' || !e.path) continue;
              const keys = [e.path, e.path.replace(/\.md$/i, ''), e.path.replace(/^notes\//i, '').replace(/\.md$/i, ''), path.basename(e.path).replace(/\.md$/i, ''), e.title || ''];
              for (const k of keys) {
                const key = k.trim().toLowerCase();
                if (key && !noteMap.has(key)) noteMap.set(key, e.path);
              }
            }
          } catch {
            // unresolved links simply stay plain text
          }
          return noteMap;
        };

        let assetMap: Map<string, string> | null = null;
        const vaultDir = ctx.vaultDir || deps.vaultDir || '';
        const ensureAssets = () => {
          if (assetMap) return assetMap;
          assetMap = vaultDir ? scanAssets(vaultDir) : new Map();
          return assetMap;
        };

        // convertMarkdown is synchronous — prefetch the note index + asset scan first.
        if (from === 'obsidian') {
          await ensureNotes();
          ensureAssets();
        }
        const result = convertMarkdown(content, {
          from,
          resolveNote: from === 'obsidian'
            ? (target) => noteMap?.get(target.trim().toLowerCase()) ?? null
            : undefined,
          resolveAsset: from === 'obsidian'
            ? (name) => assetMap?.get(path.basename(name).toLowerCase()) ?? null
            : undefined,
        });
        return JSON.stringify(result);
      },
    },
  ];
}
