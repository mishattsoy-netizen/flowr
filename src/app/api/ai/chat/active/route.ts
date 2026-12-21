import { createActiveTurnHandler } from '@/lib/agent/chatReliabilityRoutes'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Re-attach to a reply that is still running on the server (after refresh / reopen). */
export const GET = createActiveTurnHandler()
