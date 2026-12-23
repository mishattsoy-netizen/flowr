/**
 * Canonical Markdown fixture for the new note codec. It exercises every
 * structure the solid-page editor must survive (standard + Flowr-only).
 * Locks the serializer output: markdownToDoc(md) → docToMarkdown() === md.
 */
export const CANONICAL_NOTE_MARKDOWN = `# Document title

## Heading two

### Heading three

Body with **bold**, *italic*, <u>underline</u>, <s>strike</s>, \`inline code\`, <span style="color:#CC3925;background-color:#FFF3B0">colored</span>, a [link](https://flowr.dev) and a [**bold link**](https://flowr.dev/b), inline math $E = mc^2$, and a break<br>after break.

A mention [@Design notes](flowr:note:n_1234abcd) and pill [pill:Flowr](https://flowr.dev) and entity [pill:Doc](doc-123).

<!-- flowr:align=center -->
Centered body

<!-- flowr:list=dashed -->
- dashed one
- dashed two
<!-- /flowr:list=dashed -->

- bullet one
  - nested bullet
    1. nested number
- bullet two

1. ordered one
2. ordered two
  1. ordered nested

- [ ] todo
- [x] done

> A wise *saying*

---

| Name | Notes |
| --- | --- |
| **Alpha** | a \\| b<br>next |
| Beta | \`x\` |

\`\`\`ts
const a = 1;
// **not** markdown
\`\`\`

$$
a^2 + b^2 = c^2
$$

![A \\*chart\\*](assets/media/pic.png)

<!-- flowr:media width=2 -->
![](assets/media/clip.png)

<video src="assets/media/clip.mp4" controls></video>

<!-- flowr:media-grid width=3 -->
![A](assets/a.png)
<video src="assets/b.mp4" controls></video>
![B](assets/c.png)
<!-- /flowr:media-grid -->`;

/**
 * Legacy disk-format note as produced by the old converter (no blank lines
 * between blocks). It must parse cleanly with the new codec and render
 * equivalently in the old converter during the migration window.
 */
export const LEGACY_NOTE_MARKDOWN = `# Legacy note
## Section
Body with **bold**, *italic*, \`code\`, a [link](https://flowr.dev), a mention [@Other note](flowr:note:n_1234abcd), and an autolink https://example.com/a.

- parent
  - child
1. first
2. second
- [ ] open
- [x] finished
> A wise saying
---
| Name | Notes |
| --- | --- |
| Alpha | a \\| b<br>next |
| Beta | \`x\` |
![Pic](assets/pic.png)
<video src="assets/clip.mp4" controls></video>
\`\`\`
const a = 1;
\`\`\`

A body paragraph.`;

/** Literal block-start lines that must stay paragraphs, not turn into blocks. */
export const LITERAL_LINES_MARKDOWN = `\\# not a heading

\\## not a heading either

\\- not a bullet

\\1. not numbered

\\> not a quote

\\---

not **bold** and not [a link](https://x.io)`;

/** Same structures expressed as direct Tiptap docs for serializer-first tests. */
export const DIRECT_DOC_CASES = [
  {
    name: 'empty paragraph',
    doc: { type: 'doc' as const, content: [{ type: 'paragraph' }] },
    markdown: '',
  },
  {
    name: 'hard break only',
    doc: {
      type: 'doc' as const,
      content: [{ type: 'paragraph', content: [{ type: 'hardBreak' }] }],
    },
    markdown: '<br>',
  },
  {
    name: 'dashed list alignment',
    doc: {
      type: 'doc' as const,
      content: [
        {
          type: 'dashedList',
          attrs: { textAlign: 'left' },
          content: [
            {
              type: 'listItem',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'one' }] }],
            },
          ],
        },
      ],
    },
    markdown: `<!-- flowr:align=left -->
<!-- flowr:list=dashed -->
- one
<!-- /flowr:list=dashed -->`,
  },
];
