'use server'

import { cookies } from 'next/headers'

/**
 * Clears the legacy beta-invite cookie if an old client still has one.
 *
 * The invite system is gone (signup is open), but a cookie set before the
 * cutover would otherwise linger in browsers indefinitely. Safe to delete
 * this function once no installs predate the open-signup release.
 */
export async function clearLegacyInviteCookie(): Promise<void> {
  const cookieStore = await cookies()
  if (cookieStore.get('beta_invite_token')) {
    cookieStore.delete('beta_invite_token')
  }
}
