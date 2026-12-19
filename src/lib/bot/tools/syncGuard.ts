// src/lib/bot/tools/syncGuard.ts
import type { SupabaseClient } from '@supabase/supabase-js'

export const LOCAL_ONLY_MESSAGE =
  "That workspace is local-only, so I can't edit it from here. " +
  'Switch it to synced, or pick another workspace.'

/**
 * Precondition for every AI tool call that writes content.
 *
 * AI tools execute server-side against Supabase, but a local-only workspace
 * lives in the user's local SQLite — the server cannot reach it. Without this
 * check the write lands in a cloud row the user will never see while the AI
 * reports success: silent data loss.
 *
 * Permissive on missing rows: absence is not evidence of local-only, and
 * blocking a legitimate write is worse than the status quo for cloud users.
 *
 * The real fix — executing tools client-side so local writes genuinely work —
 * is project #6 in docs/superpowers/LAUNCH-ROADMAP.md.
 */
export async function assertWritableWorkspace(
  client: SupabaseClient,
  entityId: string | null | undefined
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!entityId) return { ok: true }

  const { data, error } = await client
    .from('entities')
    .select('sync_mode')
    .eq('id', entityId)
    .maybeSingle()

  if (error || !data) return { ok: true }
  if (data.sync_mode === 'local-only') return { ok: false, error: LOCAL_ONLY_MESSAGE }
  return { ok: true }
}
