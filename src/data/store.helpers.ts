import type { Entity, EditorBlock, FlowIntentCategory, AppTask, AIAttachment } from './store.types';

/**
 * Vision needs raw image bytes, but attachments carry a Supabase Storage public
 * URL once uploaded (spec §5b) — an absolute https:// link, not a data: URI.
 * Anything left as a URL is dropped from the vision payload downstream, so the
 * model silently receives no image at all. Fetch every non-data: image/PDF back
 * into a data: URI here.
 */
export async function resolveAttachmentsForVision(attachments: AIAttachment[]): Promise<AIAttachment[]> {
  return Promise.all(
    attachments.map(async (att) => {
      const needsBytes = att.type === 'image' || att.type === 'pdf';
      if (!needsBytes || !att.url || att.url.startsWith('data:')) return att;
      try {
        const absoluteUrl = att.url.startsWith('/') ? `${window.location.origin}${att.url}` : att.url;
        const res = await fetch(absoluteUrl);
        if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
        const blob = await res.blob();
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(reader.result as string);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
        return { ...att, url: base64 };
      } catch (e) {
        console.error('Failed to resolve attachment to base64:', att.url, e);
        return att;
      }
    })
  );
}

let _idCounter = 100;
export function generateId(): string {
  return `e${Date.now()}_${_idCounter++}`;
}

let _taskIdCounter = 0;
/**
 * Vault-native task id (t_ + 8 hex) — avoids the legacy e… → t_… remap right after create.
 * Full 32 bits of entropy: Web Crypto when available (browser + Node 19+), else time, counter and
 * Math.random mixed. The old hi/lo split (Date.now() & 0xffff0000 is constant for ~65s + a 16-bit
 * counter/random low half) collided ~2% of the time for 50 ids in one loop (flaky taskId test).
 */
export function generateTaskId(): string {
  _taskIdCounter += 1;
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint32Array) => Uint32Array } }).crypto;
  const n = c?.getRandomValues
    ? c.getRandomValues(new Uint32Array(1))[0] >>> 0
    : ((((Date.now() & 0xffff0000) >>> 0) ^ ((_taskIdCounter * 2654435761) >>> 0) ^ Math.floor(Math.random() * 0x100000000)) >>> 0);
  return `t_${n.toString(16).padStart(8, '0')}`;
}

export function getClientTime(manualTimezone: string | null): string {
  if (manualTimezone) {
    try {
      return new Intl.DateTimeFormat('en-US', {
        timeZone: manualTimezone,
        timeZoneName: 'shortOffset',
        weekday: 'short', year: 'numeric', month: 'short', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
      }).format(new Date());
    } catch (e) {
      // Fallback if invalid timezone
    }
  }
  return new Date().toString();
}

export function getDescendantIds(entities: Entity[], parentId: string): string[] {
  const children = entities.filter(e => e.parentId === parentId);
  let ids: string[] = [];
  for (const c of children) {
    ids.push(c.id);
    ids = ids.concat(getDescendantIds(entities, c.id));
  }
  return ids;
}

/**
 * Full cascade set for a folder-level sync-mode switch: the folder entity,
 * every descendant entity, and every task tied to any of them via entityId.
 * Unassigned tasks (no entityId) are NOT included.
 */
export function getSyncModeCascade(
  entities: Entity[],
  tasks: AppTask[],
  folderId: string
): { entityIds: string[]; taskIds: string[] } {
  const entityIds = [folderId, ...getDescendantIds(entities, folderId)];
  const entitySet = new Set(entityIds);
  const taskIds = tasks
    .filter(t => t.entityId && entitySet.has(t.entityId))
    .map(t => t.id);
  return { entityIds, taskIds };
}

/**
 * Walks parentId upward from an entity to find its top-level folder root —
 * the sidebar root that entity lives under. Roots are folders with
 * parentId: null, so the walk terminates there. Returns null if no such
 * ancestor exists (e.g. the entity itself is a root, or is orphaned).
 * (`collection` is a retired legacy type kept for old stored data.)
 */
export function findTopFolderRoot(entities: Entity[], startParentId: string | null): Entity | null {
  let current: Entity | null = startParentId ? (entities.find(e => e.id === startParentId) ?? null) : null;
  while (current) {
    if ((current.type === 'folder' && !current.parentId) || (current.type as string) === 'collection') {
      return current;
    }
    const pid = current.parentId;
    current = pid ? (entities.find(e => e.id === pid) ?? null) : null;
  }
  return null;
}

export function getAllDescendants(entities: Entity[], parentId: string): Entity[] {
  const children = entities.filter(e => e.parentId === parentId);
  return children.reduce((acc, child) => {
    return [...acc, child, ...getAllDescendants(entities, child.id)];
  }, [] as Entity[]);
}

// Inline markdown → HTML for the interim block parser (moved here from the
// deleted lib/utils/markdownToBlocks.ts; replaced by lib/vault/noteFormat.ts in Slice 1).
export function inlineMarkdownToHtml(text: string): string {
  if (!text) return '';
  const escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  let s = escaped
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/__(.*?)__/g, '<strong>$1</strong>')
    .replace(/\*(.*?)\*/g, '<em>$1</em>')
    .replace(/_(.*?)_/g, '<em>$1</em>')
    .replace(/~~(.*?)~~/g, '<s>$1</s>')
    .replace(/`(.*?)`/g, '<code class="font-mono bg-white/10 px-1 rounded text-[0.9em]">$1</code>')
    .replace(/\[(.*?)\]\((.*?)\)/g, (_match, label, url) => {
      const ensureAbsoluteUrl = (urlStr: string): string => {
        if (!urlStr) return '';
        if (
          urlStr.startsWith('http://') ||
          urlStr.startsWith('https://') ||
          urlStr.startsWith('mailto:') ||
          urlStr.startsWith('tel:') ||
          urlStr.startsWith('/') ||
          urlStr.startsWith('#')
        ) {
          return urlStr;
        }
        return `https://${urlStr}`;
      };
      const absoluteUrl = ensureAbsoluteUrl(url);
      const isPill = label.startsWith('pill:');
      const displayLabel = isPill ? label.slice(5) : label;
      if (isPill) {
        return `<a href="${absoluteUrl}" contenteditable="false" data-url="${absoluteUrl}" data-label="${displayLabel}">${displayLabel}</a>`;
      }
      return `<a href="${absoluteUrl}" class="chat-standard-link" target="_blank">${displayLabel}</a>`;
    });

  s = s.replace(/(?<!href=")(?<!")\b(https?:\/\/[^\s<>'")]+?)(?=[.,?!]?(?:\s|$))/gi, '<a href="$1" class="chat-standard-link" target="_blank">$1</a>');

  return s;
}

export function markdownToBlocks(markdown: string): EditorBlock[] {
  if (!markdown) return [{ id: generateId(), type: 'text', style: 'body', content: '', align: 'left' }];

  const lines = markdown.split(/\r?\n/);
  const blocks: EditorBlock[] = [];

  let tableRows: string[][] = [];

  const flushTable = () => {
    if (tableRows.length === 0) return;
    blocks.push({
      id: generateId(),
      type: 'table',
      content: '',
      tableData: tableRows,
      align: 'left'
    });
    tableRows = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.trim();

    if (line.startsWith('|') && line.endsWith('|')) {
      if (/^\|[\s|:-]+\|$/.test(line)) continue;
      const cells = line.slice(1, -1).split('|').map(c => inlineMarkdownToHtml(c.trim()));
      tableRows.push(cells);
      continue;
    } else {
      flushTable();
    }

    if (line === '') continue;

    if (/^#{1}\s*/.test(line) && line.startsWith('# ')) {
      const text = line.slice(2).trim();
      if (!text) continue;
      blocks.push({ id: generateId(), type: 'text', style: 'title', content: inlineMarkdownToHtml(text), align: 'left' });
      continue;
    }

    if (line.startsWith('## ')) {
      const text = line.slice(3).trim();
      if (!text) continue;
      blocks.push({ id: generateId(), type: 'text', style: 'heading', content: inlineMarkdownToHtml(text), align: 'left' });
      continue;
    }

    if (line.startsWith('### ')) {
      const text = line.slice(4).trim();
      if (!text) continue;
      blocks.push({ id: generateId(), type: 'text', style: 'subheading', content: inlineMarkdownToHtml(text), align: 'left' });
      continue;
    }

    if (/^[-*_]{3,}$/.test(line)) {
      blocks.push({ id: generateId(), type: 'divider', content: '', align: 'left' });
      continue;
    }

    if (/^> /.test(line)) {
      const text = line.slice(2).trim();
      if (!text) continue;
      blocks.push({ id: generateId(), type: 'quote', content: inlineMarkdownToHtml(text), align: 'left' });
      continue;
    }

    const checklistMatch = line.match(/^[-*+]?\s*\[([ xX])\]\s+(.*)/);
    if (checklistMatch) {
      const checked = checklistMatch[1].toLowerCase() === 'x';
      const text = checklistMatch[2].trim();
      if (!text) continue;
      blocks.push({ id: generateId(), type: 'checklist', content: inlineMarkdownToHtml(text), checked, align: 'left' });
      continue;
    }

    if (/^[-*+] /.test(line)) {
      const text = line.slice(2).trim();
      if (!text) continue;
      blocks.push({ id: generateId(), type: 'bulletList', content: inlineMarkdownToHtml(text), align: 'left' });
      continue;
    }

    if (/^- /.test(line)) {
      const text = line.slice(2).trim();
      if (!text) continue;
      blocks.push({ id: generateId(), type: 'dashedList', content: inlineMarkdownToHtml(text), align: 'left' });
      continue;
    }

    if (/^\d+\. /.test(line)) {
      const text = line.replace(/^\d+\.\s*/, '').trim();
      if (!text) continue;
      blocks.push({ id: generateId(), type: 'numberedList', content: inlineMarkdownToHtml(text), align: 'left' });
      continue;
    }

    blocks.push({ id: generateId(), type: 'text', style: 'body', content: inlineMarkdownToHtml(line), align: 'left' });
  }

  flushTable();

  return blocks.length > 0
    ? blocks
    : [{ id: generateId(), type: 'text', style: 'body', content: '', align: 'left' }];
}


export function validateNoteContent(content: string): { valid: boolean; reason?: string } {
  if (!content || !content.trim()) {
    return { valid: false, reason: 'Content is empty' };
  }

  const parsedBlocks = markdownToBlocks(content);
  const nonEmptyBlocks = parsedBlocks.filter(b => (b.content || '').trim().length > 0 || b.type === 'divider' || b.type === 'table' || b.type === 'image');
  if (nonEmptyBlocks.length === 0) {
    return { valid: false, reason: 'Content parses to zero non-empty blocks — all headings/lists were empty' };
  }

  const blockPlaceholderPhrases = new Set([
    'list item', 'list item...', 'list item…',
    'heading', 'subheading', 'subtitle',
    'body text', 'paragraph text', 'paragraph',
    'your text here', 'text here', 'enter text',
    'description', 'description goes here',
    'section title', 'section', 'content here', 'content',
    'placeholder', 'body', 'text',
  ]);
  const nonTitleBlocks = nonEmptyBlocks.filter(b => b.style !== 'title');
  if (nonTitleBlocks.length >= 3) {
    const placeholderBlockCount = nonTitleBlocks.filter(b => {
      const t = (b.content || '').trim().toLowerCase().replace(/[\.\…]+$/, '');
      return blockPlaceholderPhrases.has(t);
    }).length;
    const placeholderBlockRatio = placeholderBlockCount / nonTitleBlocks.length;
    if (placeholderBlockRatio >= 0.85) {
      return { valid: false, reason: `${Math.round(placeholderBlockRatio * 100)}% of content blocks are placeholders (e.g. "List item...", "Heading") — no real content written` };
    }
  }

  const textOnly = content
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/^[-*+]\s*/gm, '')
    .replace(/^\d+\.\s*/gm, '')
    .replace(/^>\s*/gm, '')
    .replace(/^[-*_]{3,}$/gm, '')
    .replace(/\|/g, '')
    .replace(/^---+$/gm, '')
    .replace(/\*\*/g, '')
    .replace(/\*/g, '')
    .replace(/\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const words = textOnly.split(/\s+/).filter(w => w.length > 0);
  if (words.length === 0) {
    return { valid: false, reason: 'Content contains only markdown syntax with no text' };
  }

  const placeholderWords = new Set([
    'title', 'heading', 'subheading', 'subtitle',
    'list', 'item', 'item...', 'item…',
    'body', 'text', 'here', 'your', 'goes',
    'description', 'section', 'paragraph', 'content',
    'placeholder', 'example', 'sample', 'lorem', 'ipsum',
    'tbd', 'todo', 'n/a', 'na', 'none'
  ]);

  const meaningfulWords = words.filter(w => !placeholderWords.has(w.toLowerCase().replace(/[\.\…]+$/, '')));
  const placeholderRatio = meaningfulWords.length / words.length;

  if (placeholderRatio < 0.2 && meaningfulWords.length < 4) {
    return { valid: false, reason: `Content is ${Math.round((1 - placeholderRatio) * 100)}% placeholder text (found: "${textOnly.substring(0, 100)}")` };
  }

  if (textOnly.length < 30 && meaningfulWords.length < 3) {
    return { valid: false, reason: `Content too short (${textOnly.length} chars) and appears to be a template skeleton` };
  }

  return { valid: true };
}

export function extractTextualToolCalls(content: string): any[] {
  const toolCalls: any[] = [];
  const regex = /(?:!function_call:)?([a-z_]+)\s*(\{[\s\S]*?\})(?=\s*|$)/g;

  let match;
  while ((match = regex.exec(content)) !== null) {
    const name = match[1];
    const argsStr = match[2];

    const knownTools = ["add_note", "add_folder", "add_canvas", "update_note_content", "append_note_content", "generate_image", "web_search", "delete_entity", "rename_entity", "add_task", "delete_task", "complete_task", "update_task", "move_entity", "navigate_to", "read_note", "sort_entities"];

    if (knownTools.includes(name)) {
      toolCalls.push({
        id: `text-tc-${generateId()}`,
        type: 'function',
        function: {
          name: name,
          arguments: argsStr
        }
      });
    }
  }
  return toolCalls;
}

export async function classifyIntent(message: string): Promise<FlowIntentCategory> {
  const lower = message.toLowerCase();

  const toolSignals = /\b(write|create|add|make|new|update|edit|delete|remove|rename|move|save|insert|append|generate image|draw)\b.{0,60}\b(note|page|folder|canvas|task|heading|block|content|entry)\b|\b(note|folder|canvas|task)\b.{0,40}\b(called|named|titled|about)\b/i;
  if (toolSignals.test(message)) return 'tool_call';

  if (/\b(generate|create|make|draw|show me|paint)\b.{0,40}\b(image|picture|photo|art|graphic|illustration|sketch|portrait|landscape)\b/i.test(lower)) return 'image_generation';

  if (/\b(transcribe|listen|audio|voice|sound|speech|speak|talk|whisper|tts|text to speech|recording)\b/i.test(lower)) return 'audio_voice';

  const searchSignals = /\b(search|look up|find out|what is .{0,30}today|latest|current|news|recent|who is|where is|when (did|is|was)|price of|weather)\b/i;
  if (searchSignals.test(message)) return 'web_search';

  const complexSignals = /\b(analyze|analyse|explain in depth|essay|research|compare|evaluate|pros and cons|strategy|plan|argue|thesis|critique|philosophy|how does.{0,40}work|why does|implications|impact of)\b/i;
  if (complexSignals.test(message) || message.length > 400) return 'complex';

  if (message.length < 60 && !/\b(explain|describe|summarize|write|create|list all|give me|tell me about)\b/i.test(lower)) return 'fast';

  return 'medium';
}

export function robustParseJSON(jsonStr: string): any {
  if (!jsonStr) return {};

  try {
    return JSON.parse(jsonStr);
  } catch (e) {
    let sanitized = jsonStr.trim();

    try {
      sanitized = sanitized.replace(/"([^"\\]*(?:\\.[^"\\]*)*)"/g, (match, p1) => {
        return '"' + p1.replace(/\n/g, '\\n').replace(/\r/g, '\\r') + '"';
      });
      return JSON.parse(sanitized);
    } catch (e2) {
      try {
        sanitized = sanitized.replace(/,(\s*[\]}])/g, '$1');

        let temp = sanitized;

        const doubleQuotes = (temp.match(/"/g) || []).length;
        if (doubleQuotes % 2 !== 0) temp += '"';

        const openBraces = (temp.match(/\{/g) || []).length;
        const closeBraces = (temp.match(/\}/g) || []).length;
        for (let i = 0; i < openBraces - closeBraces; i++) temp += '}';

        const openBrackets = (temp.match(/\[/g) || []).length;
        const closeBrackets = (temp.match(/\]/g) || []).length;
        for (let i = 0; i < openBrackets - closeBrackets; i++) temp += ']';

        return JSON.parse(temp);
      } catch (e3) {
        try {
          const sanitized2 = sanitized
            .replace(/([{,]\s*)([a-zA-Z0-9_]+)(\s*:)/g, '$1"$2"$3')
            .replace(/'/g, '"');
          return JSON.parse(sanitized2);
        } catch (e4) {
          console.error('[Flowr AI] robustParseJSON failed to fix JSON:', e, '\nInput:', jsonStr.substring(0, 500));
          throw e;
        }
      }
    }
  }
}

export function blocksToMarkdown(blocks: EditorBlock[]): string {
  if (!blocks || blocks.length === 0) return '';

  const lines: string[] = [];
  let numberedIndex = 1;
  for (const b of blocks) {
    switch (b.type) {
      case 'text':
        if (b.style === 'title') lines.push(`# ${b.content}`);
        else if (b.style === 'heading') lines.push(`## ${b.content}`);
        else if (b.style === 'subheading') lines.push(`### ${b.content}`);
        else if (b.style === 'mono') lines.push(`\`\`\`\n${b.content}\n\`\`\``);
        else lines.push(b.content || '');
        numberedIndex = 1;
        break;
      case 'table':
        if (b.tableData && b.tableData.length > 0) {
          const rows = b.tableData.map(row => `| ${row.join(' | ')} |`);
          const headerCount = b.tableData[0].length;
          const separator = `| ${Array(headerCount).fill('---').join(' | ')} |`;
          rows.splice(1, 0, separator);
          lines.push(rows.join('\n'));
        }
        numberedIndex = 1;
        break;
      case 'divider':
        lines.push('---');
        numberedIndex = 1;
        break;
      case 'quote':
        lines.push(`> ${b.content}`);
        numberedIndex = 1;
        break;
      case 'bulletList':
      case 'dashedList':
        lines.push(`- ${b.content}`);
        numberedIndex = 1;
        break;
      case 'numberedList':
        lines.push(`${numberedIndex}. ${b.content}`);
        numberedIndex++;
        break;
      case 'checklist':
        lines.push(`[${b.checked ? 'x' : ' '}] ${b.content}`);
        numberedIndex = 1;
        break;
      case 'image':
        lines.push(`![Image](${b.content})`);
        numberedIndex = 1;
        break;
      default:
        lines.push(b.content || '');
        numberedIndex = 1;
    }
  }
  return lines.join('\n');
}
