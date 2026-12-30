import * as path from 'node:path'
import { fail, ok } from '@/lib/vault/http'
import { readProjectGit } from '@/lib/workspace/gitStatus'

export const dynamic = 'force-dynamic'

/** GET /api/workspace/git?root=<abs path> — branch + dirty count for the Code project folder. */
export async function GET(req: Request): Promise<Response> {
  const root = new URL(req.url).searchParams.get('root')?.trim() || ''
  if (!root || !path.isAbsolute(root)) return fail(400, 'root must be an absolute path')
  return ok(await readProjectGit(root))
}
