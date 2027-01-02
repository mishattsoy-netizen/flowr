import * as fs from 'node:fs'
import * as path from 'node:path'
import { randomUUID } from 'node:crypto'

/**
 * Connector runtime storage (in-process mini-gateway): registry + routines live in
 * `.flowr/connectors.json` / `.flowr/routines.json`; secrets stay in `.flowr/.env`.
 * Connector roles: source (http-json data), action (http-json / telegram send), channel (telegram inbound).
 */

export type ConnectorKind = 'telegram' | 'http-json' | 'cloudflare'

export interface ConnectorRecord {
  id: string
  kind: ConnectorKind
  name: string
  enabled: boolean
  config: {
    /** Telegram: allowed chat ids (empty = deny all, reply with the chat id so the user can allowlist). */
    allow?: string[]
    approvalMode?: 'ask' | 'auto' | 'allowlist' | 'off'
    /** Telegram chat id → Flowr chat id mapping (managed by the runtime). */
    chatMap?: Record<string, string>
    /** http-json source */
    url?: string
    method?: 'GET' | 'POST'
    headers?: Record<string, string>
    /** Optional env key name whose value is sent as Authorization: Bearer <value>. */
    authKey?: string
    ttlMin?: number
    /** Cloudflare connector: account id + Pages project (token lives in .flowr/.env). */
    accountId?: string
    accountName?: string
    project?: string
  }
  createdAt: string
  updatedAt: string
}

export type RoutineTrigger =
  | { type: 'interval'; minutes: number }
  | { type: 'daily'; time: string } // "HH:MM" local time

export type RoutineAction =
  | { type: 'agent_prompt'; prompt: string; chatId?: string; notifyTelegramChatId?: string }
  | { type: 'connector_action'; connectorId: string; action: string; payload?: Record<string, unknown> }

export interface RoutineRecord {
  id: string
  name: string
  enabled: boolean
  trigger: RoutineTrigger
  action: RoutineAction
  lastRunAt?: string
  lastStatus?: 'ok' | 'error'
  lastError?: string
  createdAt: string
  updatedAt: string
}

const CONNECTORS_REL = '.flowr/connectors.json'
const ROUTINES_REL = '.flowr/routines.json'

function readJson<T>(file: string, fallback: T): T {
  try {
    const raw = fs.readFileSync(file, 'utf8')
    const parsed = JSON.parse(raw) as unknown
    return parsed && typeof parsed === 'object' ? (parsed as T) : fallback
  } catch {
    return fallback
  }
}

function writeJson(file: string, data: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8')
}

function newId(prefix: string): string {
  return `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 8)}`
}

export function listConnectors(vaultDir: string): ConnectorRecord[] {
  const data = readJson<{ connectors?: ConnectorRecord[] }>(path.join(vaultDir, CONNECTORS_REL), {})
  return Array.isArray(data.connectors) ? data.connectors : []
}

function saveConnectors(vaultDir: string, list: ConnectorRecord[]): void {
  writeJson(path.join(vaultDir, CONNECTORS_REL), { version: 1, connectors: list })
}

export function upsertConnector(vaultDir: string, input: Partial<ConnectorRecord> & { kind: ConnectorKind; name: string }): ConnectorRecord {
  const list = listConnectors(vaultDir)
  const now = new Date().toISOString()
  const idx = input.id ? list.findIndex((c) => c.id === input.id) : -1
  if (idx >= 0) {
    const next: ConnectorRecord = {
      ...list[idx],
      ...input,
      id: list[idx].id,
      config: { ...list[idx].config, ...(input.config ?? {}) },
      updatedAt: now,
    }
    list[idx] = next
    saveConnectors(vaultDir, list)
    return next
  }
  const rec: ConnectorRecord = {
    id: input.id ?? newId('cn'),
    kind: input.kind,
    name: input.name,
    enabled: input.enabled !== false,
    config: input.config ?? {},
    createdAt: now,
    updatedAt: now,
  }
  list.push(rec)
  saveConnectors(vaultDir, list)
  return rec
}

export function patchConnector(vaultDir: string, id: string, patch: Partial<ConnectorRecord>): ConnectorRecord | null {
  const list = listConnectors(vaultDir)
  const idx = list.findIndex((c) => c.id === id)
  if (idx < 0) return null
  const cur = list[idx]
  const next: ConnectorRecord = {
    ...cur,
    ...patch,
    id: cur.id,
    config: patch.config ? { ...cur.config, ...patch.config } : cur.config,
    updatedAt: new Date().toISOString(),
  }
  list[idx] = next
  saveConnectors(vaultDir, list)
  return next
}

export function removeConnector(vaultDir: string, id: string): boolean {
  const list = listConnectors(vaultDir)
  const next = list.filter((c) => c.id !== id)
  if (next.length === list.length) return false
  saveConnectors(vaultDir, next)
  return true
}

export function listRoutines(vaultDir: string): RoutineRecord[] {
  const data = readJson<{ routines?: RoutineRecord[] }>(path.join(vaultDir, ROUTINES_REL), {})
  return Array.isArray(data.routines) ? data.routines : []
}

function saveRoutines(vaultDir: string, list: RoutineRecord[]): void {
  writeJson(path.join(vaultDir, ROUTINES_REL), { version: 1, routines: list })
}

export function upsertRoutine(
  vaultDir: string,
  input: Partial<RoutineRecord> & { name: string; trigger: RoutineTrigger; action: RoutineAction },
): RoutineRecord {
  const list = listRoutines(vaultDir)
  const now = new Date().toISOString()
  const idx = input.id ? list.findIndex((r) => r.id === input.id) : -1
  if (idx >= 0) {
    const next: RoutineRecord = { ...list[idx], ...input, id: list[idx].id, updatedAt: now }
    list[idx] = next
    saveRoutines(vaultDir, list)
    return next
  }
  const rec: RoutineRecord = {
    id: input.id ?? newId('rt'),
    name: input.name,
    enabled: input.enabled !== false,
    trigger: input.trigger,
    action: input.action,
    createdAt: now,
    updatedAt: now,
  }
  list.push(rec)
  saveRoutines(vaultDir, list)
  return rec
}

export function patchRoutine(vaultDir: string, id: string, patch: Partial<RoutineRecord>): RoutineRecord | null {
  const list = listRoutines(vaultDir)
  const idx = list.findIndex((r) => r.id === id)
  if (idx < 0) return null
  list[idx] = { ...list[idx], ...patch, id, updatedAt: new Date().toISOString() }
  saveRoutines(vaultDir, list)
  return list[idx]
}

export function removeRoutine(vaultDir: string, id: string): boolean {
  const list = listRoutines(vaultDir)
  const next = list.filter((r) => r.id !== id)
  if (next.length === list.length) return false
  saveRoutines(vaultDir, next)
  return true
}

/** Is this routine due now? Pure function so it is easy to unit test. */
export function routineDue(r: RoutineRecord, now: Date): boolean {
  if (!r.enabled) return false
  const last = r.lastRunAt ? new Date(r.lastRunAt).getTime() : 0
  if (r.trigger.type === 'interval') {
    const ms = Math.max(1, r.trigger.minutes) * 60_000
    return !last || now.getTime() - last >= ms - 5_000
  }
  const m = /^(\d{1,2}):(\d{2})$/.exec(r.trigger.time)
  if (!m) return false
  const hh = Number(m[1])
  const mm = Number(m[2])
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0, 0).getTime()
  if (now.getTime() < target) return false
  if (!last) return true
  return last < target
}
