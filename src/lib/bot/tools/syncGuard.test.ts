// src/lib/bot/tools/syncGuard.test.ts
import { describe, it, expect } from 'vitest'
import { assertWritableWorkspace, LOCAL_ONLY_MESSAGE } from './syncGuard'

function clientReturning(data: any, error: any = null) {
  return {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data, error }),
        }),
      }),
    }),
  } as any
}

describe('assertWritableWorkspace', () => {
  it('permits a cloud-only workspace', async () => {
    const result = await assertWritableWorkspace(clientReturning({ sync_mode: 'cloud-only' }), 'ws-1')
    expect(result).toEqual({ ok: true })
  })

  it('permits when no entity id is supplied (default workspace)', async () => {
    const result = await assertWritableWorkspace(clientReturning(null), null)
    expect(result).toEqual({ ok: true })
  })

  it('refuses a local-only workspace with an explanatory message', async () => {
    const result = await assertWritableWorkspace(clientReturning({ sync_mode: 'local-only' }), 'ws-1')
    expect(result).toEqual({ ok: false, error: LOCAL_ONLY_MESSAGE })
  })

  it('permits when the row is missing — absence is not evidence of local-only', async () => {
    const result = await assertWritableWorkspace(clientReturning(null), 'ws-1')
    expect(result).toEqual({ ok: true })
  })
})
