import * as fs from 'node:fs'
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

/** True when `abs` stays inside `root` after resolving symlinks/junctions on the nearest existing ancestor. */
export function realPathInside(root: string, abs: string): boolean {
  const norm = (p: string) => (process.platform === 'win32' ? p.toLowerCase() : p)
  const within = (r: string, t: string) => {
    const rr = norm(path.resolve(r))
    const tt = norm(path.resolve(t))
    if (tt === rr) return true
    const rel = path.relative(rr, tt)
    return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
  }
  try {
    let realRoot: string
    let probe = path.resolve(abs)
    // Walk up to the nearest existing path (the target file may not exist yet).
    while (!fs.existsSync(probe)) {
      const parent = path.dirname(probe)
      if (parent === probe) break
      probe = parent
    }
    try {
      realRoot = fs.realpathSync.native(root)
    } catch {
      realRoot = fs.realpathSync(root)
    }
    const realProbe = fs.existsSync(probe) ? fs.realpathSync.native(probe) : probe
    return within(root, probe) && within(realRoot, realProbe)
  } catch {
    return false
  }
}

/** Normalise a vault-relative path; null when it escapes the vault, targets internal files, or escapes through a symlink. */
export function safeVaultRel(vaultDir: string, input: string, root: string): string | null {
  const raw = input.trim()
  if (!raw || path.isAbsolute(raw) || /^[a-zA-Z]:[\\/]/.test(raw)) return null
  const rel = raw
    .replace(/\\/g, '/')
    .replace(/^\.?\//, '')
    .replace(/^\/+/, '')
    .trim()
  if (!rel || rel === '.' || rel === '..' || rel.startsWith('../') || rel.includes('/../') || rel.endsWith('/..')) return null
  const abs = path.resolve(vaultDir, rel)
  const base = path.resolve(vaultDir)
  if (abs !== base && !abs.startsWith(base + path.sep)) return null
  if (rel === root || rel.startsWith(`${root}/`)) return null
  if (rel === '.git' || rel.startsWith('.git/')) return null
  if (rel.startsWith('.flowr/') || rel === '.flowr') return null
  // 5o.5: block symlink/junction escapes — the resolved target must stay inside the vault.
  if (!realPathInside(vaultDir, abs)) return null
  return rel
}
