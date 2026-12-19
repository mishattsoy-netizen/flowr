import type { SupabaseClient } from '@supabase/supabase-js'

export const FREE_TIER = 'free'

const PAID_TIERS = new Set(['pro', 'max'])

/**
 * Resolve a user's subscription tier from the database.
 *
 * Always reads server-side. Never accept a tier from the client — the client's
 * copy (AuthProvider) exists only to render the upsell gate.
 *
 * Defaults to FREE_TIER on a missing row OR a query error: an unknown tier must
 * never be treated as paid, or an outage becomes a free-AI exploit.
 */
export async function resolveUserTier(
  client: SupabaseClient,
  userId: string
): Promise<string> {
  const { data, error } = await client
    .from('user_subscriptions')
    .select('tier_id')
    .eq('user_id', userId)
    .maybeSingle()

  if (error || !data?.tier_id) return FREE_TIER
  return data.tier_id as string
}

export function isPaidTier(tierId: string): boolean {
  return PAID_TIERS.has(tierId)
}
