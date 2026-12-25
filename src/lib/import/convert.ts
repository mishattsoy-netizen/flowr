import { parse as parseYaml } from 'yaml';
import TurndownService from 'turndown';

/**
 * Deterministic Markdown conversion for import-to-note (5m.9a).
 *
 * Turns pasted Obsidian / HTML / plain text into the Markdown dialect Flowr notes support:
 *  - YAML frontmatter → { title, tags } (never kept in the body)
 *  - `[[Target|alias]]` → `[alias](flowr:note/<path>)` when the note exists, plain text otherwise
 *  - `![[img.png]]` → `![img.png](assets/…)` when the asset exists; `![[Note]]` → a note link
 *  - `> [!type] Title` callouts → blockquotes with a bold lead
 *  - `==highlight==` → **bold**
 *  - dataview / dataviewjs fenced blocks → removed
 *  - H4–H6 → H3
 *  - `~sub~` / `^sup^` → plain text
 *  - `[^1]` footnotes → numbered list at the end
 *  - inline `#tags` → collected into tags and removed from the body
 * Everything inside fenced code blocks and inline code is left untouched.
 */

export type ConvertFrom = 'obsidian' | 'html' | 'plain';

export interface ConvertResult {
  markdown: string;
  title?: string;
  tags: string[];
  changes: string[];
}

export interface ConvertOptions {
  from?: ConvertFrom;
  /** Resolve a wikilink target (note title, file name or path) → vault path like `notes/Foo.md`. */
  resolveNote?: (target: string) => string | null;
  /** Resolve an embedded file name → vault-relative path like `assets/img/pic.png`. */
  resolveAsset?: (name: string) => string | null;
}

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i;

function capitalize(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function htmlToText(html: string): string {
  const td = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', codeBlockStyle: 'fenced' });
  td.remove(['script', 'style', 'noscript']);
  return td.turndown(html);
}

/** Mask fenced code blocks (and drop dataview blocks) so later passes never touch code. */
function maskBlocks(lines: string[], tokens: string[], changes: string[]): { text: string; dataview: number } {
  const out: string[] = [];
  let dataview = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const open = /^\s*(`{3,}|~{3,})\s*(\S*)/.exec(line);
    if (!open) {
      out.push(line);
      continue;
    }
    const fence = open[1][0];
    const info = open[2] || '';
    const block: string[] = [line];
    let j = i + 1;
    const closeRe = new RegExp(`^\\s*${escapeRegExp(fence)}{${open[1].length},}\\s*$`);
    for (; j < lines.length; j += 1) {
      block.push(lines[j]);
      if (closeRe.test(lines[j])) break;
    }
    i = j;
    if (/^dataview(js)?$/i.test(info.trim())) {
      dataview += 1;
      continue;
    }
    const token = `\u0000B${tokens.length}\u0000`;
    tokens.push(block.join('\n'));
    out.push(token);
  }
  if (dataview > 0) changes.push(`Removed ${dataview} dataview block${dataview === 1 ? '' : 's'}.`);
  return { text: out.join('\n'), dataview };
}

function maskInlineCode(text: string, tokens: string[]): string {
  return text.replace(/`[^`\n]+`/g, (m) => {
    const token = `\u0000B${tokens.length}\u0000`;
    tokens.push(m);
    return token;
  });
}

function restoreTokens(text: string, tokens: string[]): string {
  return text.replace(/\u0000B(\d+)\u0000/g, (_m, n: string) => tokens[Number(n)] ?? '');
}

function collectTags(raw: unknown): string[] {
  const list: string[] = [];
  const push = (v: string) => {
    const t = v.replace(/^#/, '').trim();
    if (t && !list.some((x) => x.toLowerCase() === t.toLowerCase())) list.push(t);
  };
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string' || typeof item === 'number') push(String(item));
    }
  } else if (typeof raw === 'string') {
    for (const part of raw.split(/[,\s]+/)) push(part);
  }
  return list;
}

export function convertMarkdown(input: string, opts: ConvertOptions = {}): ConvertResult {
  const from: ConvertFrom = opts.from ?? 'obsidian';
  const changes: string[] = [];
  const tags: string[] = [];
  let title: string | undefined;

  let text = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (/[\r]/.test(input)) changes.push('Normalised line endings.');

  if (from === 'html') {
    text = htmlToText(text);
    changes.push('Converted HTML to Markdown.');
  }

  // --- Obsidian pass -------------------------------------------------------
  if (from === 'obsidian') {
    // 1. Frontmatter → title/tags
    const fm = /^---\n([\s\S]*?)\n---\n?/.exec(text);
    if (fm) {
      let data: Record<string, unknown> = {};
      try {
        data = (parseYaml(fm[1]) ?? {}) as Record<string, unknown>;
      } catch {
        data = {};
      }
      text = text.slice(fm[0].length);
      if (typeof data.title === 'string' && data.title.trim()) {
        title = data.title.trim();
        changes.push(`Took title from frontmatter: ${title}.`);
      }
      const fmTags = collectTags(data.tags);
      if (fmTags.length) {
        for (const t of fmTags) tags.push(t);
        changes.push(`Took tags from frontmatter: ${fmTags.join(', ')}.`);
      }
      changes.push('Removed YAML frontmatter from the body.');
    }

    // 2. Mask code blocks / drop dataview
    const tokens: string[] = [];
    const lines = text.split('\n');
    const masked = maskBlocks(lines, tokens, changes);
    text = maskInlineCode(masked.text, tokens);

    // 3. Callouts → blockquote with bold lead
    let callouts = 0;
    text = text
      .split('\n')
      .map((line) => {
        const m = /^>\s*\[!([A-Za-z][\w-]*)\][+-]?\s*(.*)$/.exec(line);
        if (!m) return line;
        callouts += 1;
        const lead = m[2].trim() || capitalize(m[1]);
        return `> **${lead}**`;
      })
      .join('\n');
    if (callouts) changes.push(`Converted ${callouts} callout${callouts === 1 ? '' : 's'} to blockquotes.`);

    // 4. Embeds: ![[file.png]] and ![[Note]]
    const missingEmbeds: string[] = [];
    text = text.replace(/!\[\[([^\]]+)\]\]/g, (_m, inner: string) => {
      const [targetWithHeading, rawAlias] = inner.split('|');
      const [rawTarget] = targetWithHeading.split('#');
      const target = rawTarget.trim();
      const alias = (rawAlias ?? '').trim();
      if (!target) return alias;
      const hasExt = /\.[A-Za-z0-9]+$/.test(target);
      if (hasExt && IMAGE_EXT.test(target)) {
        const asset = opts.resolveAsset?.(target);
        if (asset) return `![${alias || target}](${asset})`;
        missingEmbeds.push(target);
        return alias || target;
      }
      if (hasExt) {
        const asset = opts.resolveAsset?.(target);
        if (asset) return `[${alias || target}](flowr:file/${asset})`;
        missingEmbeds.push(target);
        return alias || target;
      }
      const note = opts.resolveNote?.(target);
      if (note) return `[${alias || target}](flowr:note/${note})`;
      missingEmbeds.push(target);
      return alias || target;
    });
    if (missingEmbeds.length) {
      changes.push(`Embeds not found in the vault (kept as plain text): ${missingEmbeds.join(', ')}.`);
    }

    // 5. Wikilinks
    let linked = 0;
    const unresolved: string[] = [];
    text = text.replace(/\[\[([^\]]+)\]\]/g, (_m, inner: string) => {
      const [targetWithHeading, rawAlias] = inner.split('|');
      const [rawTarget, heading] = targetWithHeading.split('#');
      const target = rawTarget.trim();
      const alias = (rawAlias ?? '').trim();
      const display = alias || (heading && heading.trim() ? `${target} › ${heading.trim()}` : target);
      if (!target) return display;
      const note = opts.resolveNote?.(target);
      if (note) {
        linked += 1;
        return `[${display}](flowr:note/${note})`;
      }
      unresolved.push(target);
      return display;
    });
    if (linked) changes.push(`Converted ${linked} wiki link${linked === 1 ? '' : 's'} to Flowr note links.`);
    if (unresolved.length) {
      changes.push(`Wiki links not found in the vault (kept as plain text): ${[...new Set(unresolved)].join(', ')}.`);
    }

    // 6. Highlights ==x== → bold
    let highlights = 0;
    text = text.replace(/==([^=\n]+?)==/g, (_m, inner: string) => {
      highlights += 1;
      return `**${inner}**`;
    });
    if (highlights) changes.push(`Converted ${highlights} highlight${highlights === 1 ? '' : 's'} to bold.`);

    // 7. H4–H6 → H3
    let deepHeadings = 0;
    text = text
      .split('\n')
      .map((line) => {
        const m = /^#{4,6}\s+(.*)$/.exec(line);
        if (!m) return line;
        deepHeadings += 1;
        return `### ${m[1]}`;
      })
      .join('\n');
    if (deepHeadings) changes.push(`Flattened ${deepHeadings} H4–H6 heading${deepHeadings === 1 ? '' : 's'} to H3.`);

    // 8. Footnotes → numbered list at the end (before sub/sup so [^id] refs are not mistaken for ^sup^)
    const defs = new Map<string, string>();
    const defOrder: string[] = [];
    text = text
      .split('\n')
      .filter((line) => {
        const m = /^\[\^([^\]]+)\]:\s*(.*)$/.exec(line);
        if (!m) return true;
        if (!defs.has(m[1])) defOrder.push(m[1]);
        const prev = defs.get(m[1]);
        defs.set(m[1], prev ? `${prev} ${m[2].trim()}` : m[2].trim());
        return false;
      })
      .join('\n')
      .replace(/\n{3,}/g, '\n\n');
    if (defs.size) {
      const numbers = new Map<string, number>();
      let next = 1;
      text = text.replace(/\[\^([^\]]+)\]/g, (_m, id: string) => {
        if (!numbers.has(id)) numbers.set(id, next++);
        return `[${numbers.get(id)}]`;
      });
      for (const id of defOrder) if (!numbers.has(id)) numbers.set(id, next++);
      const list = defOrder
        .sort((a, b) => (numbers.get(a) ?? 0) - (numbers.get(b) ?? 0))
        .map((id) => `${numbers.get(id)}. ${defs.get(id)}`)
        .join('\n');
      text = `${text.trimEnd()}\n\n${list}`;
      changes.push(`Converted ${defs.size} footnote${defs.size === 1 ? '' : 's'} to a numbered list.`);
    }

    // 9. Sub/superscript → plain text
    let scripts = 0;
    text = text.replace(/~([^~\s[\]|][^~\n]*?)~/g, (_m, inner: string) => {
      scripts += 1;
      return inner;
    });
    text = text.replace(/\^([^\^\s[\]|][^\^\n]*?)\^/g, (_m, inner: string) => {
      scripts += 1;
      return inner;
    });
    if (scripts) changes.push(`Removed sub/superscript markup (${scripts} span${scripts === 1 ? '' : 's'}).`);

    // 10. Inline #tags → tags (skip heading lines)
    const foundTags: string[] = [];
    text = text
      .split('\n')
      .map((line) => {
        if (/^#{1,6}\s/.test(line)) return line;
        return line
          .replace(/(^|\s)#([A-Za-z][\w/-]*)/g, (_m, pre: string, tag: string) => {
            if (!foundTags.some((t) => t.toLowerCase() === tag.toLowerCase())) foundTags.push(tag);
            return pre;
          })
          .replace(/[ \t]{2,}/g, ' ')
          .replace(/\s+$/, '');
      })
      .join('\n');
    if (foundTags.length) {
      for (const t of foundTags) if (!tags.some((x) => x.toLowerCase() === t.toLowerCase())) tags.push(t);
      changes.push(`Collected inline tags: ${foundTags.join(', ')}.`);
    }

    // 11. Restore code
    text = restoreTokens(text, tokens);
  }

  // --- Common cleanup ------------------------------------------------------
  text = text
    .split('\n')
    .map((l) => l.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (from === 'plain' && text) {
    changes.push('Normalised whitespace and blank lines.');
  }

  const out: ConvertResult = { markdown: text ? `${text}\n` : '', tags, changes };
  if (title) out.title = title;
  return out;
}
