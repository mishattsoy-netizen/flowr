import { createSteerHandler } from '@/lib/agent/chatReliabilityRoutes'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Per-chat Steer endpoint: adds a mid-turn user note to the live turn at its next step. */
export const POST = createSteerHandler()