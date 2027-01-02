import { describe, it, expect } from 'vitest'
import {
  MarkupStreamFilter,
  buildStopSummary,
  containsToolMarkup,
  stripToolMarkup,
} from './protocol'

const DSML = '<｜DSML｜ calls>{"name":"read_file","arguments":{"path":"a.ts"}}</｜DSML｜ calls>'

describe('protocol — raw tool-markup guard', () => {
  it('detects and strips DeepSeek DSML blocks', () => {
    expect(containsToolMarkup(DSML)).toBe(true)
    expect(containsToolMarkup('plain answer')).toBe(false)
    expect(stripToolMarkup(DSML)).toEqual({ clean: '', leaked: true })
    expect(stripToolMarkup('Before ' + DSML + ' after')).toEqual({ clean: 'Before  after', leaked: true })
  })

  it('strips XML-style function and tool_call markup', () => {
    expect(stripToolMarkup('<function=read_file>{"path":"a"}</function>done').clean).toBe('done')
    expect(stripToolMarkup('<tool_call>{"name":"x"}</tool_call>').leaked).toBe(true)
    expect(containsToolMarkup('[TOOL_CALLS] [{"name":"x"}]')).toBe(true)
  })

  it('strips Anthropic (Claude) invoke markup, including nested blocks', () => {
    const s =
      '<antml:function_calls>\n<antml:invoke name="read_file">\n<antml:parameter name="path">src/a.ts</antml:parameter>\n</antml:invoke>\n</antml:function_calls>done'
    expect(containsToolMarkup(s)).toBe(true)
    expect(stripToolMarkup(s)).toEqual({ clean: 'done', leaked: true })
    expect(stripToolMarkup('<invoke name="read_file"><parameter name="path">a.ts</parameter></invoke>after').clean).toBe('after')
  })

  it('strips Gemini tool_code blocks and default_api calls', () => {
    const g = 'Here you go:\n```tool_code\nprint(default_api.read_file(path="src/a.ts"))\n```\nDone.'
    expect(stripToolMarkup(g).leaked).toBe(true)
    expect(stripToolMarkup(g).clean).not.toContain('default_api')
    expect(stripToolMarkup(g).clean).toContain('Done.')
    expect(containsToolMarkup('print(default_api.list_files())')).toBe(true)
  })

  it('flags OpenAI harmony and python_tag tokens but leaves ordinary fences alone', () => {
    expect(containsToolMarkup('<|channel|>commentary to=functions.read_file')).toBe(true)
    expect(containsToolMarkup('<|python_tag|>{"name":"x","arguments":{}}')).toBe(true)
    const ok = '```python\nprint("hi")\n```\nand <div>x</div>'
    expect(containsToolMarkup(ok)).toBe(false)
    expect(stripToolMarkup(ok)).toEqual({ clean: ok, leaked: false })
  })

  it('holds back streamed Anthropic markup without leaking partial tags', () => {
    const f = new MarkupStreamFilter()
    expect(f.feed('Hi <antml:invo')).toBe('Hi ')
    expect(f.feed('ke name="read_file">{"path":"a"}</antml:invoke>')).toBe('')
    expect(f.leaked).toBe(true)
    expect(f.feed(' ok')).toBe(' ok')
  })

  it('does not flag ordinary HTML/code in prose', () => {
    const s = 'Use <div className="x">hi</div> and <button> to render.'
    expect(containsToolMarkup(s)).toBe(false)
    expect(stripToolMarkup(s)).toEqual({ clean: s, leaked: false })
  })

  it('filters streamed deltas without leaking partial markers', () => {
    const f = new MarkupStreamFilter()
    expect(f.feed('Hello ')).toBe('Hello ')
    expect(f.feed('<')).toBe('')
    expect(f.feed('｜DSML｜ calls>{"name":"x"}')).toBe('')
    expect(f.leaked).toBe(true)
    expect(f.feed('</｜DSML｜ calls>')).toBe('')
    expect(f.feed('world')).toBe('world')
    expect(f.flush()).toBe('')
  })

  it('flushes a benign trailing < at end of stream', () => {
    const f = new MarkupStreamFilter()
    expect(f.feed('a < b')).toBe('a < b')
    expect(f.feed(' <')).toBe(' ')
    expect(f.flush()).toBe('<')
    expect(f.leaked).toBe(false)
  })

  it('builds user-facing stop summaries with open plan steps', () => {
    const s = buildStopSummary({ steps: 50, maxHops: 50, openPlan: 'Wire tests', reason: 'markup' })
    expect(s).toContain('invalid tool markup')
    expect(s).toContain('(50/50 steps)')
    expect(s).toContain('Still open: Wire tests.')
    expect(buildStopSummary({ steps: 2, maxHops: 2, reason: 'empty' })).toBe(
      'I stopped after 2 steps without a final answer.',
    )
  })
})
