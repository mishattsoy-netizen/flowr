import { describe, it, expect } from 'vitest';
import type { EditorBlock } from '@/data/store.types';
import { blocksToMarkdown, markdownToBlocks, blocksToPlainText } from './noteFormat';

let seq = 0;
const blk = (b: Omit<EditorBlock, 'id'>): EditorBlock => ({ id: `b${++seq}`, ...b });

const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const MENTION = (title: string, ref: string) =>
  `<a href="#" data-mention-ref="${ref}" data-mention="1" class="entity-pill" contenteditable="false">${title}</a>`;
const PILL = (label: string, url: string) =>
  `<a href="${url}" class="inline-link-btn" data-url="${url}" data-label="${label}" contenteditable="false"><span>${label}</span></a>`;
const ENTITY_PILL = (label: string, id: string) =>
  `<a href="${id}" data-type="entity-link" data-id="${id}" class="entity-pill">${label}</a>`;
const LINK = (label: string, url: string) =>
  `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`;

/** ids are regenerated on parse, so compare trees without them */
function noIds(blocks: EditorBlock[]): unknown[] {
  return blocks.map(({ id: _id, children, ...rest }) => ({
    ...rest,
    ...(children && children.length ? { children: noIds(children) } : {}),
  }));
}

function rt(b: EditorBlock): EditorBlock[] {
  return markdownToBlocks(blocksToMarkdown([b]));
}

function expectRoundTrip(b: EditorBlock) {
  expect(noIds(rt(b))).toEqual(noIds([b]));
}

describe('blocksToMarkdown basics', () => {
  it('empty input → empty string', () => {
    expect(blocksToMarkdown([])).toBe('');
    expect(markdownToBlocks('')).toEqual([]);
  });

  it('never emits frontmatter or block ids', () => {
    const md = blocksToMarkdown([blk({ type: 'text', content: 'hello', style: 'body' })]);
    expect(md.startsWith('---')).toBe(false);
    expect(md).not.toContain('id:');
  });

  it('serializes text styles with the right markers', () => {
    const md = blocksToMarkdown([
      blk({ type: 'text', content: 'Title', style: 'title' }),
      blk({ type: 'text', content: 'Head', style: 'heading' }),
      blk({ type: 'text', content: 'Sub', style: 'subheading' }),
      blk({ type: 'text', content: 'Body', style: 'body' }),
    ]);
    expect(md).toBe('# Title\n## Head\n### Sub\nBody');
  });
});

describe('lossless block round-trips', () => {
  it('text: title, heading, subheading, body', () => {
    for (const style of ['title', 'heading', 'subheading', 'body'] as const) {
      expectRoundTrip(blk({ type: 'text', content: 'Hello <strong>world</strong>', style }));
    }
  });

  it('heading levels 4-6 clamp to subheading', () => {
    const out = markdownToBlocks('#### Deep\n###### Deeper');
    expect(out.map((b) => [b.style, b.content])).toEqual([
      ['subheading', 'Deep'],
      ['subheading', 'Deeper'],
    ]);
  });

  it('mono: fenced code keeps content verbatim', () => {
    expectRoundTrip(blk({ type: 'text', style: 'mono', content: 'const a = 1;\n\n// **not** markdown\n  indented' }));
  });

  it('quote and divider', () => {
    expectRoundTrip(blk({ type: 'quote', content: 'A wise <em>saying</em>' }));
    expectRoundTrip(blk({ type: 'divider', content: '' }));
    expect(blocksToMarkdown([blk({ type: 'divider', content: '' })])).toBe('---');
  });

  it('bulletList with nested children (3 levels)', () => {
    expectRoundTrip(
      blk({
        type: 'bulletList',
        content: 'one',
        children: [
          blk({ type: 'bulletList', content: 'two', children: [blk({ type: 'bulletList', content: 'three' })] }),
          blk({ type: 'bulletList', content: 'two-b' }),
        ],
      }),
    );
  });

  it('numberedList nests with 2-space indent and arabic numbering at every depth', () => {
    const b = blk({
      type: 'numberedList',
      content: 'first',
      children: [blk({ type: 'numberedList', content: 'first-a' })],
    });
    expect(blocksToMarkdown([b])).toBe('1. first\n  1. first-a'.replace('  1. ', '  1. '));
    expectRoundTrip(b);
    expect(blocksToMarkdown([blk({ type: 'numberedList', content: 'a' }), blk({ type: 'numberedList', content: 'b' })])).toBe(
      '1. a\n2. b',
    );
  });

  it('checklist checked + unchecked', () => {
    expectRoundTrip(blk({ type: 'checklist', content: 'todo', checked: false }));
    expectRoundTrip(blk({ type: 'checklist', content: 'done', checked: true }));
    expect(blocksToMarkdown([blk({ type: 'checklist', content: 'todo', checked: false })])).toBe('- [ ] todo');
    expect(blocksToMarkdown([blk({ type: 'checklist', content: 'done', checked: true })])).toBe('- [x] done');
  });

  it('table: GFM pipe table with inline formatting, <br> and escaped pipes', () => {
    const b = blk({
      type: 'table',
      content: '',
      tableData: [
        ['Name', 'Notes'],
        ['<strong>Alpha</strong>', 'a | b<br>next'],
        ['Beta', '<code>x</code>'],
      ],
    });
    expect(blocksToMarkdown([b])).toBe(
      '| Name | Notes |\n| --- | --- |\n| **Alpha** | a \\| b<br>next |\n| Beta | `x` |',
    );
    expectRoundTrip(b);
  });

  it('image and video', () => {
    expectRoundTrip(
      blk({ type: 'image', content: '', mediaUrl: 'assets/media/pic.png', mediaCaption: 'A *chart*', mediaType: 'image' }),
    );
    expect(blocksToMarkdown([blk({ type: 'image', content: '', mediaUrl: 'assets/media/pic.png', mediaCaption: '', mediaType: 'image' })])).toBe(
      '![](assets/media/pic.png)',
    );
    expectRoundTrip(blk({ type: 'video', content: '', mediaUrl: 'assets/media/clip.mp4', mediaType: 'video' }));
    expect(blocksToMarkdown([blk({ type: 'video', content: '', mediaUrl: 'assets/media/clip.mp4', mediaType: 'video' })])).toBe(
      '<video src="assets/media/clip.mp4" controls></video>',
    );
  });

  it('plain attribute links, mention, pill and entity pill', () => {
    expectRoundTrip(blk({ type: 'text', content: `see ${LINK('Flowr', 'https://flowr.dev')} now`, style: 'body' }));
    expectRoundTrip(blk({ type: 'text', content: `about ${MENTION('Design notes', 'flowr:note:n_1234abcd')}`, style: 'body' }));
    expectRoundTrip(blk({ type: 'text', content: `open ${PILL('Flowr', 'https://flowr.dev')} soon`, style: 'body' }));
    expectRoundTrip(blk({ type: 'text', content: `see ${ENTITY_PILL('Doc', 'doc-123')} here`, style: 'body' }));
    expect(blocksToMarkdown([blk({ type: 'text', content: MENTION('Design notes', 'flowr:note:n_1234abcd'), style: 'body' })])).toBe(
      '[@Design notes](flowr:note:n_1234abcd)',
    );
    expect(blocksToMarkdown([blk({ type: 'text', content: PILL('Flowr', 'https://flowr.dev'), style: 'body' })])).toBe(
      '[pill:Flowr](https://flowr.dev)',
    );
  });

  it('inline strong / em / code / br and links with formatted labels', () => {
    expectRoundTrip(
      blk({
        type: 'text',
        style: 'body',
        content: `<strong>bold</strong> and <em>it</em> and <code>x = 1</code><br>line two ${LINK('<strong>bold link</strong>', 'https://x.io')}`,
      }),
    );
    expect(blocksToMarkdown([blk({ type: 'text', style: 'body', content: '<strong>bold</strong> and <em>it</em> and <code>x</code>' })])).toBe(
      '**bold** and *it* and `x`',
    );
  });

  it('a mixed document round-trips as a whole', () => {
    const doc: EditorBlock[] = [
      blk({ type: 'text', content: 'Doc title', style: 'title' }),
      blk({ type: 'text', content: 'Intro with <strong>bold</strong> and a ' + MENTION('Note', 'flowr:note:n_1'), style: 'body' }),
      blk({ type: 'divider', content: '' }),
      blk({ type: 'text', content: '## skipped', style: 'body' }),
      blk({
        type: 'bulletList',
        content: 'parent',
        children: [blk({ type: 'bulletList', content: 'child' })],
      }),
      blk({ type: 'checklist', content: 'task', checked: true }),
      blk({ type: 'quote', content: 'quoted' }),
      blk({ type: 'table', content: '', tableData: [['A', 'B'], ['1', '2']] }),
      blk({ type: 'image', content: '', mediaUrl: 'assets/media/x.png', mediaCaption: 'cap', mediaType: 'image' }),
      blk({ type: 'text', style: 'mono', content: 'code()' }),
      blk({ type: 'text', style: 'body', content: 'the end' }),
    ];
    expect(noIds(markdownToBlocks(blocksToMarkdown(doc)))).toEqual(noIds(doc));
  });
});

describe('text escaping keeps literal content a paragraph', () => {
  const literals = [
    '# not a heading',
    '## not either',
    '- not a bullet',
    '1. not numbered',
    '> not a quote',
    '---',
    '**not bold** and *not italic*',
    '[not](a-link)',
    'back \\ slash',
    'under_score_name',
    'a `tick` here',
  ];
  for (const txt of literals) {
    it(`round-trips: ${txt}`, () => {
      expectRoundTrip(blk({ type: 'text', content: escHtml(txt), style: 'body' }));
    });
  }
});

describe('inline parsing details', () => {
  it('autolinks bare URLs', () => {
    const out = markdownToBlocks('see https://example.com/a.');
    expect(out[0].content).toBe(`see ${LINK('https://example.com/a', 'https://example.com/a')}.`);
  });

  it('escape sequences produce literal characters', () => {
    const out = markdownToBlocks('a \\* b \\[c\\] \\\\ d');
    expect(out[0].content).toBe('a * b [c] \\ d');
  });

  it('does not treat intraword underscores or unpaired markers as emphasis', () => {
    const out = markdownToBlocks('snake_case_name and a * lone star and 2 ** 3');
    expect(out[0].content).toBe('snake_case_name and a * lone star and 2 ** 3');
  });
});

describe('documented degradations', () => {
  it('dashedList degrades to bulletList', () => {
    const out = rt(blk({ type: 'dashedList', content: 'item' }));
    expect(out).toHaveLength(1);
    expect(out[0].type).toBe('bulletList');
    expect(out[0].content).toBe('item');
  });

  it('link block degrades to a text paragraph with an inline link', () => {
    const out = rt(blk({ type: 'link', content: 'Flowr site', linkUrl: 'https://flowr.dev' }));
    expect(out).toHaveLength(1);
    expect(out[0].type).toBe('text');
    expect(out[0].style).toBe('body');
    expect(out[0].content).toBe(LINK('Flowr site', 'https://flowr.dev'));
  });

  it('mediaItems grid degrades to sequential images', () => {
    const out = rt(
      blk({
        type: 'image',
        content: '',
        mediaItems: [
          { mediaUrl: 'assets/a.png', mediaType: 'image', mediaCaption: 'A' },
          { mediaUrl: 'assets/b.png', mediaType: 'image', mediaCaption: '' },
        ],
      }),
    );
    expect(out.map((b) => [b.type, b.mediaUrl, b.mediaCaption])).toEqual([
      ['image', 'assets/a.png', 'A'],
      ['image', 'assets/b.png', ''],
    ]);
  });

  it('drops <u>, <s> and colour spans, keeping their text', () => {
    const out = rt(
      blk({ type: 'text', style: 'body', content: '<u>under</u> <s>strike</s> <span style="color:red">red</span> kept' }),
    );
    expect(out[0].content).toBe('under strike red kept');
  });

  it('regenerates unique ids on every parse', () => {
    const a = markdownToBlocks('- x\n- y');
    const b = markdownToBlocks('- x\n- y');
    expect(a.map((x) => x.id)).not.toEqual(b.map((x) => x.id));
    expect(new Set([...a, ...b].map((x) => x.id)).size).toBe(4);
  });

  it('parser-only conveniences: + bullets, * bullets, [ ] checklists, table row padding', () => {
    const out = markdownToBlocks('+ plus\n* star\n[ ] bare\n| a | b |\n| --- | --- |\n| 1 |');
    expect(out.slice(0, 3).map((b) => [b.type, b.checked])).toEqual([
      ['bulletList', undefined],
      ['bulletList', undefined],
      ['checklist', false],
    ]);
    expect(out[3].tableData).toEqual([['a', 'b'], ['1', '']]);
  });
});

describe('blocksToPlainText', () => {
  it('flattens a document to readable text', () => {
    const doc: EditorBlock[] = [
      blk({ type: 'text', content: 'Title', style: 'title' }),
      blk({ type: 'text', content: 'Body with <strong>bold</strong> and ' + MENTION('Note', 'flowr:note:n_1'), style: 'body' }),
      blk({ type: 'bulletList', content: 'item', children: [blk({ type: 'bulletList', content: 'child' })] }),
      blk({ type: 'checklist', content: 'todo', checked: true }),
      blk({ type: 'table', content: '', tableData: [['A', 'B'], ['1', '2']] }),
      blk({ type: 'text', style: 'mono', content: 'code()' }),
    ];
    const text = blocksToPlainText(doc);
    expect(text).toContain('Title');
    expect(text).toContain('Body with bold and Note');
    expect(text).toContain('- item');
    expect(text).toContain('  - child');
    expect(text).toContain('[x] todo');
    expect(text).toContain('A | B');
    expect(text).toContain('code()');
  });
});
