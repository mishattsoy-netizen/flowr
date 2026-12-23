import { describe, expect, it } from 'vitest';
import { parseDelimitedTable, tablePasteToTiptap } from './tablePaste';

describe('table paste parsing', () => {
  it('parses Markdown pipe tables and keeps inline formatting', () => {
    const parsed = parseDelimitedTable(
      '| Name | Notes |\n| --- | :---: |\n| **Alpha** | `x \\| y` |\n| Beta | plain |\n',
    );
    expect(parsed?.markdown).toBe(true);
    expect(parsed?.rows).toEqual([
      ['Name', 'Notes'],
      ['**Alpha**', '`x | y`'],
      ['Beta', 'plain'],
    ]);
    const json = tablePasteToTiptap(parsed!) as {
      type: string;
      content: Array<{ content: Array<{ type: string; content: Array<{ content: unknown[] }> }> }>;
    };
    expect(json.type).toBe('table');
    expect(json.content).toHaveLength(3);
    expect(json.content[0].content[0].type).toBe('tableHeader');
    expect(json.content[1].content[0].type).toBe('tableCell');
    const cellContent = json.content[1].content[0].content[0].content as Array<{
      type: string;
      marks?: Array<{ type: string }>;
    }>;
    expect(cellContent[0].type).toBe('text');
    expect(cellContent[0].marks?.some((m) => m.type === 'bold')).toBe(true);
  });

  it('parses TSV copied from a spreadsheet and pads short rows', () => {
    const parsed = parseDelimitedTable('A\tB\tC\n1\t2\n3\t4\t5\n');
    expect(parsed).toEqual({
      markdown: false,
      rows: [
        ['A', 'B', 'C'],
        ['1', '2', ''],
        ['3', '4', '5'],
      ],
    });
    const json = tablePasteToTiptap(parsed!) as {
      content: Array<{ content: Array<{ content: Array<{ type: string }> }> }>;
    };
    expect(json.content).toHaveLength(3);
    expect(json.content[1].content[2].content[0].type).toBe('paragraph');
  });

  it('leaves ordinary prose and single-column text to the normal paste path', () => {
    expect(parseDelimitedTable('hello world\nsecond line')).toBeNull();
    expect(parseDelimitedTable('just one column\nanother line')).toBeNull();
    expect(parseDelimitedTable('# heading\n\nparagraph')).toBeNull();
    expect(parseDelimitedTable('one\ttwo')).not.toBeNull();
  });
});
