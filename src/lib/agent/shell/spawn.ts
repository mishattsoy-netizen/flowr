import { spawn, type ChildProcess } from 'node:child_process'

/**
 * One deterministic shell per OS.
 * Windows: PowerShell for every command (single- and multi-line) — no silent cmd/PowerShell switch.
 * POSIX: /bin/sh -c.
 */
export type ShellKind = 'powershell' | 'posix'

export function shellKind(platform: NodeJS.Platform = process.platform): ShellKind {
  return platform === 'win32' ? 'powershell' : 'posix'
}

export function shellIdentity(platform: NodeJS.Platform = process.platform): string {
  return shellKind(platform) === 'powershell'
    ? 'Windows PowerShell (powershell.exe -NoProfile -NonInteractive -Command)'
    : 'POSIX sh (/bin/sh -c)'
}

/** Short prompt section describing the real shell and its syntax rules. */
export function shellContractText(platform: NodeJS.Platform = process.platform): string {
  if (shellKind(platform) === 'powershell') {
    return [
      `Shell: ${shellIdentity(platform)}.`,
      '- Every run_command executes in PowerShell (single-line and multi-line alike). Use PowerShell syntax: `;` to chain, `$LASTEXITCODE` for exit codes, `$env:NAME` for env vars, `Get-ChildItem`/`Get-Content`/`Select-String` when you must use shell.',
      '- Do NOT use cmd.exe or bash idioms: `&&`, `||`, `dir /b`, `2>nul`, `%VAR%`, `type file`, `copy` are not PowerShell. Prefer dedicated file tools (read_file, search_files, edit_file, write_file, list_files) for reading, searching and editing files.',
      '- Pass native Windows paths (e.g. `C:\\Users\\name\\project`) to native programs; quote paths containing spaces.',
    ].join('\n')
  }
  return [
    `Shell: ${shellIdentity(platform)}.`,
    '- Every run_command executes in POSIX sh. Use `;` or `&&` to chain, `$VAR` for env vars, and quote paths containing spaces. Newlines are preserved.',
    '- Prefer dedicated file tools (read_file, search_files, edit_file, write_file, list_files) for reading, searching and editing files.',
  ].join('\n')
}

export function spawnShellChild(
  command: string,
  opts: { cwd: string; env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform; windowsHide?: boolean },
): ChildProcess {
  const platform = opts.platform ?? process.platform
  const env = opts.env ?? process.env
  const windowsHide = opts.windowsHide ?? true
  if (shellKind(platform) === 'powershell') {
    // Propagate the real exit code of the last native command (PowerShell -Command otherwise
    // collapses native non-zero exits to 1). An explicit `exit N` in the script still wins.
    const script = `${command}\nif ($null -ne $LASTEXITCODE) { exit $LASTEXITCODE }`
    return spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      cwd: opts.cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide,
    })
  }
  return spawn('/bin/sh', ['-c', command], {
    cwd: opts.cwd,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide,
  })
}
