import path from 'node:path'

/**
 * Shell approval policy (Slice 5o.1) — pure classification, no I/O.
 *
 * Modes (user's model, default `auto`):
 *   ask        — every command waits for approval (HARD blocks still deny).
 *   auto       — default: SAFE / ordinary commands run; ASK-list commands ask; HARD blocks deny.
 *   allowlist  — only commands whose every segment matches the allowlist run; others ask.
 *   off        — no approval restrictions at all: everything runs (no HARD/ASK/deny checks).
 *
 * Commands are split into segments (`&&`, `||`, `;`, `|`, newline, plus the insides of $(…)
 * and backticks) and EVERY segment is evaluated — a safe first command can never smuggle a
 * dangerous one behind `&&`.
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
  /** Which tier decided: hard = blocked everywhere, ask = risky list, allowlist, mode, safe. */
  tier?: 'hard' | 'ask' | 'allowlist' | 'mode' | 'safe'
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

// ── Segment parsing ─────────────────────────────────────────────────────────

/** Split on && || ; | newline while respecting single/double quotes. */
function splitTopLevel(command: string): string[] {
  const out: string[] = []
  let cur = ''
  let quote: '"' | "'" | null = null
  const flush = () => {
    const t = cur.trim()
    if (t) out.push(t)
    cur = ''
  }
  for (let i = 0; i < command.length; i++) {
    const ch = command[i]
    const next = command[i + 1]
    if (quote) {
      cur += ch
      if (ch === '\\' && quote === '"' && next !== undefined) {
        cur += next
        i++
      } else if (ch === quote) {
        quote = null
      }
      continue
    }
    if (ch === '\\' && next !== undefined) {
      cur += ch + next
      i++
      continue
    }
    // Command substitution: keep $( … ) and `…` opaque at the top level — their contents are
    // split and evaluated separately by extractSubstitutions.
    if (ch === '$' && next === '(') {
      let depth = 1
      cur += '$('
      i += 2
      for (; i < command.length; i++) {
        const c = command[i]
        cur += c
        if (c === '(') depth++
        else if (c === ')') {
          depth--
          if (depth === 0) break
        }
      }
      continue
    }
    if (ch === '`') {
      const end = command.indexOf('`', i + 1)
      if (end > i) {
        cur += command.slice(i, end + 1)
        i = end
        continue
      }
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      cur += ch
      continue
    }
    if ((ch === '&' && next === '&') || (ch === '|' && next === '|')) {
      flush()
      i++
      continue
    }
    if (ch === ';' || ch === '\n' || ch === '\r' || ch === '|') {
      flush()
      if (ch === '\r' && next === '\n') i++
      continue
    }
    // background `&` (not &&) also ends a segment
    if (ch === '&' && next !== '&') {
      flush()
      continue
    }
    cur += ch
  }
  flush()
  return out
}

/** Contents of $( … ) and `…` inside a segment. */
function extractSubstitutions(text: string): string[] {
  const out: string[] = []
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '$' && text[i + 1] === '(') {
      let depth = 1
      let inner = ''
      let j = i + 2
      for (; j < text.length && depth > 0; j++) {
        const c = text[j]
        if (c === '(') depth++
        else if (c === ')') {
          depth--
          if (depth === 0) break
        }
        inner += c
      }
      if (inner.trim()) out.push(inner.trim())
      i = j
    } else if (ch === '`') {
      const end = text.indexOf('`', i + 1)
      if (end > i) {
        const inner = text.slice(i + 1, end).trim()
        if (inner) out.push(inner)
        i = end
      }
    }
  }
  return out
}

/**
 * Every shell segment in a command: top-level `&&`/`||`/`;`/`|`/newline splits plus the
 * commands nested inside $( … ) and backticks (recursively, bounded depth).
 */
export function splitShellSegments(command: string): string[] {
  const out: string[] = []
  const visit = (text: string, depth: number) => {
    if (depth > 4) {
      const t = text.trim()
      if (t) out.push(t)
      return
    }
    for (const seg of splitTopLevel(text)) {
      out.push(seg)
      for (const inner of extractSubstitutions(seg)) visit(inner, depth + 1)
    }
  }
  visit(command, 0)
  // De-duplicate identical segments but keep order.
  return [...new Set(out)]
}

// ── Tiers ───────────────────────────────────────────────────────────────────

export interface ShellRule {
  id: string
  label: string
  test: (segment: string) => boolean
}

/**
 * HARD — blocked in ask / auto / allowlist (machine-harming or irreversible). Off runs them
 * because the user asked for "no restrictions at all" in that mode.
 * Cross-platform: POSIX shells + Windows cmd/PowerShell.
 */
export const HARD_RULES: ShellRule[] = [
  {
    id: 'rm-rf-root',
    label: 'rm -rf /',
    test: (c) =>
      /\brm\s+(?:-[a-z]*[rf][a-z]*\s+)+[^\s]*-[a-z]*[rf]/i.test(c) ||
      /\brm\s+(?:-[a-z]*r[a-z]*\s+)?-[a-z]*f[a-z]*\s+(?:\/(?:\s|$|\*)|\/\*|~\/?(?:\s|$)|\$HOME\/?(?:\s|$)|\/c(?:\s|\/|$))/i.test(c) ||
      /\brm\s+-[a-z]*f[a-z]*\s+-[a-z]*r[a-z]*\s+(?:\/(?:\s|$|\*)|\/\*|~\/?(?:\s|$)|\$HOME\/?(?:\s|$)|\/c(?:\s|\/|$))/i.test(c),
  },
  {
    id: 'win-recursive-root-delete',
    label: 'recursive delete of a drive root',
    test: (c) =>
      /\b(?:del|erase)\b[^\n]*\/[sq]\b[^\n]*(?:[a-z]:\\?(?:\*|$|\s)|%systemroot%)/i.test(c) ||
      /\b(?:rd|rmdir)\b[^\n]*\/s[^\n]*(?:[a-z]:\\?(?:\s|$|\*)|%systemroot%)/i.test(c) ||
      /\bremove-item\b[^\n]*-recurse[^\n]*(?:-force[^\n]*)?(?:[a-z]:\\(?:\s|$|\*)|%systemroot%)/i.test(c),
  },
  { id: 'format', label: 'format', test: (c) => /^(?:format|format\.com|format\.exe)\b/i.test(c) },
  { id: 'mkfs', label: 'mkfs', test: (c) => /\bmkfs(?:\.[a-z0-9]+)?\b/i.test(c) },
  { id: 'diskpart', label: 'diskpart / fdisk', test: (c) => /^(?:diskpart|fdisk|sfdisk|gparted)\b/i.test(c) },
  { id: 'dd-device', label: 'dd writing to a device', test: (c) => /\bdd\b[^\n]*\bof=\/dev\/(?!null\b)/i.test(c) },
  { id: 'shutdown', label: 'shutdown / reboot', test: (c) => /^(?:shutdown|reboot|poweroff|halt|restart-computer|stop-computer)\b/i.test(c) },
  {
    id: 'elevation',
    label: 'sudo / runas',
    test: (c) =>
      /^(?:sudo|doas|runas|su)\b/i.test(c) ||
      /\bstart-process\b[^\n]*-verb\s+runas/i.test(c),
  },
  {
    id: 'pipe-to-shell',
    label: 'download piped into a shell',
    test: (c) =>
      /\b(?:curl|wget|iwr|invoke-webrequest|invoke-restmethod|fetch)\b[^\n]*\|[^\n]*(?:sh|bash|zsh|dash|ksh|fish|pwsh|powershell|iex|invoke-expression)(?:\.exe)?\b/i.test(c) ||
      /\|\s*(?:sh|bash|zsh|dash|pwsh|powershell)(?:\.exe)?\b/i.test(c) ||
      /\bbase64\b[^\n]*(?:-d|--decode)[^\n]*\|[^\n]*(?:sh|bash|zsh|pwsh|powershell|iex|invoke-expression)\b/i.test(c) ||
      /\b(?:iex|invoke-expression)\b[^\n]*(?:downloadstring|downloadfile|net\.webclient|invoke-webrequest|iwr\b)/i.test(c),
  },
  {
    id: 'git-push-force',
    label: 'git push --force',
    test: (c) => /\bgit\s+push\b[^\n]*(?:\s--force\b|\s-f\b)/i.test(c) && !/--force-with-lease/i.test(c),
  },
  { id: 'fork-bomb', label: 'fork bomb', test: (c) => /:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/.test(c) },
  { id: 'system-records', label: 'boot / recovery records', test: (c) => /^(?:bcdedit|vssadmin\s+delete\s+shadows|wbadmin\s+delete)\b/i.test(c) },
  { id: 'permission-nuke', label: 'chmod/chown 777 on /', test: (c) => /\b(?:chmod|chown)\b[^\n]*\b(?:777|a\+rwx)\b[^\n]*\s\/(?:\s|$)/i.test(c) },
  { id: 'windows-takeover', label: 'takeown / icacls root', test: (c) => /^(?:takeown|icacls)\b[^\n]*(?:[a-z]:\\(?:\s|$)|%systemroot%)/i.test(c) },
  { id: 'registry-machine', label: 'machine registry delete', test: (c) => /\breg\s+delete\s+(?:hklm|hkcr|hkcu\\software\\microsoft\\windows)/i.test(c) },
  { id: 'cipher-wipe', label: 'disk wipe', test: (c) => /\bcipher\s+\/w/i.test(c) || /\bshred\b[^\n]*\/dev\//i.test(c) },
]

/** Exported alias kept for older imports/tests. */
export const BUILTIN_DENY_RULES = HARD_RULES

/**
 * ASK — risky but sometimes legitimate: ask for approval in `auto` and `allowlist` modes
 * (in `ask` everything asks anyway). Evaluated per segment after HARD.
 */
export const ASK_RULES: ShellRule[] = [
  { id: 'git-reset-hard', label: 'git reset --hard', test: (c) => /\bgit\s+reset\b[^\n]*--hard\b/i.test(c) },
  { id: 'git-clean-force', label: 'git clean -f', test: (c) => /\bgit\s+clean\b[^\n]*(?:\s-[a-z]*f|--force)/i.test(c) },
  { id: 'git-restore-discard', label: 'git checkout -- .', test: (c) => /\bgit\s+(?:checkout|restore)\b[^\n]*(?:\s--\s|\s\.(?:\s|$))/.test(c) },
  {
    id: 'global-install',
    label: 'global package install',
    test: (c) =>
      /\b(?:npm|pnpm|bun)\s+(?:install|i|add)\b[^\n]*(?:\s-g\b|\s--global\b)/i.test(c) ||
      /\byarn\s+global\s+add\b/i.test(c) ||
      /\bpipx?\s+install\b[^\n]*\s--user\b/i.test(c) ||
      /\b(?:gem|go)\s+install\b/i.test(c) ||
      /\bcargo\s+install\b/i.test(c) ||
      /^(?:apt|apt-get|dnf|yum|pacman|zypper|brew|choco|winget|scoop)\s+(?:install|add|-s|upgrade)\b/i.test(c),
  },
  {
    id: 'recursive-delete',
    label: 'recursive delete',
    test: (c) => /\brm\b/.test(c) && /(?:^|\s)(?:-[a-zA-Z]*r[a-zA-Z]*|--recursive)(?:\s|$)/.test(c),
  },
  { id: 'win-recursive-delete', label: 'recursive delete', test: (c) => /^(?:rd|rmdir|del|erase)\b[^\n]*\/s\b/i.test(c) || /^remove-item\b[^\n]*-recurse/i.test(c) },
  { id: 'perm-change-recursive', label: 'recursive chmod/chown', test: (c) => /\b(?:chmod|chown)\b[^\n]*\s(?:-R|--recursive)\b/i.test(c) },
  { id: 'git-force-with-lease', label: 'git push --force-with-lease', test: (c) => /\bgit\s+push\b[^\n]*--force-with-lease\b/i.test(c) },
  { id: 'docker-prune', label: 'docker prune / force remove', test: (c) => /\bdocker\s+(?:system\s+prune|volume\s+rm|rm\s+-f)\b/i.test(c) },
  { id: 'env-persist', label: 'persistent env change', test: (c) => /^(?:setx|export\s+\w+=.*>>)/i.test(c) },
]

/** Programs/commands that are safe enough to run silently in `auto` without a guardian. */
export const SAFE_RULES: Array<{ id: string; test: (segment: string) => boolean }> = [
  { id: 'inspect', test: (c) => /^(?:ls|dir|pwd|cd|echo|cat|type|head|tail|wc|find|rg|grep|tree|stat|file|which|where|env|printenv|whoami|hostname|date|uname|systeminfo|tasklist|ps|df|du)\b/i.test(c) },
  { id: 'git-read', test: (c) => /^git\s+(?:status|log|diff|show|branch|remote|rev-parse|describe|tag|blame|config\s+--get|stash\s+list|fetch|pull)\b/i.test(c) },
  { id: 'node-dev', test: (c) => /^(?:npm\s+(?:run|test|ls|list|view|outdated|audit)|pnpm\s+(?:run|test|list)|yarn\s+(?:run|test|list)|npx\s+(?:tsc|vitest|eslint|prettier)|node\b|python3?\b|vitest\b|tsc\b|eslint\b|prettier\b)\b/i.test(c) },
]

function firstMatch(rules: ShellRule[], segments: string[]): ShellRule | null {
  for (const seg of segments) {
    for (const r of rules) {
      if (r.test(seg)) return r
    }
  }
  return null
}

/** First "program token" for allowlist checks (`git status` → `git`, quoted path kept whole-ish). */
export function programToken(command: string): string {
  const m = norm(command).match(/^(?:"([^"]+)"|'([^']+)'|(\S+))/)
  const raw = m?.[1] ?? m?.[2] ?? m?.[3] ?? ''
  const parts = raw.split(/[\\/]/)
  return (parts[parts.length - 1] || raw).toLowerCase()
}

const VAULT_MUTATION_PROGRAMS = new Set([
  'rm', 'rmdir', 'unlink', 'shred', 'truncate', 'del', 'erase', 'rd', 'mv', 'move', 'ren', 'rename',
  'remove-item', 'ri', 'move-item', 'rename-item', 'clear-content',
])

/**
 * Shell `run_command` must never be a back door for deleting or moving vault items — those go
 * through the delete_vault_items confirmation card. Returns a short reason when blocked.
 * Checked per segment (including substitution innards).
 */
export function vaultMutationCommandReason(command: string): string | null {
  for (const seg of splitShellSegments(command)) {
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
      /\b(?:rm|rmdir|unlink|del|erase|remove-item|move-items?)\b/i.test(seg)
    ) {
      return 'a shell invoked with a delete command'
    }
  }
  return null
}

/** Heuristic: does this segment write to an absolute path outside the vault/trusted roots? */
function writesOutsideVault(segment: string, vaultDir?: string, trustedRoots: string[] = []): boolean {
  const roots = [vaultDir, ...trustedRoots]
    .filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
    .map((r) => path.resolve(r).toLowerCase())
  const isAbs = (p: string) => /^(?:\/|[a-zA-Z]:[\\/]|~[\\/]?)/.test(p)
  const outside = (p: string) => {
    if (!isAbs(p)) return false
    if (!roots.length) return true
    const abs = p.startsWith('~') ? p : path.resolve(p).toLowerCase()
    return !roots.some((root) => abs === root || abs.startsWith(root + path.sep))
  }
  // redirections: > /etc/x, >> C:\Windows\x (ignore >/dev/null, 2>&1)
  for (const m of segment.matchAll(/(?:^|\s)\d?>>?\s*([^\s|&;]+)/g)) {
    const target = m[1].replace(/^["']|["']$/g, '')
    if (target.startsWith('/dev/null') || target.startsWith('&')) continue
    if (outside(target)) return true
  }
  // tee / cp / copy / mv / move / install / robocopy destinations
  const tok = segment.trim().split(/\s+/)
  const prog = (tok[0] ?? '').replace(/^["']|["']$/g, '').split(/[\\/]/).pop()?.toLowerCase() ?? ''
  if (prog === 'tee' || prog === 'touch' || prog === 'mkdir' || prog === 'md') {
    return tok.slice(1).some((t) => outside(t.replace(/^["']|["']$/g, '')))
  }
  if (['cp', 'copy', 'mv', 'move', 'install', 'robocopy', 'xcopy', 'curl', 'wget', 'invoke-webrequest', 'iwr'].includes(prog)) {
    const args = tok.slice(1).map((t) => t.replace(/^["']|["']$/g, ''))
    // last non-flag token is the destination for cp/mv/copy/move/robocopy; -o for curl/wget
    const oIdx = args.findIndex((a) => a === '-o' || a === '-O' || a === '--output' || a === '-outfile')
    if (oIdx >= 0 && args[oIdx + 1] && outside(args[oIdx + 1])) return true
    if (prog !== 'curl' && prog !== 'wget' && prog !== 'iwr' && prog !== 'invoke-webrequest') {
      const dest = args.filter((a) => !a.startsWith('-')).pop()
      if (dest && outside(dest)) return true
    }
    if (prog === 'robocopy' || prog === 'xcopy') {
      const abs = args.find((a) => outside(a))
      if (abs) return true
    }
  }
  return false
}

/**
 * Classify one command against the policy. Every segment (including command substitutions)
 * is evaluated: HARD anywhere → deny, ASK-list anywhere → ask, then mode rules apply.
 */
export function classifyCommand(
  command: string,
  policy: ShellPolicy,
  vaultDir?: string,
  trustedRoots: string[] = [],
): ShellClassification {
  const cmd = norm(command)
  const prefix = commandPrefix(cmd)
  if (!cmd) return { decision: 'deny', reason: 'Empty command.', prefix, tier: 'hard' }

  // Approvals off: the agent runs everything — no approval restrictions at all.
  if (policy.mode === 'off') {
    return { decision: 'allow', reason: 'Approvals off — runs without asking.', prefix, tier: 'mode' }
  }

  const segments = splitShellSegments(cmd)

  // 1) HARD — blocked in ask / auto / allowlist.
  // HARD rules look at the whole command too (e.g. a download piped into `sh` spans segments).
  const hard = firstMatch(HARD_RULES, [cmd, ...segments])
  if (hard) return { decision: 'deny', reason: `Blocked for safety (${hard.label}).`, prefix, tier: 'hard' }

  // 2) user deny prefixes — per segment (and on the whole command).
  const denies = (policy.deny ?? []).map((d) => norm(d)).filter(Boolean)
  for (const seg of [cmd, ...segments]) {
    for (const d of denies) {
      if (matchesPrefix(seg, d)) return { decision: 'deny', reason: `Matches deny list ("${d}").`, prefix, tier: 'hard' }
    }
  }

  // 3) ASK-list — risky commands always require approval (except in off, handled above).
  const ask = firstMatch(ASK_RULES, segments)
  if (ask) return { decision: 'ask', reason: `Needs approval (${ask.label}).`, prefix, tier: 'ask' }

  // 4) writes outside the vault (and Code project roots) → ask in auto / allowlist (ask mode asks anyway).
  for (const seg of segments) {
    if (writesOutsideVault(seg, vaultDir, trustedRoots)) {
      return { decision: 'ask', reason: 'Writes outside the vault — approval needed.', prefix, tier: 'ask' }
    }
  }

  if (policy.mode === 'ask') {
    return { decision: 'ask', reason: 'Ask mode — approval needed before running.', prefix, tier: 'mode' }
  }

  if (policy.mode === 'allowlist') {
    const allow = (policy.allow ?? []).map((a) => norm(a).toLowerCase()).filter(Boolean)
    const blockedSeg = segments.find((seg) => {
      const prog = programToken(seg)
      return !allow.some((entry) => entry === prog || matchesPrefix(seg, entry))
    })
    if (!blockedSeg) return { decision: 'allow', reason: 'Allowed by shell allowlist.', prefix, tier: 'allowlist' }
    return { decision: 'ask', reason: `Not in the shell allowlist ("${blockedSeg.slice(0, 60)}") — approval needed.`, prefix, tier: 'allowlist' }
  }

  // auto (default): ordinary commands run; SAFE list is recognised so guardians/logs can tell.
  const safe = segments.every((seg) => SAFE_RULES.some((r) => r.test(seg)))
  return {
    decision: 'allow',
    reason: safe ? 'Auto mode — safe command.' : 'Auto mode — no approval needed.',
    prefix,
    tier: safe ? 'safe' : 'mode',
  }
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

/** Normalise the `shell` section from flowr.yaml (missing keys fall back to defaults; auto default). */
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
