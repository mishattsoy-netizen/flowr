import { createJournalDiscardHandler, createJournalGetHandler } from '@/lib/agent/chatReliabilityRoutes'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = createJournalGetHandler()

const discard = createJournalDiscardHandler()
export const DELETE = discard.DELETE
export const POST = discard.POST
