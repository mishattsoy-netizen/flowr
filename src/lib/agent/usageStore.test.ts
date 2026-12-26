import { afterEach, describe, expect, it } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { appendUsage, readUsage, resetUsage, usageFilePath } from './usageStore'

let dir: string | null = null
function tmp(): string {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-usage-'))
  return dir
}

afterEach(() => {
  if (dir) fs.rmSync(dir, { recursive: true, force: true })
  dir = null
})

describe('usage ledger', () => {
  it('appends and reads records from .flowr/state/usage.jsonl', () => {
    const d = tmp()
    appendUsage(d, { at: 1000, provider: 'gemini', model: 'g', promptTokens: 10, completionTokens: 2, requests: 1, chatId: 'k_1' })
    appendUsage(d, { at: 2000, provider: 'lmstudio', model: 'q', promptTokens: 20, completionTokens: 3 })
    expect(fs.existsSync(usageFilePath(d))).toBe(true)
    const rows = readUsage(d)
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({ at: 1000, provider: 'gemini', promptTokens: 10, chatId: 'k_1' })
    expect(rows[1]).toMatchObject({ at: 2000, model: 'q', completionTokens: 3 })
  })

  it('returns an empty list when the vault has no ledger yet', () => {
    expect(readUsage(tmp())).toEqual([])
  })

  it('skips corrupt lines and keeps the rest', () => {
    const d = tmp()
    appendUsage(d, { at: 1000, provider: 'gemini', model: 'g', promptTokens: 10, completionTokens: 2 })
    fs.appendFileSync(usageFilePath(d), '{not json\n{"at":"x"}\n')
    appendUsage(d, { at: 2000, provider: 'gemini', model: 'g', promptTokens: 5, completionTokens: 1 })
    const rows = readUsage(d)
    expect(rows.map((r) => r.at)).toEqual([1000, 2000])
  })

  it('resetUsage moves the ledger to a backup and starts fresh', () => {
    const d = tmp()
    appendUsage(d, { at: 1000, provider: 'gemini', model: 'g', promptTokens: 10, completionTokens: 2 })
    appendUsage(d, { at: 2000, provider: 'gemini', model: 'g', promptTokens: 5, completionTokens: 1 })
    const res = resetUsage(d)
    expect(res.cleared).toBe(2)
    expect(res.backup && fs.existsSync(res.backup)).toBe(true)
    expect(readUsage(d)).toEqual([])
    // Resetting again with no ledger is a safe no-op.
    expect(resetUsage(d)).toEqual({ cleared: 0, backup: null })
  })
})
