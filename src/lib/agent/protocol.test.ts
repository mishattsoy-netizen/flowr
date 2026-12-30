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
