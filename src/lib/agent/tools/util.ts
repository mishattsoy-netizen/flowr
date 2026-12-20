import * as path from 'node:path'

/** Small helpers shared by the built-in vault tools. */

/** Tools signal failure by returning this JSON string (the loop flags it as ok:false). */
export function errorResult(message: string): string {
  return JSON.stringify({ error: message })
}

export function str(args: Record<string, unknown>, key: string): string | undefined {
  const v = args[key]
  return typeof v === 'string' && v.trim() ? v.trim() : undefined
}

export function num(args: Record<string, unknown>, key: string): number | undefined {
  const v = args[key]
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined
}

export function bool(args: Record<string, unknown>, key: string): boolean | undefined {
  const v = args[key]
  return typeof v === 'boolean' ? v : undefined
}

export function strArray(args: Record<string, unknown>, key: string): string[] | undefined {
  const v = args[key]
  if (!Array.isArray(v)) return undefined
  const out = v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim())
  return out.length ? out : undefined
}

/** Accepts an explicit null/empty to clear a nullable field; undefined = leave alone. */
export function nullableStr(args: Record<string, unknown>, key: string): string | null | undefined {
  if (!(key in args)) return undefined
  const v = args[key]
  if (v === null || v === '') return null
  return typeof v === 'string' ? v.trim() : undefined
}

/** Normalise a vault-relative path; null when it escapes the vault or targets internal files. */
export function safeVaultRel(vaultDir: string, input: string, root: string): string | null {
  const rel = input
    .replace(/\\/g, '/')
    .replace(/^\.?\//, '')
    .replace(/^\/+/, '')
    .trim()
  if (!rel) return null
  const abs = path.resolve(vaultDir, rel)
  const base = path.resolve(vaultDir)
  if (abs !== base && !abs.startsWith(base + path.sep)) return null
  if (rel === root || rel.startsWith(`${root}/`)) return null
  if (rel === '.git' || rel.startsWith('.git/')) return null
  return rel
}
