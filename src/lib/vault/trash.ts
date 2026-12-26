import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { spawn } from 'node:child_process';

/**
 * OS Trash / Recycle Bin bridge for vault files.
 *
 * - Electron desktop: the Next server is a forked child of the Electron main process; it asks the
 *   parent over Node IPC so the move uses Electron's native `shell.trashItem` (Windows Recycle Bin,
 *   macOS Trash, Linux trash portal).
 * - Plain `next dev` / browser build: falls back to the platform's native trash command
 *   (PowerShell Recycle Bin on Windows, Finder delete on macOS, `gio trash` on Linux).
 * - Vitest runs simulate deletion permanently unless a test runner is injected.
 */
export type TrashOutcome = 'trashed' | 'missing';
export type TrashRunner = (absPath: string) => Promise<void>;

let customRunner: TrashRunner | null = null;

/** Test hook: capture the absolute paths Flowr asks the OS to trash. */
export function __setTrashRunnerForTests(fn: TrashRunner | null): void {
  customRunner = fn;
}

const PROTECTED_TOP_LEVEL = new Set(['.flowr', '.git', 'node_modules']);

/** Resolve a vault-relative or absolute path and refuse anything outside the vault or in internal dirs. */
export function resolveTrashTarget(vaultDir: string, relOrAbs: string): string {
  const root = path.resolve(vaultDir);
  const abs = path.isAbsolute(relOrAbs) ? path.resolve(relOrAbs) : path.resolve(root, relOrAbs.replace(/\\/g, '/'));
  if (abs === root || !abs.startsWith(root + path.sep)) {
    throw new Error('refusing to trash a path outside the vault');
  }
  const rel = path.relative(root, abs).split(path.sep).join('/');
  const segments = rel.split('/');
  const top = segments[0] ?? '';
  if (!top || PROTECTED_TOP_LEVEL.has(top) || segments.some((s) => !s || s.startsWith('.'))) {
    throw new Error(`refusing to trash protected vault path: ${rel}`);
  }
  return abs;
}

function newRequestId(): string {
  return `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function trashViaElectronParent(abs: string, messageType = 'flowr:trash'): Promise<void> {
  return new Promise((resolve, reject) => {
    const send = process.send?.bind(process);
    if (!send) {
      reject(new Error('Electron IPC is not available for trashing'));
      return;
    }
    const id = newRequestId();
    const cleanup = () => {
      clearTimeout(timer);
      process.off('message', onMessage);
    };
    const onMessage = (message: unknown) => {
      const msg = message as { type?: string; id?: string; ok?: boolean; error?: string } | null;
      if (!msg || msg.type !== 'flowr:trash-result' || msg.id !== id) return;
      cleanup();
      if (msg.ok) resolve();
      else reject(new Error(msg.error || 'Could not move the item to the Recycle Bin.'));
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Timed out moving the item to the Recycle Bin.'));
    }, 10_000);
    process.on('message', onMessage);
    try {
      send({ type: messageType, id, path: abs });
    } catch (err) {
      cleanup();
      reject(err);
    }
  });
}

function runCommand(command: string, args: string[], env?: Record<string, string>): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env: { ...process.env, ...(env ?? {}) },
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    child.stderr?.on('data', (d: Buffer) => {
      stderr += d.toString();
    });
    child.on('error', (err) => reject(err));
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `${command} exited with code ${code}`));
    });
  });
}

async function waitUntilGone(abs: string, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      await fs.lstat(abs);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return true;
    }
    if (Date.now() >= deadline) return false;
    await new Promise((r) => setTimeout(r, 40));
  }
}

async function trashWithOsCommand(abs: string): Promise<void> {
  const stat = await fs.lstat(abs);
  const isDir = stat.isDirectory();

  if (process.platform === 'win32') {
    const script = isDir
      ? "Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($env:FLOWR_TRASH_PATH,'OnlyErrorDialogs','SendToRecycleBin')"
      : "Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($env:FLOWR_TRASH_PATH,'OnlyErrorDialogs','SendToRecycleBin')";
    await runCommand(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference='Stop'; ${script}`],
      { FLOWR_TRASH_PATH: abs },
    );
  } else if (process.platform === 'darwin') {
    await runCommand('osascript', [
      '-e',
      'on run argv',
      '-e',
      'tell application "Finder" to delete (POSIX file (item 1 of argv) as alias)',
      '-e',
      'end run',
      abs,
    ]);
  } else {
    await runCommand('gio', ['trash', '--', abs]);
  }

  // Some desktop helpers return before the filesystem settles; confirm the item actually left the vault.
  if (!(await waitUntilGone(abs, process.platform === 'darwin' ? 1500 : 400))) {
    throw new Error('The item is still in the vault after the Recycle Bin request.');
  }
}

export async function trashAbsPath(abs: string): Promise<TrashOutcome> {
  try {
    await fs.lstat(abs);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return 'missing';
    throw err;
  }
  if (customRunner) {
    await customRunner(abs);
    return 'trashed';
  }
  if (process.env.VITEST || process.env.NODE_ENV === 'test') {
    // Unit tests use temp folders; never send test fixtures to the user's real Recycle Bin.
    await fs.rm(abs, { recursive: true, force: true });
    return 'trashed';
  }
  if (process.env.FLOWR_DESKTOP === '1' && typeof process.send === 'function') {
    await trashViaElectronParent(abs);
  } else {
    await trashWithOsCommand(abs);
  }
  return 'trashed';
}

export async function trashVaultPath(vaultDir: string, relOrAbs: string): Promise<TrashOutcome> {
  const abs = resolveTrashTarget(vaultDir, relOrAbs);
  return trashAbsPath(abs);
}

/**
 * Send a whole vault folder (never the active one — the caller checks that) to the OS trash.
 * Electron validates the path against the registered vault list before trashing.
 */
export async function trashVaultFolder(abs: string): Promise<TrashOutcome> {
  const target = path.resolve(abs);
  try {
    await fs.lstat(target);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return 'missing';
    throw err;
  }
  if (customRunner) {
    await customRunner(target);
    return 'trashed';
  }
  if (process.env.VITEST || process.env.NODE_ENV === 'test') {
    await fs.rm(target, { recursive: true, force: true });
    return 'trashed';
  }
  if (process.env.FLOWR_DESKTOP === '1' && typeof process.send === 'function') {
    await trashViaElectronParent(target, 'flowr:trash-vault');
  } else {
    await trashWithOsCommand(target);
  }
  return 'trashed';
}
