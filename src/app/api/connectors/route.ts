import { getVault } from '@/lib/vault/service'
import { fromError, noVault, ok, readJson } from '@/lib/vault/http'
import { clearEnvKey, maskKey, readEnv, setEnvKey } from '@/lib/vault/env'
import {
  listConnectors,
  listRoutines,
  patchConnector,
  patchRoutine,
  removeConnector,
  removeRoutine,
  upsertConnector,
  upsertRoutine,
  type ConnectorRecord,
  type RoutineAction,
  type RoutineRecord,
  type RoutineTrigger,
} from '@/lib/connectors/store'
import { ensureRuntime, executeRoutine, restartTelegram, stopTelegram, telegramMe, telegramStatus, runConnector } from '@/lib/connectors/runtime'
import { defaultShareProject, readShareConfig, testCloudflareConnection, validShareProject } from '@/lib/share/cloudflare'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

function statePayload(vaultDir: string) {
  const env = readEnv(vaultDir)
  const token = (env.TELEGRAM_BOT_TOKEN ?? '').trim()
  const connectors = listConnectors(vaultDir).map((c) => {
    if (c.kind === 'telegram') {
      const { chatMap: _chatMap, ...safeConfig } = c.config
      return { ...c, config: safeConfig, hasToken: !!token, tokenMask: maskKey(token) }
    }
    const { authKey, headers, ...safeConfig } = c.config
    return { ...c, config: { ...safeConfig, ...(authKey ? { authKey } : {}), ...(headers ? { headers: Object.keys(headers) } : {}) }, hasToken: !!token }
  })
  const cf = readShareConfig(vaultDir)
  const cfToken = (env.CLOUDFLARE_API_TOKEN ?? '').trim()
  return {
    connectors,
    telegram: telegramStatus(vaultDir),
    hasTelegramToken: !!token,
    telegramTokenMask: maskKey(token),
    cloudflare: {
      ...cf.status,
      hasToken: !!cfToken,
      tokenMask: maskKey(cfToken),
      url: cf.status.configured ? `https://${cf.status.project}.pages.dev` : null,
    },
    routines: listRoutines(vaultDir),
  }
}

/** GET /api/connectors — connector registry (secrets masked), telegram status and routines. */
export async function GET(): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  try {
    ensureRuntime(svc.vaultDir)
    return ok(statePayload(svc.vaultDir))
  } catch (err) {
    return fromError(err)
  }
}

interface Body {
  action?: string
  id?: string
  kind?: string
  name?: string
  token?: string
  allow?: string[] | string
  approvalMode?: string
  enabled?: boolean
  patch?: Record<string, unknown>
  url?: string
  method?: string
  ttlMin?: number
  authKey?: string
  trigger?: RoutineTrigger
  routineAction?: RoutineAction
  connectorId?: string
  connectorAction?: string
  payload?: Record<string, unknown>
  accountId?: string
  project?: string
}

function allowList(v: unknown): string[] | undefined {
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean)
  if (typeof v === 'string') return v.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean)
  return undefined
}

/** POST /api/connectors — configure connectors + routines (Telegram setup, http sources, routine CRUD, run now). */
export async function POST(req: Request): Promise<Response> {
  const svc = await getVault()
  if (!svc) return noVault()
  const dir = svc.vaultDir
  try {
    const b = await readJson<Body>(req)
    const action = String(b.action ?? '')
    const now = new Date().toISOString()
    switch (action) {
      case 'add_telegram':
      case 'update_telegram': {
        const token = typeof b.token === 'string' ? b.token.trim() : ''
        if (token) setEnvKey(dir, 'TELEGRAM_BOT_TOKEN', token)
        const allow = allowList(b.allow)
        const approvalMode = b.approvalMode === 'ask' || b.approvalMode === 'auto' || b.approvalMode === 'allowlist' || b.approvalMode === 'off' ? b.approvalMode : undefined
        const existing = listConnectors(dir).find((c) => c.kind === 'telegram' && (action === 'update_telegram' ? c.id === b.id : !b.id || c.id === b.id))
        const rec = upsertConnector(dir, {
          ...(existing ? { id: existing.id } : b.id ? { id: b.id } : {}),
          kind: 'telegram',
          name: (b.name ?? '').trim() || existing?.name || 'Telegram',
          enabled: b.enabled !== false,
          config: {
            ...(allow !== undefined ? { allow } : existing?.config.allow ? { allow: existing.config.allow } : {}),
            ...(approvalMode ? { approvalMode } : existing?.config.approvalMode ? { approvalMode: existing.config.approvalMode } : {}),
            chatMap: existing?.config.chatMap ?? {},
          },
        })
        restartTelegram(dir)
        const me = await telegramMe(dir, { manualOnly: true })
        return ok({ ok: true, ...statePayload(dir), telegramMe: me })
      }
      case 'update_connector': {
        const id = String(b.id ?? '')
        if (!id) return Response.json({ error: 'id is required' }, { status: 400 })
        const cur = listConnectors(dir).find((c) => c.id === id)
        if (!cur) return Response.json({ error: 'connector not found' }, { status: 404 })
        const p = (b.patch ?? {}) as { enabled?: boolean; allow?: unknown; approvalMode?: unknown; url?: unknown; ttlMin?: unknown }
        const cfg: ConnectorRecord['config'] = { ...cur.config }
        const allow = allowList(p.allow)
        if (allow !== undefined) cfg.allow = allow
        if (p.approvalMode === 'ask' || p.approvalMode === 'auto' || p.approvalMode === 'allowlist' || p.approvalMode === 'off') cfg.approvalMode = p.approvalMode
        if (typeof p.url === 'string' && p.url.trim()) cfg.url = p.url.trim()
        if (typeof p.ttlMin === 'number' && Number.isFinite(p.ttlMin)) cfg.ttlMin = Math.max(0, Math.round(p.ttlMin))
        patchConnector(dir, id, { ...(typeof p.enabled === 'boolean' ? { enabled: p.enabled } : {}), config: cfg })
        if (cur.kind === 'telegram') restartTelegram(dir)
        return ok({ ok: true, ...statePayload(dir) })
      }
      case 'remove_connector': {
        const id = String(b.id ?? '')
        const cur = listConnectors(dir).find((c) => c.id === id)
        if (!cur) return Response.json({ error: 'connector not found' }, { status: 404 })
        if (cur.kind === 'telegram') {
          stopTelegram(dir)
          clearEnvKey(dir, 'TELEGRAM_BOT_TOKEN')
        }
        if (cur.kind === 'cloudflare') clearEnvKey(dir, 'CLOUDFLARE_API_TOKEN')
        removeConnector(dir, id)
        return ok({ ok: true, ...statePayload(dir) })
      }
      case 'test_telegram': {
        const me = await telegramMe(dir, { manualOnly: true })
        return ok({ ok: me.ok, telegramMe: me, ...statePayload(dir) })
      }
      case 'restart_telegram': {
        restartTelegram(dir)
        await new Promise((r) => setTimeout(r, 400))
        return ok({ ok: true, ...statePayload(dir) })
      }
      case 'stop_telegram': {
        stopTelegram(dir)
        return ok({ ok: true, ...statePayload(dir) })
      }
      case 'add_cloudflare':
      case 'update_cloudflare': {
        const env = readEnv(dir)
        const tokenInput = typeof b.token === 'string' ? b.token.trim() : ''
        const token = tokenInput || (env.CLOUDFLARE_API_TOKEN ?? '').trim()
        if (!token) return Response.json({ error: 'API token is required' }, { status: 400 })
        const existing = listConnectors(dir).find((c) => c.kind === 'cloudflare' && (action === 'update_cloudflare' ? c.id === b.id : !b.id || c.id === b.id))
        const project = (typeof b.project === 'string' ? b.project.trim().toLowerCase() : '') || existing?.config.project || defaultShareProject()
        if (!validShareProject(project)) return Response.json({ error: 'Project name: lowercase letters, digits and hyphens only' }, { status: 400 })
        const accountIdInput = typeof b.accountId === 'string' ? b.accountId.trim() : existing?.config.accountId || ''
        const test = await testCloudflareConnection({ token, accountId: accountIdInput, project })
        if (!test.ok) return Response.json({ error: test.error || 'Cloudflare rejected the token' }, { status: 400 })
        if (tokenInput) setEnvKey(dir, 'CLOUDFLARE_API_TOKEN', tokenInput)
        const rec = upsertConnector(dir, {
          ...(existing ? { id: existing.id } : b.id ? { id: b.id } : {}),
          kind: 'cloudflare',
          name: existing?.name || 'Cloudflare',
          enabled: b.enabled !== false,
          config: {
            accountId: test.accountId ?? accountIdInput,
            ...(test.accountName ? { accountName: test.accountName } : {}),
            project: test.project ?? project,
          },
        })
        return ok({ ok: true, connector: rec, cloudflareTest: test, ...statePayload(dir) })
      }
      case 'test_cloudflare': {
        const env = readEnv(dir)
        const conn = listConnectors(dir).find((c) => c.kind === 'cloudflare' && c.enabled !== false)
        const test = await testCloudflareConnection({
          token: (typeof b.token === 'string' && b.token.trim()) || (env.CLOUDFLARE_API_TOKEN ?? '').trim(),
          accountId: (typeof b.accountId === 'string' && b.accountId.trim()) || conn?.config.accountId || '',
          project: (typeof b.project === 'string' && b.project.trim()) || conn?.config.project || defaultShareProject(),
        })
        return ok({ ok: test.ok, cloudflareTest: test, ...statePayload(dir) })
      }
      case 'add_http': {
        const name = (b.name ?? '').trim() || 'HTTP source'
        const url = (b.url ?? '').trim()
        if (!url || !/^https?:\/\//i.test(url)) return Response.json({ error: 'url must start with http(s)://' }, { status: 400 })
        const rec = upsertConnector(dir, {
          kind: 'http-json',
          name,
          enabled: true,
          config: {
            url,
            method: b.method === 'POST' ? 'POST' : 'GET',
            ttlMin: typeof b.ttlMin === 'number' ? Math.max(0, Math.round(b.ttlMin)) : 10,
            ...(b.authKey ? { authKey: b.authKey } : {}),
          },
        })
        return ok({ ok: true, connector: rec, ...statePayload(dir) })
      }
      case 'test_connector': {
        const id = String(b.id ?? '')
        const r = await runConnector(dir, id, 'refresh')
        return ok({ ok: r.ok, result: r, ...statePayload(dir) })
      }
      case 'add_routine':
      case 'update_routine': {
        const name = (b.name ?? '').trim()
        const trigger = b.trigger
        const routineAction = b.routineAction
        if (action === 'add_routine') {
          if (!name) return Response.json({ error: 'name is required' }, { status: 400 })
          if (!trigger || (trigger.type !== 'interval' && trigger.type !== 'daily')) return Response.json({ error: 'trigger must be interval or daily' }, { status: 400 })
          if (!routineAction) return Response.json({ error: 'routineAction is required' }, { status: 400 })
          const rec = upsertRoutine(dir, { name, trigger, action: routineAction, enabled: b.enabled !== false })
          ensureRuntime(dir)
          return ok({ ok: true, routine: rec, ...statePayload(dir) })
        }
        const id = String(b.id ?? '')
        const patch: Partial<RoutineRecord> = {
          ...(name ? { name } : {}),
          ...(trigger ? { trigger } : {}),
          ...(routineAction ? { action: routineAction } : {}),
          ...(typeof b.enabled === 'boolean' ? { enabled: b.enabled } : {}),
        }
        const rec = patchRoutine(dir, id, patch)
        if (!rec) return Response.json({ error: 'routine not found' }, { status: 404 })
        return ok({ ok: true, routine: rec, ...statePayload(dir) })
      }
      case 'remove_routine': {
        removeRoutine(dir, String(b.id ?? ''))
        return ok({ ok: true, ...statePayload(dir) })
      }
      case 'run_routine': {
        const r = listRoutines(dir).find((x) => x.id === String(b.id ?? ''))
        if (!r) return Response.json({ error: 'routine not found' }, { status: 404 })
        const res = await executeRoutine(dir, r)
        return ok({ ok: res.ok, result: res, ...statePayload(dir) })
      }
      default:
        return Response.json({ error: `unknown action: ${action}` }, { status: 400 })
    }
  } catch (err) {
    return fromError(err)
  }
}
