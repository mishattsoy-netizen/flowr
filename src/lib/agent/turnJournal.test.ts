import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  appendTurnEvent,
  discardTurnJournal,
  listDirtyJournals,
  readTurnJournalEvents,
  recoverTurnJournal,
  reconstructTurn,
  turnJournalPath,
} from './turnJournal'

const dirs: string[] = []
function tmpVault(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-journal-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})

describe('turn journal', () => {
  it('journal writes synchronously and recovers partial text, tools and pending approvals', () => {
    const vault = tmpVault()
    const chatId = 'k_test1234'
    appendTurnEvent(vault, chatId, { type: 'start', at: 100, turnId: 't1', prompt: 'make a report', model: 'LM Studio · qwen' })
    appendTurnEvent(vault, chatId, { type: 'user', at: 101, content: 'make a report' })
    appendTurnEvent(vault, chatId, { type: 'status', at: 102, label: 'Thinking…' })
    appendTurnEvent(vault, chatId, { type: 'text', at: 103, delta: 'Working on ' })
    appendTurnEvent(vault, chatId, { type: 'text', at: 104, delta: 'it.' })
    appendTurnEvent(vault, chatId, { type: 'tool_call', at: 105, id: 'c1', name: 'create_content', args: { title: 'Report' } })
    appendTurnEvent(vault, chatId, {
      type: 'tool_result',
      at: 106,
      id: 'c1',
      name: 'create_content',
      ok: true,
      summary: 'Created Report',
      detail: '[note] notes/Report.md — Report',
    })
    appendTurnEvent(vault, chatId, { type: 'tool_call', at: 107, id: 'c2', name: 'run_command', args: { command: 'sleep 10' } })
    appendTurnEvent(vault, chatId, { type: 'approval_request', at: 108, id: 'a1', command: 'sleep 10', prefix: 'sleep' })

    expect(fs.existsSync(turnJournalPath(vault, chatId))).toBe(true)
    expect(listDirtyJournals(vault)).toEqual([chatId])
    const rec = recoverTurnJournal(vault, chatId)
    expect(rec).not.toBeNull()
    expect(rec!.prompt).toBe('make a report')
    expect(rec!.text).toBe('Working on it.')
    expect(rec!.tools).toHaveLength(2)
    expect(rec!.tools[0]).toMatchObject({ name: 'create_content', ok: true, summary: 'Created Report' })
    expect(rec!.tools[1]).toMatchObject({ name: 'run_command', ok: false, summary: 'Interrupted before finishing.' })
    expect(rec!.approvals).toHaveLength(1)
    expect(rec!.approvals[0].decision).toBe('deny')
    expect(rec!.done).toBe(false)
    expect(rec!.mode).toBe('normal')
  })

  it('ignores a truncated last line and records aborted done state', () => {
    const vault = tmpVault()
    const chatId = 'k_crash'
    appendTurnEvent(vault, chatId, { type: 'start', at: 1, turnId: 't1', prompt: 'hello' })
    appendTurnEvent(vault, chatId, { type: 'text', at: 2, delta: 'partial' })
    fs.appendFileSync(turnJournalPath(vault, chatId), '{"type":"text","at":3,"delta":"corru', 'utf8')
    const rec = reconstructTurn(chatId, readTurnJournalEvents(vault, chatId))
    expect(rec!.text).toBe('partial')
    expect(rec!.done).toBe(false)

    fs.appendFileSync(turnJournalPath(vault, chatId), '\n', 'utf8')
    appendTurnEvent(vault, chatId, { type: 'done', at: 4, final: 'partial', steps: 2, aborted: true })
    const stopped = recoverTurnJournal(vault, chatId)
    expect(stopped!.done).toBe(true)
    expect(stopped!.aborted).toBe(true)
  })

  it('reconstruct keeps only the final answer after narration events', () => {
    const rec = reconstructTurn('k_narr', [
      { type: 'start', at: 1, turnId: 't1', prompt: 'delete memories' },
      { type: 'text', at: 2, delta: 'I am listing the files.' },
      { type: 'narration', at: 3, text: 'I am listing the files.' },
      { type: 'tool_call', at: 4, id: 'c1', name: 'read_content', args: {} },
      { type: 'tool_result', at: 5, id: 'c1', name: 'read_content', ok: true, summary: 'ok' },
      { type: 'text', at: 6, delta: 'Done. ' },
      { type: 'text', at: 7, delta: 'I removed nothing.' },
      { type: 'done', at: 8, final: 'Done. I removed nothing.', steps: 2 },
    ])
    expect(rec!.text).toBe('Done. I removed nothing.')
    expect(rec!.text).not.toContain('I am listing')
  })

  it('reconstruct keeps the last plan event of the turn', () => {
    const rec = reconstructTurn('k_plan', [
      { type: 'start', at: 1, turnId: 't1', prompt: 'do the thing' },
      { type: 'plan', at: 2, steps: [{ step: 'Read', status: 'in_progress' }, { step: 'Fix', status: 'pending' }], explanation: 'Goal' },
      { type: 'plan', at: 3, steps: [{ step: 'Read', status: 'done' }, { step: 'Fix', status: 'in_progress' }] },
    ])
    expect(rec!.plan).toEqual({
      steps: [
        { step: 'Read', status: 'done' },
        { step: 'Fix', status: 'in_progress' },
      ],
    })
  })

  it('reconstruct leaves plan null when the turn never called update_plan', () => {
    const rec = reconstructTurn('k_noplan', [
      { type: 'start', at: 1, turnId: 't1', prompt: 'hi' },
      { type: 'done', at: 2, final: 'hello', steps: 1 },
    ])
    expect(rec!.plan).toBeNull()
  })

  it('discard removes the dirty journal from disk', () => {
    const vault = tmpVault()
    appendTurnEvent(vault, 'k_drop', { type: 'start', at: 1, turnId: 't', prompt: 'x' })
    expect(listDirtyJournals(vault)).toEqual(['k_drop'])
    expect(discardTurnJournal(vault, 'k_drop')).toBe(true)
    expect(listDirtyJournals(vault)).toEqual([])
    expect(recoverTurnJournal(vault, 'k_drop')).toBeNull()
  })
})
