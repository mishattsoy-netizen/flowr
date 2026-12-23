import { markdownInlineToNodes } from './codec';

export interface ParsedDelimitedTable {
  rows: string[][];
  /** True when cells came from Markdown table syntax (inline Markdown parsed). */
  markdown: boolean;
}

function splitPipeRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells: string[] = [];
  let cur = '';
  let escaped = false;
  for (const ch of s) {
    if (escaped) {
      cur += ch === '|' ? '|' : `\\${ch}`;
      escaped = false;
    } else if (ch === '\\') {
      escaped = true;
    } else if (ch === '|') {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

function isMarkdownSeparator(line: string): boolean {
  return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(line);
}

/**
 * Parse clipboard text that clearly represents a table:
 * - Markdown pipe table (with separator row), or
 * - tab-separated rows copied from a spreadsheet / web table.
 * Returns null for ordinary prose so normal paste is untouched.
 */
export function parseDelimitedTable(text: string): ParsedDelimitedTable | null {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
  if (lines.length === 0) return null;

  const sepIdx = lines.findIndex(isMarkdownSeparator);
  if (sepIdx > 0 && lines.every((line) => line.includes('|'))) {
    const rawRows = lines
      .filter((_, idx) => idx !== sepIdx)
      .map(splitPipeRow)
      .filter((row) => row.some((c) => c.trim() !== ''));
    if (rawRows.length >= 2) {
      const cols = Math.max(...rawRows.map((r) => r.length));
      if (cols >= 2 && rawRows.every((r) => r.length === cols)) {
        return { rows: rawRows, markdown: true };
      }
    }
  }

  if (lines.some((line) => line.includes('\t'))) {
    const rawRows = lines
      .filter((line) => line.trim() !== '')
      .map((line) => line.split('\t').map((c) => c.trim()));
    if (rawRows.length >= 1 && rawRows.some((r) => r.length >= 2)) {
      const cols = Math.max(...rawRows.map((r) => r.length));
      return {
        rows: rawRows.map((r) => [...r, ...Array(cols - r.length).fill('')]),
        markdown: false,
      };
    }
  }

  return null;
}

/** Build Tiptap table JSON: first pasted row becomes the header row. */
export function tablePasteToTiptap(parsed: ParsedDelimitedTable): Record<string, unknown> {
  const cols = Math.max(...parsed.rows.map((r) => r.length), 1);
  return {
    type: 'table',
    content: parsed.rows.map((row, rowIdx) => ({
      type: 'tableRow',
      content: Array.from({ length: cols }, (_, colIdx) => {
        const raw = row[colIdx] ?? '';
        const content = raw
          ? parsed.markdown
            ? markdownInlineToNodes(raw)
            : [{ type: 'text', text: raw }]
          : [];
        return {
          type: rowIdx === 0 ? 'tableHeader' : 'tableCell',
          content: [{ type: 'paragraph', content }],
        };
      }),
    })),
  };
}
