import { createCompressHandler } from '@/lib/agent/chatRoute'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** /compress command: summarise all but the last 2 rounds, persist summary in the chat md. */
export const POST = createCompressHandler()
