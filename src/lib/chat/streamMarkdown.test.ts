import { describe, expect, it } from 'vitest'
import { prepareStreamingMarkdown } from './streamMarkdown'

describe('prepareStreamingMarkdown', () => {
  it('leaves complete markdown untouched', () => {
    const samples = [
      'Hello **world** and *italic* and ~~old~~.',
      'Use `npm test` then **run** it.',
      '| a | b |\n| - | - |\n| 1 | 2 |',
      'snake_case_name stays literal',
      '- one\n- two',
      '* bullet item',
      '```ts\nconst a = 1\n```',
    ]
    for (const s of samples) expect(prepareStreamingMarkdown(s)).toBe(s)
  })

  it('auto-closes an open bold marker so the word is bold immediately without raw **', () => {
    expect(prepareStreamingMarkdown('Hello **wor')).toBe('Hello **wor**')
    // second closing token arrives in the next chunk: output is stable
    expect(prepareStreamingMarkdown('Hello **wor*')).toBe('Hello **wor**')
    expect(prepareStreamingMarkdown('Hello **wor**')).toBe('Hello **wor**')
  })

  it('hides a bare opening delimiter that has no content yet', () => {
    expect(prepareStreamingMarkdown('Hello **')).toBe('Hello ')
    expect(prepareStreamingMarkdown('Hello *')).toBe('Hello ')
    expect(prepareStreamingMarkdown('Hello `')).toBe('Hello ')
    expect(prepareStreamingMarkdown('Hello ~~')).toBe('Hello ')
  })

  it('auto-closes italic, underline, strike and inline code', () => {
    expect(prepareStreamingMarkdown('This is *ital')).toBe('This is *ital*')
    expect(prepareStreamingMarkdown('This is __bol')).toBe('This is __bol__')
    expect(prepareStreamingMarkdown('This is ~~del')).toBe('This is ~~del~~')
    expect(prepareStreamingMarkdown('Run `npm inst')).toBe('Run `npm inst`')
  })

  it('closes nested emphasis inside-out before trailing whitespace', () => {
    expect(prepareStreamingMarkdown('**bold *ital')).toBe('**bold *ital***')
    expect(prepareStreamingMarkdown('Hello **wor\n')).toBe('Hello **wor**\n')
  })

  it('closes an unclosed fenced code block and hides a bare opening fence', () => {
    expect(prepareStreamingMarkdown('```ts\nconst a = 1')).toBe('```ts\nconst a = 1\n```')
    expect(prepareStreamingMarkdown('Here:\n```ts')).toBe('Here:\n')
    expect(prepareStreamingMarkdown('Here:\n```')).toBe('Here:\n')
  })

  it('does not format markers inside inline code or escaped markers', () => {
    expect(prepareStreamingMarkdown('`a ** b')).toBe('`a ** b`')
    expect(prepareStreamingMarkdown('\\*\\*not bold')).toBe('\\*\\*not bold')
    expect(prepareStreamingMarkdown('Run `[label](https://example.com')).toBe('Run `[label](https://example.com`')
  })

  it('auto-closes a streaming URL link so the label renders instead of the raw URL', () => {
    expect(prepareStreamingMarkdown('Read [Example](https://example.com/a')).toBe('Read [Example](https://example.com/a)')
    expect(prepareStreamingMarkdown('Read [Example](https://example.com/a\nnext')).toBe(
      'Read [Example](https://example.com/a\nnext',
    )
    expect(prepareStreamingMarkdown('Read [Example](https://example.com/a)')).toBe(
      'Read [Example](https://example.com/a)',
    )
    expect(prepareStreamingMarkdown('- [label](')).toBe('- label')
    expect(prepareStreamingMarkdown('See [Example](https://')).toBe('See [Example](https://)')
  })

  it('auto-closes a streaming vault ref pill, including targets with spaces', () => {
    expect(prepareStreamingMarkdown('- [Water the plants on the windowsill](flowr:task/Water the plants on the windowsill')).toBe(
      '- [Water the plants on the windowsill](flowr:task/Water the plants on the windowsill)',
    )
    expect(prepareStreamingMarkdown('- [Water the plants on the windowsill](flowr:task/Water the plants on the windowsill\n')).toBe(
      '- [Water the plants on the windowsill](flowr:task/Water the plants on the windowsill)\n',
    )
    expect(prepareStreamingMarkdown('- [Water the plants on the windowsill](flowr:task/Water the plants on the windowsill)')).toBe(
      '- [Water the plants on the windowsill](flowr:task/Water the plants on the windowsill)',
    )
  })

  it('hides raw vault-path/URL link text until it can render as a pill/link', () => {
    expect(prepareStreamingMarkdown('Memory saved at [brain/main/test.md')).toBe('Memory saved at ')
    expect(prepareStreamingMarkdown('Memory saved at [brain/main/test.md]')).toBe('Memory saved at ')
    expect(prepareStreamingMarkdown('Memory saved at [brain/main/test.md](')).toBe('Memory saved at ')
    expect(prepareStreamingMarkdown('Memory saved at [brain/main/test.md](fl')).toBe('Memory saved at ')
    expect(prepareStreamingMarkdown('Memory saved at [brain/main/test.md](flowr:')).toBe(
      'Memory saved at [brain/main/test.md](flowr:)',
    )
    expect(prepareStreamingMarkdown('Memory saved at [brain/main/test.md](flowr:brain/brain/main/test.md')).toBe(
      'Memory saved at [brain/main/test.md](flowr:brain/brain/main/test.md)',
    )
    expect(prepareStreamingMarkdown('See [Example]')).toBe('See Example')
    expect(prepareStreamingMarkdown('See [Example](')).toBe('See Example')
  })

  it('hides a link label while its brackets are still streaming', () => {
    expect(prepareStreamingMarkdown('Done — created task:\n- [Water the plants')).toBe('Done — created task:\n- Water the plants')
    expect(prepareStreamingMarkdown('Done — created task:\n- [')).toBe('Done — created task:\n- ')
  })
})
