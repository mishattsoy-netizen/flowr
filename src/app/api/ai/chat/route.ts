import { createChatHandler } from '@/lib/agent/chatRoute'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Agent-loop chat endpoint: streams SSE frames (status, content deltas, tool events, done). */
export const POST = createChatHandler()
