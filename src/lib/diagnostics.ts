import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import type { VaultService } from '@/lib/vault/service'
import { readReliabilityState } from '@/lib/vault/reliabilityState'
import { checkVaultHealth } from '@/lib/health'
import { listRecoveredTurns } from '@/lib/agent/turnJournal'
import { readEnv } from '@/lib/vault/env'
import { listBackups } from '@/lib/vault/backups'

/** Redact secrets from log lines before they reach a report or the agent. */
export function redactDiagnostic(text: string): string {
  return text
    .replace(/\b(sk|pk|rk)-[A-Za-z0-9_-]{8,}\b/g, '[redacted-key]')
    .replace(/\b(tvly|tvly-[A-Za-z0-9_-]+|fc-[A-Za-z0-9_-]+)\b/g, '[redacted-key]')
    .replace(/(api[_-]?key["'\s:=]+)([^\s"',}]{6,})/gi, '$1[redacted]')
    .replace(/(authorization["'\s:=]+bearer\s+)([^\s"',}]+)/gi, '$1[redacted]')
    .slice(0, 4000)
}

export function readPackageVersion(): string {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8')) as { version?: string }
    return typeof pkg.version === 'string' ? pkg.version : 'unknown'
  } catch {
    return 'unknown'
  }
}

export function tailVaultLog(vaultDir: string, rel: string, lines = 20): string[] {
  try {
    const raw = fs.readFileSync(path.join(vaultDir, rel), 'utf8').trim().split('\n')
    return raw.slice(-lines).map((l) => redactDiagnostic(l))
  } catch {
    return []
  }
}

export interface DiagnosticsReport {
  generatedAt: string
  appVersion: string
  platform: string
  arch: string
  node: string
  electron: 'desktop' | 'web'
  vaultOpen: boolean
  [key: string]: unknown
}

/**
 * Redacted diagnostics report for bug reports (Slice 5d.5) — shared by the
 * /api/vault/diagnostics download and the agent's flowr_health tool.
 * Never includes env values, API keys or full user paths (vault shown by folder name only).
 */
export async function buildDiagnostics(svc: VaultService | null): Promise<DiagnosticsReport> {
  const base = {
    generatedAt: new Date().toISOString(),
    appVersion: readPackageVersion(),
    platform: process.platform,
    arch: process.arch,
    node: process.version,
    electron: (process.env.FLOWR_DESKTOP === '1' ? 'desktop' : 'web') as 'desktop' | 'web',
  }
  if (!svc) return { ...base, vaultOpen: false }

  const { vaultDir, repo } = svc
  const health = await checkVaultHealth(svc, { probeProvider: false })
  let cfgSummary: Record<string, unknown> | null = null
  try {
    const cfg = await repo.getConfig()
    cfgSummary = {
      provider: cfg.model.provider,
      model: cfg.model.model,
      effort: cfg.model.effort ?? null,
      thinking: cfg.model.thinking ?? null,
      agentPreset: cfg.agent.preset,
      memorySaving: cfg.memory.saving,
      webBackend: cfg.web.extract_backend,
      shellPolicy: cfg.shell.mode,
    }
  } catch {
    cfgSummary = null
  }
  const backups = await listBackups(vaultDir)
  return {
    ...base,
    vaultOpen: true,
    vaultName: path.basename(vaultDir),
    health,
    reliability: readReliabilityState(vaultDir),
    config: cfgSummary,
    envKeys: Object.keys(readEnv(vaultDir)).sort(),
    interruptedTurns: listRecoveredTurns(vaultDir).length,
    backups: {
      count: backups.length,
      latest: backups.slice(0, 5).map((b) => ({ category: b.category, target: b.target, bytes: b.bytes, modifiedAt: b.modifiedAt })),
    },
    logs: {
      shellTail: tailVaultLog(vaultDir, '.flowr/logs/shell.log'),
      memoryTail: tailVaultLog(vaultDir, '.flowr/logs/memory.jsonl', 10),
    },
    host: { platform: os.platform(), release: os.release() },
  }
}
