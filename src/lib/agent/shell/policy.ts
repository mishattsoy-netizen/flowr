import path from 'node:path'

/**
 * Shell approval policy (Slice 5b.1) — pure classification, no I/O.
 * docs/hermes-parity.md §2a.
 */

export type ShellMode = 'ask' | 'allowlist' | 'auto' | 'off'

export interface ShellPolicy {
  mode: ShellMode
  allow: string[]
  deny: string[]
  timeout_s: number
}

export const DEFAULT_SHELL_POLICY: ShellPolicy = {
  mode: 'auto',
  allow: [],
  deny: [],
  timeout_s: 60,
}

export type ShellDecision = 'allow' | 'ask' | 'deny'

export interface ShellClassification {
  decision: ShellDecision
  reason: string
  /** First two tokens of the command, e.g. "git status" — what "Always allow" stores. */
  prefix: string
}

/** Collapse whitespace + trim; used for every comparison. */
function norm(s: string): string {
  return s.trim().replace(/\s+/g, ' ')
}

/** True when `command` is exactly `prefix` or continues after a word boundary. */
export function matchesPrefix(command: string, prefix: string): boolean {
  const c = norm(command).toLowerCase()
  const p = norm(prefix).toLowerCase()
  if (!p) return false
  return c === p || c.startsWith(`${p} `)
}

/** First two whitespace-separated tokens (the reversible unit for "Always allow"). */
export function commandPrefix(command: string): string {
  const tokens = norm(command).split(' ').filter(Boolean)
  return tokens.slice(0, 2).join(' ')
}

/**
 * Dangerous command shapes that are denied in EVERY mode (deny always wins,
 * even over `auto` and the allowlist). Kept deliberately narrow + explainable.
 */
export const BUILTIN_DENY_RULES: Array<{ id: string; label: string; test: (cmd: string) => boolean }> = [
  {
    id: 'rm-rf-root',
    label: 'rm -rf /',
    test: (c) => /\brm\s+(?:-[a-z]*r[a-z]*\s+)?-[a-z]*f[a-z]*\s+(?:\/(?:\s|$|\*)|\/\*|~\/?\s*$)/i.test(c) || /\brm\s+-[a-z]*f[a-z]*\s+-[a-z]*r[a-z]*\s+(?:\/(?:\s|$|\*)|\/\*)/i.test(c),
  },
  { id: 'format', label: 'format', test: (c) => /^(?:format|format\.com|format\.exe)\b/i.test(c) },
  { id: 'mkfs', label: 'mkfs', test: (c) => /\bmkfs(?:\.[a-z0-9]+)?\b/i.test(c) },
  { id: 'shutdown', label: 'shutdown', test: (c) => /^(?:shutdown|reboot|poweroff|halt)\b/i.test(c) },
  { id: 'elevation', label: 'sudo / runas', test: (c) => /^(?:sudo|doas|runas|su)\b/i.test(c) },
  {
    id: 'pipe-to-shell',
    label: 'curl … | sh',
    test: (c) =>
      /\b(?:curl|wget|iwr|invoke-webrequest|invoke-restmethod|fetch)\b[^\n]*\|\s*(?:sh|bash|zsh|dash|ksh|fish|pwsh|powershell)(?:\.exe)?\b/i.test(c) ||
      /\|\s*(?:sh|bash|zsh|dash|pwsh|powershell)(?:\.exe)?\b/i.test(c),
  },
  {
    id: 'git-push-force',
    label: 'git push --force',
    test: (c) => /\bgit\s+push\b[^\n]*(?:\s--force(?:-with-lease)?\b|\s-f\b)/i.test(c),
  },
  {
    id: 'git-reset-hard-root',
    label: 'rm -rf /',
    test: (c) => /\brm\s+-[a-z]*r[a-z]*f[a-z]*\s+\/(?!\/)/i.test(c) && !/\brm\s+-[a-z]*r[a-z]*f[a-z]*\s+\/c\//i.test(c) && /(?:^|\s)\/(?:\s|$)/.test(c),
  },
]

function builtinDeny(command: string): { label: string; id: string } | null {
  for (const r of BUILTIN_DENY_RULES) {
    if (r.test(command)) return { label: r.label, id: r.id }
  }
  return null
}

/** First "program token" for allowlist checks (`git status` → `git`, quoted path kept whole-ish). */
export function programToken(command: string): string {
  const m = norm(command).match(/^(?:"([^"]+)"|'([^']+)'|(\S+))/)
  const raw = m?.[1] ?? m?.[2] ?? m?.[3] ?? ''
  // basename so /usr/bin/git matches an allow entry of "git" (Windows + POSIX separators)
  const parts = raw.split(/[\\/]/)
  return (parts[parts.length - 1] || raw).toLowerCase()
}

const VAULT_MUTATION_PROGRAMS = new Set([
  'rm',
  'rmdir',
  'unlink',
  'shred',
  'truncate',
  'del',
  'erase',
  'rd',
  'mv',
  'move',
  'ren',
  'rename',
  'remove-item',
  'ri',
  'move-item',
  'rename-item',
  'clear-content',
])

/**
 * Shell `run_command` must never be a back door for deleting or moving vault items — those go
 * through the delete_vault_items confirmation card. Returns a short reason when blocked.
 */
export function vaultMutationCommandReason(command: string): string | null {
  const segments = command
    .split(/&&|\|\||[;|\n]/)
    .map((s) => s.trim())
    .filter(Boolean)
  for (const seg of segments) {
    const prog = programToken(seg)
    if (VAULT_MUTATION_PROGRAMS.has(prog)) return `\`${prog}\` can delete or move files`
    if (prog === 'git') {
      const action = norm(seg).split(' ')[1]?.toLowerCase()
      if (action === 'rm' || action === 'mv' || action === 'clean') return `\`git ${action}\` can delete files`
    }
    if (/\bfind\b[^\n]*-delete\b/i.test(seg)) return '`find -delete` deletes files'
    if (prog === 'xargs' && /\b(?:rm|rmdir|unlink|del|erase|remove-item)\b/i.test(seg)) return '`xargs` with a delete command'
    if (
      /^(?:sh|bash|zsh|cmd|powershell|pwsh)(?:\.exe)?$/i.test(prog) &&
      /\b(?:rm|rmdir|unlink|del|erase|remove-item|move-items?|remove-item)\b/i.test(seg)
    ) {
      return 'a shell invoked with a delete command'
    }
  }
  return null
}

/**
 * Classify one command against the policy.
 * Order: user deny prefixes + builtin dangerous rules → allow; `auto` → allow;
 * `allowlist` → allow when the program (or a longer allow prefix) matches, else ask;
 * `ask` → ask.
 */
export function classifyCommand(command: string, policy: ShellPolicy): ShellClassification {
  const cmd = norm(command)
  const prefix = commandPrefix(cmd)

  if (!cmd) return { decision: 'deny', reason: 'Empty command.', prefix }

  // Approvals off: the agent runs everything, including commands the other modes block for safety.
  if (policy.mode === 'off') return { decision: 'allow', reason: 'Approvals off — runs without asking.', prefix }

  const builtin = builtinDeny(cmd)
  if (builtin) return { decision: 'deny', reason: `Blocked for safety (${builtin.label}).`, prefix }

  for (const d of policy.deny ?? []) {
    if (matchesPrefix(cmd, d)) return { decision: 'deny', reason: `Matches deny list ("${norm(d)}").`, prefix }
  }

  if (policy.mode === 'auto') return { decision: 'allow', reason: 'Auto mode — no approval needed.', prefix }

  if (policy.mode === 'allowlist') {
    const prog = programToken(cmd)
    const allow = (policy.allow ?? []).map((a) => norm(a).toLowerCase()).filter(Boolean)
    const allowed = allow.some((entry) => entry === prog || matchesPrefix(cmd, entry))
    if (allowed) return { decision: 'allow', reason: 'Allowed by shell allowlist.', prefix }
    return { decision: 'ask', reason: 'Not in the shell allowlist — approval needed.', prefix }
  }

  return { decision: 'ask', reason: 'Ask mode — approval needed before running.', prefix }
}

export type ResolvedWorkdir = { ok: true; dir: string } | { ok: false; error: string }

/**
 * Resolve `workdir` against the vault root and require it to stay inside the vault.
 * Pure path check (no symlink resolution) — the tool additionally verifies the real
 * path on disk before spawning.
 */
export function resolveWorkdir(vaultDir: string, workdir?: string | null): ResolvedWorkdir {
  const root = path.resolve(vaultDir)
  const w = typeof workdir === 'string' ? workdir.trim() : ''
  if (!w || w === '.') return { ok: true, dir: root }
  if (w.includes('\0')) return { ok: false, error: 'Invalid workdir.' }
  const dir = path.resolve(root, w)
  const rel = path.relative(root, dir)
  if (rel === '') return { ok: true, dir: root }
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return { ok: false, error: 'workdir must stay inside the vault.' }
  }
  return { ok: true, dir }
}

/** Normalise the `shell` section from flowr.yaml (missing keys fall back to defaults). */
export function shellPolicyFromConfig(section: Partial<ShellPolicy> | undefined | null): ShellPolicy {
  const rawMode = section?.mode
  const mode: ShellMode = rawMode === 'allowlist' || rawMode === 'auto' || rawMode === 'ask' || rawMode === 'off' ? rawMode : 'auto'
  const sanitize = (list: unknown): string[] =>
    Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string').map(norm).filter(Boolean) : []
  const t = typeof section?.timeout_s === 'number' && Number.isFinite(section.timeout_s) ? section.timeout_s : 60
  return {
    mode,
    allow: [...new Set(sanitize(section?.allow).map((s) => s.toLowerCase()))],
    deny: [...new Set(sanitize(section?.deny))],
    timeout_s: Math.min(600, Math.max(1, Math.round(t))),
  }
}
