// src/lib/platformGate.ts
import { isPaidTier } from '@/lib/tier'

// Whether an authenticated request should be redirected to /get-the-app
// instead of being allowed into the workspace. Free tier is a desktop-app
// product; the web client is Pro-only (accounts, cloud sync, access
// anywhere). Guest sessions (hasUser: false) are exempt — they never reach
// this check with a user at all, so no special-casing is needed here.
export function shouldGateToGetTheApp(params: {
  hasUser: boolean
  isDesktop: boolean
  tierId: string
}): boolean {
  if (!params.hasUser) return false
  if (params.isDesktop) return false
  return !isPaidTier(params.tierId)
}
