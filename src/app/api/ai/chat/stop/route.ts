import { createStopHandler } from '@/lib/agent/chatReliabilityRoutes'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Per-chat Stop endpoint: aborts one running/queued turn and denies its pending approvals. */
export const POST = createStopHandler()
