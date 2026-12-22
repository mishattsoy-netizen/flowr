import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { ChatMarkdown, cleanCitationLinks } from './ChatMarkdown'

function render(text: string, opts?: { streaming?: boolean }) {
  return renderToStaticMarkup(<ChatMarkdown text={text} streaming={opts?.streaming} />)
}

describe('ChatMarkdown rich formatting', () => {
  it('renders a calm heading hierarchy and paragraph rhythm', () => {
    const html = render('# Title\n\nIntro paragraph.\n\n## Section\n\n### Detail')
    expect(html).toContain('<h2 class="mb-2 mt-6 text-[21px] font-semibold')
    expect(html).toContain('<h3 class="mb-2 mt-6 text-[17.5px] font-semibold')
    expect(html).toContain('<h4 class="mb-1.5 mt-5 text-[16px] font-semibold')
    expect(html).toContain('mb-3.5 whitespace-pre-wrap break-words text-[15px] leading-[1.68]')
  })

  it('renders bullet + numbered + nested lists with breathing room and bold lead-ins', () => {
    const html = render('- **Key:** value\n  - nested\n- second\n\n1. first\n2. second')
    expect(html).toContain('list-disc space-y-[8px]')
    expect(html).toContain('list-decimal space-y-[8px]')
    expect(html).toContain('<strong class="font-semibold')
    expect(html).toContain('nested')
  })

  it('renders inline code and fenced code containers with copy button + language', () => {
    const inline = render('Run `npm test` now')
    expect(inline).toContain('rounded-[5px] bg-[var(--bone-6)] px-[5.5px]')
    const block = render('```ts\nconst a = 1\n```')
    expect(block).toContain('data-code-block=""')
    expect(block).toContain('>ts<')
    expect(block).toContain('Copy code')
    expect(block).toContain('const a = 1')
    const streaming = render('```ts\nconst a = 1', { streaming: true })
    expect(streaming).not.toContain('Copy code')
  })

  it('renders tables inside a horizontal scroll wrapper with muted header', () => {
    const html = render('| Name | Value |\n| --- | --- |\n| Alpha | 1 |')
    expect(html).toContain('mb-6 mt-3.5 max-w-full')
    expect(html).not.toContain('rounded-[10px]')
    expect(html).toContain('font-semibold text-[var(--bone-100)]')
    expect(html).toContain('pb-1.5 pt-0.5')
    expect(html).not.toContain('border-r')
    expect(html).not.toContain('hover:bg-')
    expect(html).toContain('Alpha')
  })

  it('turns web links into source pills or inline links, and vault links into pills', () => {
    const source = render('Read more on [github](https://github.com/example/repo).')
    expect(source).toContain('data-source-pill=""')
    expect(source).toContain('github')
    const normal = render('See [the full guide](https://example.com/a/b) for details.')
    expect(normal).not.toContain('data-source-pill=""')
    expect(normal).toContain('underline-offset-[3px]')
    const vault = render('Open [my note](flowr:note/notes/my-note.md).')
    expect(vault).toContain('aria-label="notes/my-note.md"')
    expect(vault).toContain('<button type="button"')
  })

  it('supports underline + ins safe HTML and strips scripts/event handlers', () => {
    const html = render('This is <u>underlined</u> and <ins>inserted</ins>.<script>alert(1)</script> <img src=x onerror="alert(2)">')
    expect(html).toContain('<u class="underline')
    expect(html).toContain('<ins class="underline')
    expect(html).not.toContain('<script')
    expect(html).not.toContain('onerror')
  })

  it('rejects unsafe link protocols', () => {
    const html = render('[bad](javascript:alert(1)) [also](data:text/html,hi)')
    expect(html).not.toContain('javascript:')
    expect(html).not.toContain('href="data:')
  })

  it('renders KaTeX inline and block math', () => {
    const inline = render('Energy is $E = mc^2$ exactly.')
    expect(inline).toContain('katex')
    expect(inline).not.toContain('$E = mc^2$')
    const block = render(String.raw`$$
\int_0^1 x^2 dx
$$`)
    expect(block).toContain('katex-display')
  })

  it('renders task list checkboxes in the notes-editor style and hides bullets', () => {
    const html = render('- [ ] Todo item\n- [x] Done item')
    expect(html).toContain('role="checkbox"')
    expect(html).toContain('rounded-[4px] border border-[var(--bone-30)] bg-[var(--app-dark)]')
    expect(html).toContain('aria-checked="true"')
    expect(html).toContain('data-task-checkbox')
  })

  it('strips parentheses/commas around citation links and renders source names as pills', () => {
    const html = render('Born in **Pretoria** ([Fello AI](https://fello.ai)). See [((Grokipedia))](https://grokipedia.com).')
    expect(html).not.toContain('([Fello')
    expect(html).not.toContain('((Grokipedia))')
    expect(html).toContain('>Grokipedia</span>')
    const decoder = render('Read [The Decoder](https://the-decoder.com).')
    expect(decoder).toContain('data-source-pill=""')
    expect(decoder).toContain('The Decoder</span></a>')
    const generic = render('See [the full guide](https://example.com/a/b).')
    expect(generic).not.toContain('data-source-pill=""')
    expect(generic).toContain('flowr-link')
    expect(render('hello', { streaming: true })).toContain('is-streaming')
  })

  it('keeps citation groups efficient: period before pills, dedupes wiki/host, max 2 pills', () => {
    const cleaned = cleanCitationLinks(
      'Elon leads several firms ([Wikipedia](https://en.wikipedia.org/wiki/Elon_Musk)). More [Wikiwide](https://wikiwide.com/elon). Again [Wikipedia](https://en.wikipedia.org/wiki/X). End [Alpha](https://alpha.com). [Beta](https://beta.com). [Gamma](https://gamma.com).',
    )
    expect(cleaned).toContain('firms. [Wikipedia]')
    expect(cleaned.indexOf('firms.')).toBeLessThan(cleaned.indexOf('[Wikipedia]'))
    expect(cleaned).not.toContain('Wikiwide')
    expect((cleaned.match(/Wikipedia/g) ?? []).length).toBe(1)
    expect(cleaned).toContain('[Alpha]')
    expect(cleaned).not.toContain('[Beta]')
    expect(cleaned).not.toContain('[Gamma]')
    expect(cleaned).not.toContain('..')
    const dup = cleanCitationLinks('First [SSC Education](https://ssc.edu/a). Then [their page](https://www.ssc.edu/b).')
    expect(dup).not.toContain('their page')
  })

  it('hides incomplete links and trailing URLs while streaming', () => {
    const partial = render('Read [The Decoder](https://the-decoder.com/art', { streaming: true })
    expect(partial).not.toContain('the-decoder.com')
    const bare = render('Check https://example.com/some/path', { streaming: true })
    expect(bare).not.toContain('example.com/some/path')
  })

  it('holds incomplete math and table fragments while streaming', () => {
    const rawTable = render(`| Name | Value |
| Alpha | 1 |`, { streaming: true })
    expect(rawTable).not.toContain('| Name |')
    const partialMath = render(String.raw`Growth: $\left(1 + rac{0.05}{1`, { streaming: true })
    expect(partialMath).not.toContain('\left')
    const partialRow = render(`| Name | Value |
| --- | --- |
| Beta | 2 |
| Gam`, { streaming: true })
    expect(partialRow).toContain('>Beta<')
    expect(partialRow).not.toContain('Gam')
  })

  it('ignores table price dollars and hides unclosed math after them', () => {
    const html = render(`| Option | Cost |
| --- | --- |
| A | $$ |

Quick check: $$10\,000 \cdot 1.1^2 = 12\,100`, { streaming: true })
    expect(html).toContain('Quick')
    expect(html).toContain('check:')
    expect(html).not.toContain('1.1^2')
    expect(html).not.toContain('***')
    const bi = render('***bold + italic', { streaming: true })
    expect(bi).not.toContain('***')
    expect(bi).toContain('bold')
    expect(bi).toContain('italic')
  })

  it('holds an unterminated table row until its newline arrives (no partial row flash)', () => {
    const partial = render(`| A | B |
| --- | --- |
| Row one | text |`, { streaming: true })
    expect(partial).not.toContain('Row')
    const complete = render(`| A | B |
| --- | --- |
| Row one | text |
`, { streaming: true })
    expect(complete).toContain('Row')
    expect(complete).toContain('one')
  })

  it('sizes table columns from content (narrow rank, wide strengths)', () => {
    const html = render(`| Rank | Model Name | Provider | Primary Strengths |
| --- | --- | --- | --- |
| #1 | Claude Opus 4.6 Thinking | Anthropic | Advanced chain-of-thought reasoning, top-tier coding |`)
    expect(html).toContain('<colgroup>')
    const widths = [...html.matchAll(/width:([0-9.]+)%/g)].map((m) => Number(m[1]))
    expect(widths).toHaveLength(4)
    expect(widths[0]).toBeLessThan(widths[2])
    expect(widths[2]).toBeLessThan(widths[1])
    expect(widths[3]).toBeGreaterThan(widths[1])
    expect(widths.reduce((a, b) => a + b, 0)).toBeGreaterThan(99)
  })

  it('promotes standalone single-dollar formulas to display math (breathing room)', () => {
    const html = render(String.raw`Step 1: formula below
$v_e = \sqrt{\frac{2GM}{R}}$

After.`)
    expect(html).toContain('katex-display')
    expect(html).not.toContain('katex-error')
    expect(html).not.toContain('$v_e')
    expect(html).toContain('Step')
    expect(html).toContain('After.')
    const inlineDisp = render('Escape:\n$$v_e = \\sqrt{\\frac{2GM}{R}}$$\n\nDone.')
    expect(inlineDisp).toContain('katex-display')
    expect(inlineDisp).not.toContain('katex-error')
  })

  it('renders dividers and blockquotes', () => {
    const html = render('Above\n\n---\n\n> Quoted line')
    expect(html).toContain('<hr class="mb-8 mt-6 border-[var(--bone-10)]"')
    expect(html).toContain('border-l-2 border-[var(--bone-12)] pl-4')
  })
})
