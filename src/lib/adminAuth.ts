import type { NextRequest } from 'next/server'
import { createClient } from '@supabase/supabase-js'

/**
 * Verify the caller is an admin.
 *
 * Extracted from api/admin/beta/route.ts so every admin API shares one
 * implementation — middleware matches /admin/:path* but NOT /api/admin/*,
 * so these routes must check for themselves.
 *
 * Fails closed: any missing configuration, absent token, or failed lookup
 * returns false.
 */
export async function verifyAdmin(req: NextRequest): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !serviceKey || !anonKey) return false

  const token = req.headers.get('authorization')?.replace('Bearer ', '')
  if (!token) return false

  const anonClient = createClient(url, anonKey, { auth: { persistSession: false } })
  const { data: { user } } = await anonClient.auth.getUser(token)
  if (!user?.email) return false

  const serviceClient = createClient(url, serviceKey, { auth: { persistSession: false } })
  const { data } = await serviceClient.from('admins').select('email').eq('email', user.email).single()
  return !!data
}
