import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { getVault } from '@/lib/vault/service'
import { readReliabilityState } from '@/lib/vault/reliabilityState'
import { checkVaultHealth } from '@/lib/health'
import { listRecoveredTurns } from '@/lib/agent/turnJournal'
import { readEnv } from '@/lib/vault/env'
import { listBackups } from '@/lib/vault/backups'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function redact(text: string): string {
  return text
    .replace(/\b(sk|pk|rk)-[A-Za-z0-9_-]{8,}\b/g, '[redacted-key]')
    .replace(/\b(tvly|tvly-[A-Za-z0-9_-]+|fc-[A-Za-z0-9_-]+)\b/g, '[redacted-key]')
    .replace(/(api[_-]?key["'\s:=]+)([^\s"',}]{6,})/gi, '$1[redacted]')
    .replace(/(authorization["'\s:=]+bearer\s+)([^\s"',}]+)/gi, '$1[redacted]')
    .slice(0, 4000)
}

function readPackageVersion(): string {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8')) as { version?: string }
    return typeof pkg.version === 'string' ? pkg.version : 'unknown'
  } catch {
    return 'unknown'
  }
}

function tailLog(vaultDir: string, rel: string, lines = 20): string[] {
  try {
    const raw = fs.readFileSync(path.join(vaultDir, rel), 'utf8').trim().split('\n')
    return raw.slice(-lines).map((l) => redact(l))
  } catch {
    return []
  }
}

/**
 * GET /api/vault/diagnostics — redacted report for bug reports (Slice 5d.5).
 * Never includes env values, API keys or full user paths (vault shown by folder name only).
 */
export async function GET(): Promise<Response> {
  try {
    const svc = await getVault()
    const base = {
      generatedAt: new Date().toISOString(),
      appVersion: readPackageVersion(),
      platform: process.platform,
      arch: process.arch,
      node: process.version,
      electron: process.env.FLOWR_DESKTOP === '1' ? 'desktop' : 'web',
    }
    if (!svc) {
      return new Response(JSON.stringify({ ...base, vaultOpen: false }, null, 2), {
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': 'attachment; filename="flowr-diagnostics.json"',
        },
      })
    }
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
    const report = {
      ...base,
      vaultOpen: true,
      vaultName: path.basename(vaultDir),
      health,
      reliability: readReliabilityState(vaultDir),
      config: cfgSummary,
      envKeys: Object.keys(readEnv(vaultDir)).sort(),
      interruptedTurns: listRecoveredTurns(vaultDir).length,
      backups: { count: backups.length, latest: backups.slice(0, 5).map((b) => ({ category: b.category, target: b.target, bytes: b.bytes, modifiedAt: b.modifiedAt })) },
      logs: {
        shellTail: tailLog(vaultDir, '.flowr/logs/shell.log'),
        memoryTail: tailLog(vaultDir, '.flowr/logs/memory.jsonl', 10),
      },
      host: { platform: os.platform(), release: os.release() },
    }
    return new Response(JSON.stringify(report, null, 2), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': 'attachment; filename="flowr-diagnostics.json"',
      },
    })
  } catch (err) {
    return new Response(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }), {
      status: 500,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    })
  }
}
