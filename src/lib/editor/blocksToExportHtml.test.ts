import { describe, expect, it } from 'vitest';
import { blocksToExportHtml } from './blocksToExportHtml';
import { noteBlocksFromMarkdown } from '@/lib/noteExport';
import { docToMarkdown, markdownToDoc } from '@/lib/note-editor/codec';
import type { EditorBlock } from '@/data/store.types';

const renderMd = (md: string) => blocksToExportHtml(noteBlocksFromMarkdown(md));

describe('blocksToExportHtml — tables', () => {
  it('renders a saved GFM pipe table as a .pdf-export-table with header row and column alignment', () => {
    const md = [
      '| Name | Qty | Note |',
      '| :--- | ---: | :---: |',
      '| Apples | 3 | fresh |',
      '| Pears | 12 | ripe |',
    ].join('\n');
    const html = renderMd(md);

    expect(html).toContain('<table class="pdf-export-table">');
    expect(html).toContain('<thead><tr>');
    expect(html).toContain('<th>Name</th>');
    expect(html).toContain('<th style="text-align:right">Qty</th>');
    expect(html).toContain('<th style="text-align:center">Note</th>');
    expect(html).toContain('<td style="text-align:right">3</td>');
    expect(html).toContain('<td style="text-align:center">fresh</td>');
    expect(html).toContain('</tbody></table>');
  });

  it('round-trips GFM column alignment through markdown ↔ doc', () => {
    const md = ['| A | B | C |', '| :--- | ---: | :---: |', '| 1 | 2 | 3 |'].join('\n');
    expect(docToMarkdown(markdownToDoc(md))).toBe(md);
  });

  it('keeps unaligned tables byte-identical when serializing', () => {
    const md = ['| A | B |', '| --- | --- |', '| 1 | 2 |'].join('\n');
    expect(docToMarkdown(markdownToDoc(md))).toBe(md);
  });

  it('applies flowr table alignment markers and border styles to the exported table', () => {
    const md = [
      '<!-- flowr:align=center -->',
      '<!-- flowr:table-border=horizontal -->',
      '| A | B |',
      '| --- | --- |',
      '| 1 | 2 |',
    ].join('\n');
    const html = renderMd(md);
    expect(html).toContain('<table class="pdf-export-table pdf-export-table-border-horizontal" style="text-align:center">');
    expect(html).toContain('<th style="text-align:center">A</th>');
    expect(html).toContain('<td style="text-align:center">1</td>');
  });

  it('renders table alignment from legacy block data', () => {
    const block: EditorBlock = {
      id: 't1',
      type: 'table',
      content: '',
      align: 'right',
      tableData: [['H1', 'H2'], ['a', 'b']],
    };
    const html = blocksToExportHtml([block]);
    expect(html).toContain('<table class="pdf-export-table" style="text-align:right">');
    expect(html).toContain('<th style="text-align:right">H1</th>');
    expect(html).toContain('<td style="text-align:right">b</td>');
  });

  it('renders empty cells without dropping rows', () => {
    const block: EditorBlock = {
      id: 't2',
      type: 'table',
      content: '',
      tableData: [['A', 'B'], ['', 'x']],
    };
    const html = blocksToExportHtml([block]);
    expect(html).toContain('<td></td><td>x</td>');
  });
});

describe('blocksToExportHtml — code, lists, checklists and other elements', () => {
  it('escapes code block content instead of injecting raw HTML', () => {
    const block: EditorBlock = {
      id: 'c1',
      type: 'text',
      style: 'mono',
      content: 'const el = <div>&amp;</div>;',
    };
    const html = blocksToExportHtml([block]);
    expect(html).toContain('<pre class="pdf-export-code"><code>const el = &lt;div&gt;&amp;amp;&lt;/div&gt;;</code></pre>');
    expect(html).not.toContain('<div>&amp;</div>');
  });

  it('escapes fenced code from saved markdown', () => {
    const md = ['```tsx', 'const x = <span>hi</span>;', '```'].join('\n');
    const html = renderMd(md);
    expect(html).toContain('<pre class="pdf-export-code"><code>const x = &lt;span&gt;hi&lt;/span&gt;;</code></pre>');
  });

  it('renders task list checkboxes as styled boxes with checked state, not unicode glyphs', () => {
    const md = ['- [ ] todo', '- [x] done'].join('\n');
    const html = renderMd(md);
    expect(html).toContain('<li class="pdf-export-checklist-item"><span class="pdf-export-checkbox" aria-hidden="true"></span><div>todo</div></li>');
    expect(html).toContain('<li class="pdf-export-checklist-item checked"><span class="pdf-export-checkbox" aria-hidden="true"></span><div>done</div></li>');
    expect(html).not.toContain('☑');
    expect(html).not.toContain('☐');
  });

  it('nests nested bullet lists inside the parent item', () => {
    const md = ['- parent', '  - child', '    - grandchild', '- sibling'].join('\n');
    const html = renderMd(md);
    expect(html).toContain('<ul><li>parent<ul><li>child<ul><li>grandchild</li></ul></li></ul></li><li>sibling</li></ul>');
  });

  it('groups sibling list blocks into one list and preserves ordered lists', () => {
    const md = ['1. one', '2. two'].join('\n');
    const html = renderMd(md);
    expect(html).toContain('<ol><li>one</li><li>two</li></ol>');
  });

  it('renders blockquotes, hr, inline code, links, bold and italic', () => {
    const md = [
      '> quoted **text**',
      '',
      '---',
      '',
      'A `code` and [link](https://flowr.dev) with *em* and __strong__.',
    ].join('\n');
    const html = renderMd(md);
    expect(html).toContain('<blockquote>quoted <strong>text</strong></blockquote>');
    expect(html).toContain('<hr />');
    expect(html).toContain('<code>code</code>');
    expect(html).toContain('<a href="https://flowr.dev" target="_blank" rel="noopener noreferrer">link</a>');
    expect(html).toContain('<em>em</em>');
    expect(html).toContain('<strong>strong</strong>');
  });

  it('renders aligned paragraphs from flowr alignment markers', () => {
    const md = ['<!-- flowr:align=center -->', 'centered line'].join('\n');
    expect(renderMd(md)).toContain('<p style="text-align:center">centered line</p>');
  });

  it('resolves relative image paths through the vault attachment route and keeps caption/width', () => {
    const md = ['<!-- flowr:media width=2 -->', '![A caption](assets/showcase.png)'].join('\n');
    const html = renderMd(md);
    expect(html).toContain('src="/api/vault/attachments?path=assets%2Fshowcase.png"');
    expect(html).toContain('alt="A caption"');
    expect(html).toContain('<figcaption>A caption</figcaption>');
    expect(html).toContain('style="width:50%"');
    expect(html).toContain('style="align-items:flex-start"');
  });

  it('defaults image width to 50% (editor default) when no width marker is present', () => {
    const md = '![Alt](assets/pic.png)';
    const html = renderMd(md);
    expect(html).toContain('style="width:50%"');
  });

  it('centers images when the image block is center-aligned', () => {
    const md = ['<!-- flowr:align=center -->', '![Alt](assets/pic.png)'].join('\n');
    expect(renderMd(md)).toContain('style="align-items:center"');
  });
});

describe('blocksToExportHtml — math & pills', () => {
  it('typesets inline and block math with KaTeX instead of raw TeX', () => {
    const md = ['Začnu: $5 \\cdot 4 \\cdot 3 = 60$ tady.', '', '$$x^2 + y^2 = z^2$$'].join('\n');
    const html = renderMd(md);
    expect(html).toContain('class="katex"');
    expect(html).toContain('katex-display');
    expect(html).not.toContain('flowr-export-math');
    expect(html).not.toContain('$5');
    expect(html).not.toContain('\\cdot');
  });

  it('renders pills as chips carrying the editor kind icon', () => {
    const html = renderMd('See [pill:Flowr](https://flowr.dev) and [pill:Doc](doc-1)');
    expect(html).toContain('class="inline-link-btn"');
    expect(html).toContain('flowr-pill-icon');
    expect(html).toContain('<span>Flowr</span>');
  });
});
