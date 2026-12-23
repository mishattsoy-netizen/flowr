import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { docToMarkdown, markdownToDoc } from './codec';
import {
  CANONICAL_NOTE_MARKDOWN,
  DIRECT_DOC_CASES,
  LEGACY_NOTE_MARKDOWN,
  LITERAL_LINES_MARKDOWN,
} from './fixtures';
import { noteSchemaExtensions } from './schema';
import { docToEditorBlocks } from './legacy';
import type { NoteDoc, NoteNode } from './types';
import { markdownToBlocks } from '@/lib/vault/noteFormat';

const schema = getSchema(noteSchemaExtensions());

function validateDoc(doc: NoteDoc) {
  expect(() => schema.nodeFromJSON(doc)).not.toThrow();
}

function collectNodes(doc: NoteDoc): NoteNode[] {
  const out: NoteNode[] = [];
  const walk = (nodes: NoteNode[] = []) => {
    for (const node of nodes) {
      out.push(node);
      if (node.content) walk(node.content);
    }
  };
  walk(doc.content);
  return out;
}

function inlineText(doc: NoteDoc): string {
  return collectNodes(doc)
    .filter((n) => n.type === 'text')
    .map((n) => n.text ?? '')
    .join('');
}

describe('note codec — canonical serialization', () => {
  it('round-trips the full canonical fixture byte-for-byte', () => {
    const doc = markdownToDoc(CANONICAL_NOTE_MARKDOWN);
    validateDoc(doc);
    expect(docToMarkdown(doc)).toBe(CANONICAL_NOTE_MARKDOWN);
  });

  it('persists table column widths as a Flowr marker and reads them back', () => {
    const md = [
      '<!-- flowr:table-widths=130,220,90 -->',
      '| Artist | Work | Year |',
      '| --- | --- | --- |',
      '| Caravaggio | The Calling | 1600 |',
    ].join('\n');
    const doc = markdownToDoc(md);
    validateDoc(doc);
    const table = doc.content?.find((node) => node.type === 'table');
    expect(table?.content?.[0]?.content?.map((cell) => cell.attrs?.colwidth)).toEqual([
      [130],
      [220],
      [90],
    ]);
    expect(table?.content?.[1]?.content?.map((cell) => cell.attrs?.colwidth)).toEqual([
      [130],
      [220],
      [90],
    ]);
    expect(docToMarkdown(doc)).toBe(md);

    // Editing a cell's colwidth attr updates the marker on serialization.
    table!.content![0]!.content![1]!.attrs = { colwidth: [180] };
    expect(docToMarkdown(doc)).toContain('<!-- flowr:table-widths=130,180,90 -->');

    // A leading marker whose block gets no table is dropped, not emitted as text.
    expect(docToMarkdown(markdownToDoc('<!-- flowr:table-widths=100,200 -->\n\nplain'))).toBe('plain');
  });

  it('persists table border style as a Flowr marker and keeps alignment', () => {
    const md = [
      '<!-- flowr:align=center -->',
      '<!-- flowr:table-border=horizontal -->',
      '| A | B |',
      '| --- | --- |',
      '| 1 | 2 |',
    ].join('\n');
    const doc = markdownToDoc(md);
    validateDoc(doc);
    const table = doc.content?.find((node) => node.type === 'table');
    expect(table?.attrs?.tableBorder).toBe('horizontal');
    expect(table?.attrs?.textAlign).toBe('center');
    expect(docToMarkdown(doc)).toBe(md);
    table!.attrs = { ...(table!.attrs ?? {}), tableBorder: 'none' };
    expect(docToMarkdown(doc)).toContain('<!-- flowr:table-border=none -->');
  });

  it('builds the expected Tiptap node and mark structures', () => {
    const doc = markdownToDoc(CANONICAL_NOTE_MARKDOWN);
    const nodes = collectNodes(doc);
    const types = new Set(nodes.map((n) => n.type));

    for (const expected of [
      'heading',
      'paragraph',
      'blockquote',
      'horizontalRule',
      'bulletList',
      'dashedList',
      'orderedList',
      'taskList',
      'taskItem',
      'table',
      'tableRow',
      'tableHeader',
      'tableCell',
      'codeBlock',
      'image',
      'video',
      'mediaGrid',
      'mediaItem',
      'flowrRef',
      'hardBreak',
      'inlineMath',
      'blockMath',
      'text',
    ]) {
      expect(types.has(expected), `missing node ${expected}`).toBe(true);
    }

    const marks = new Set(nodes.flatMap((n) => (n.marks ?? []).map((m) => m.type)));
    for (const expected of ['bold', 'italic', 'underline', 'strike', 'code', 'link', 'textStyle']) {
      expect(marks.has(expected), `missing mark ${expected}`).toBe(true);
    }

    const centered = nodes.find((n) => n.type === 'paragraph' && n.attrs?.textAlign === 'center');
    expect(centered).toBeTruthy();

    const image = nodes.find((n) => n.type === 'image' && n.attrs?.mediaWidth === 2);
    expect(image?.attrs?.src).toBe('assets/media/clip.png');

    const grid = nodes.find((n) => n.type === 'mediaGrid');
    expect(grid?.attrs?.mediaWidth).toBe(3);
    expect(grid?.content?.map((c) => [c.attrs?.kind, c.attrs?.src])).toEqual([
      ['image', 'assets/a.png'],
      ['video', 'assets/b.mp4'],
      ['image', 'assets/c.png'],
    ]);

    const refs = nodes.filter((n) => n.type === 'flowrRef').map((n) => n.attrs);
    expect(refs).toEqual([
      { kind: 'mention', ref: 'flowr:note:n_1234abcd', label: 'Design notes' },
      { kind: 'link', ref: 'https://flowr.dev', label: 'Flowr' },
      { kind: 'entity', ref: 'doc-123', label: 'Doc' },
    ]);

    const code = nodes.find((n) => n.type === 'codeBlock');
    expect(code?.attrs?.language).toBe('ts');
    expect(code?.content?.[0]?.text).toContain('// **not** markdown');
  });
});

describe('note codec — legacy vault markdown', () => {
  it('parses legacy disk markdown and reaches a stable fixed point', () => {
    const doc = markdownToDoc(LEGACY_NOTE_MARKDOWN);
    validateDoc(doc);
    const rewritten = docToMarkdown(doc);
    const doc2 = markdownToDoc(rewritten);
    validateDoc(doc2);
    expect(doc2).toEqual(doc);

    const nodes = collectNodes(doc);
    expect(nodes.some((n) => n.type === 'heading' && n.attrs?.level === 1)).toBe(true);
    expect(nodes.some((n) => n.type === 'table')).toBe(true);
    expect(nodes.some((n) => n.type === 'video')).toBe(true);
    expect(nodes.some((n) => n.type === 'codeBlock')).toBe(true);
    expect(nodes.some((n) => n.type === 'flowrRef' && n.attrs?.ref === 'flowr:note:n_1234abcd')).toBe(true);
    expect(nodes.some((n) => n.type === 'bulletList' && n.content?.length === 1)).toBe(true);
    expect(nodes.some((n) => n.type === 'orderedList' && n.content?.length === 2)).toBe(true);
    expect(nodes.some((n) => n.type === 'taskList' && n.content?.length === 2)).toBe(true);
  });

  it('still parses with the old converter during the migration window', () => {
    const blocks = markdownToBlocks(LEGACY_NOTE_MARKDOWN);
    expect(blocks.length).toBeGreaterThan(0);
    expect(blocks.some((b) => b.type === 'table')).toBe(true);
    expect(blocks.some((b) => b.type === 'video')).toBe(true);
    expect(blocks.some((b) => b.type === 'bulletList' && b.children?.length === 1)).toBe(true);
  });

  it('keeps literal block-start lines as paragraphs', () => {
    const doc = markdownToDoc(LITERAL_LINES_MARKDOWN);
    validateDoc(doc);
    const types = collectNodes(doc).map((n) => n.type);
    expect(types).not.toContain('heading');
    expect(types).not.toContain('bulletList');
    expect(types).not.toContain('orderedList');
    expect(types).not.toContain('blockquote');
    expect(types).not.toContain('horizontalRule');
    expect(collectNodes(doc).some((n) => n.type === 'paragraph' && n.content?.[0]?.text === '# not a heading')).toBe(
      true,
    );

    const rewritten = docToMarkdown(doc);
    expect(markdownToDoc(rewritten)).toEqual(doc);
  });
});

describe('note codec — inline edge cases', () => {
  const inlineCases = [
    'plain text',
    'snake_case_name and a * lone star and 2 ** 3',
    'a \\* b \\[c\\] \\\\ d',
    '**bold** and *italic* and <u>under</u> and <s>strike</s> and `x = 1`',
    '**bold and *italic* together**',
    '<span style="color:#CC3925">red</span> and <span style="background-color:#FFF3B0">marked</span>',
    'a [formatted **bold** link](https://flowr.dev) and [plain](https://flowr.dev/a_(b))',
    'autolink https://example.com/a?x=1.',
    'code with `backticks` inside',
    'line one<br>line two',
    'inline math $x^2 + y^2 = z^2$ and $a$',
    '[@Note](flowr:note:n_1) [pill:Site](https://flowr.dev) [pill:Doc](doc-1)',
  ];

  for (const markdown of inlineCases) {
    it(`round-trips: ${markdown}`, () => {
      const doc = markdownToDoc(markdown);
      validateDoc(doc);
      const out = docToMarkdown(doc);
      const doc2 = markdownToDoc(out);
      validateDoc(doc2);
      expect(doc2).toEqual(doc);
      expect(out.length).toBeGreaterThan(0);
    });
  }

  it('preserves combined marks without ambiguous delimiters', () => {
    const doc: NoteDoc = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'both',
              marks: [{ type: 'bold' }, { type: 'italic' }],
            },
            { type: 'text', text: ' ' },
            {
              type: 'text',
              text: 'all',
              marks: [
                { type: 'textStyle', attrs: { color: '#CC3925' } },
                { type: 'bold' },
                { type: 'underline' },
                { type: 'strike' },
                { type: 'italic' },
              ],
            },
          ],
        },
      ],
    };
    validateDoc(doc);
    const md = docToMarkdown(doc);
    const parsed = markdownToDoc(md);
    validateDoc(parsed);
    const marks = collectNodes(parsed)
      .filter((n) => n.type === 'text' && n.text === 'both')
      .flatMap((n) => (n.marks ?? []).map((m) => m.type));
    expect(marks).toEqual(expect.arrayContaining(['bold', 'italic']));
    const allText = collectNodes(parsed).find((n) => n.type === 'text' && n.text === 'all');
    expect(new Set((allText?.marks ?? []).map((m) => m.type))).toEqual(
      new Set(['textStyle', 'bold', 'underline', 'strike', 'italic']),
    );
  });

  it('sanitizes unsafe inline styles instead of emitting them', () => {
    const doc = markdownToDoc(
      '<span style="color:url(javascript:alert(1))">safe</span> <span style="color:#CC3925">red</span>',
    );
    validateDoc(doc);
    const styles = collectNodes(doc)
      .flatMap((n) => n.marks ?? [])
      .filter((m) => m.type === 'textStyle');
    expect(styles).toHaveLength(1);
    expect(styles[0].attrs).toEqual({ color: '#CC3925' });
    expect(docToMarkdown(doc)).not.toContain('javascript');
  });
});

describe('note codec — direct documents and edge blocks', () => {
  for (const testCase of DIRECT_DOC_CASES) {
    it(`serializes direct doc: ${testCase.name}`, () => {
      validateDoc(testCase.doc);
      const md = docToMarkdown(testCase.doc);
      expect(md).toBe(testCase.markdown);
      validateDoc(markdownToDoc(md));
    });
  }

  it('handles CRLF, empty input and frontmatter-free bodies', () => {
    expect(markdownToDoc('')).toEqual({ type: 'doc', content: [] });
    expect(docToMarkdown({ type: 'doc', content: [] })).toBe('');
    const crlf = markdownToDoc('# Title\r\n\r\nBody\r\n- one\r\n- two');
    validateDoc(crlf);
    expect(docToMarkdown(crlf)).toBe('# Title\n\nBody\n\n- one\n- two');
  });

  it('keeps code fences with embedded triple backticks intact', () => {
    const doc = markdownToDoc('````\ncode with ``` inside\n````');
    validateDoc(doc);
    const md = docToMarkdown(doc);
    expect(md).toContain('````');
    expect(markdownToDoc(md)).toEqual(doc);
  });

  it('separates adjacent different list types', () => {
    const md = `- bullet
- second

<!-- flowr:list=dashed -->
- dashed
<!-- /flowr:list=dashed -->

- [ ] task`;
    const doc = markdownToDoc(md);
    validateDoc(doc);
    expect(doc.content.map((n) => n.type)).toEqual(['bulletList', 'dashedList', 'taskList']);
    expect(docToMarkdown(doc)).toBe(md);
  });

  it('keeps inline text content usable for search/plain inspection', () => {
    const doc = markdownToDoc(LEGACY_NOTE_MARKDOWN);
    expect(inlineText(doc)).toContain('Body with bold');
    expect(collectNodes(doc).some((n) => n.type === 'text' && n.text === 'bold')).toBe(true);
  });

  it('handles marks wrapped around boundary whitespace without losing them', () => {
    const doc: NoteDoc = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'bold ', marks: [{ type: 'bold' }] },
            { type: 'text', text: 'plain' },
          ],
        },
      ],
    };
    validateDoc(doc);
    const md = docToMarkdown(doc);
    expect(md).toBe('<strong>bold </strong>plain');
    const parsed = markdownToDoc(md);
    validateDoc(parsed);
    expect(parsed).toEqual(doc);
  });

  it('produces legacy preview blocks for PDF/preview surfaces', () => {
    const doc = markdownToDoc(CANONICAL_NOTE_MARKDOWN);
    const blocks = docToEditorBlocks(doc);
    expect(blocks.some((b) => b.type === 'text' && b.style === 'title')).toBe(true);
    expect(blocks.some((b) => b.type === 'image')).toBe(true);
    expect(blocks.some((b) => b.type === 'table')).toBe(true);
    expect(blocks.some((b) => b.type === 'checklist')).toBe(true);
    const quote = blocks.find((b) => b.type === 'quote');
    expect(quote?.content).toContain('A wise');
    const mention = blocks.find((b) => b.content.includes('data-mention-ref="flowr:note:n_1234abcd"'));
    expect(mention).toBeTruthy();
    // derived only: re-reading the source Markdown still has no marker leak into text
    expect(blocks.some((b) => b.content.includes('flowr:list=dashed'))).toBe(false);
  });
});
