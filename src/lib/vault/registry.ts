import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { FlowrConfig } from './schemas';
import { closeVaultService, getVault, inspectVaultPath, resolveVaultDir } from './service';
import { initVault } from './repo';

/**
 * Multi-vault registry (Settings → System / sidebar vault switcher).
 *
 * A "vault" is a Flowr folder on disk. The registry remembers which vault
 * folders the user added and which one opens by default. It lives OUTSIDE any
 * vault: in the desktop config (userData/flowr.json, path given by Electron as
 * FLOWR_CONFIG_PATH) or in ~/.flowr/vaults.json when running plain `next dev`.
 *
 * Keys written to the store: `vaults: string[]`, `defaultVaultPath: string`.
 * On desktop `vaultPath` mirrors `defaultVaultPath` because that is the key
 * Electron reads at startup to pass FLOWR_VAULT.
 */

export interface VaultListing {
  path: string;
  name: string;
  active: boolean;
  isDefault: boolean;
  exists: boolean;
  /** false when the folder vanished or no longer looks like a Flowr vault. */
  valid: boolean;
}

export type VaultRejectionCode = 'missing' | 'not-a-folder' | 'empty' | 'not-a-vault' | 'unsupported' | 'occupied' | 'already-vault';

export interface VaultRejection {
  code: VaultRejectionCode;
  message: string;
}

export type CheckResult = { ok: true; path: string; name: string } | { ok: false; rejection: VaultRejection };

interface StoreShape {
  vaults?: unknown;
  defaultVaultPath?: unknown;
  vaultPath?: unknown;
  [key: string]: unknown;
}

function expandHome(p: string): string {
  return p.replace(/^~(?=$|[\\/])/, os.homedir());
}

function samePath(a: string, b: string): boolean {
  const norm = (s: string) => {
    const r = path.resolve(s);
    return process.platform === 'win32' ? r.toLowerCase() : r;
  };
  return norm(a) === norm(b);
}

function storePath(): string {
  const cfg = process.env.FLOWR_CONFIG_PATH?.trim();
  return cfg && cfg.length > 0 ? cfg : path.join(os.homedir(), '.flowr', 'vaults.json');
}

function readStore(): StoreShape {
  try {
    const raw = fs.readFileSync(storePath(), 'utf8');
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as StoreShape) : {};
  } catch {
    return {};
  }
}

function writeStore(patch: Record<string, unknown>): void {
  const file = storePath();
  const next = { ...readStore(), ...patch };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(next, null, 2), 'utf8');
}

function registeredPaths(store: StoreShape): string[] {
  if (!Array.isArray(store.vaults)) return [];
  return store.vaults.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
}

function vaultName(dir: string): string {
  return path.basename(dir) || dir;
}

/** Validate that `raw` is a Flowr vault this build can open (Add existing vault). */
export function checkExistingVault(raw: string): CheckResult {
  const wanted = raw.trim();
  if (!wanted) return { ok: false, rejection: { code: 'missing', message: 'Enter a folder path first.' } };
  const resolved = path.resolve(expandHome(wanted));
  const info = inspectVaultPath(resolved);
  if (!info.exists) {
    return {
      ok: false,
      rejection: { code: 'missing', message: `There is no folder at ${resolved}. Check the path, or use “Create new vault” to make one.` },
    };
  }
  if (!info.isDirectory) {
    return { ok: false, rejection: { code: 'not-a-folder', message: `${resolved} is a file, not a folder. Pick the vault folder itself.` } };
  }
  const yamlPath = path.join(resolved, 'flowr.yaml');
  if (!fs.existsSync(yamlPath)) {
    if (info.isEmpty) {
      return {
        ok: false,
        rejection: { code: 'empty', message: 'This folder is empty, so it isn’t a Flowr vault yet. Use “Create new vault” to set one up here.' },
      };
    }
    return {
      ok: false,
      rejection: {
        code: 'not-a-vault',
        message: 'This folder isn’t a Flowr vault — it has no flowr.yaml file. Pick a folder that Flowr created (it contains notes/, tasks/, chats/ and flowr.yaml).',
      },
    };
  }
  let raw_yaml: string;
  try {
    raw_yaml = fs.readFileSync(yamlPath, 'utf8');
  } catch {
    return { ok: false, rejection: { code: 'unsupported', message: 'Flowr couldn’t read flowr.yaml in this folder. Check its permissions and try again.' } };
  }
  let parsed: unknown;
  try {
    parsed = parseYaml(raw_yaml);
  } catch (err) {
    return {
      ok: false,
      rejection: {
        code: 'unsupported',
        message: `flowr.yaml in this folder can’t be read${err instanceof Error && err.message ? ` (${err.message.split('\n')[0]})` : ''}. It may be damaged or from an unsupported version of Flowr.`,
      },
    };
  }
  const check = FlowrConfig.safeParse(parsed);
  if (!check.success) {
    const issue = check.error.issues[0];
    const where = issue?.path?.length ? `${issue.path.join('.')}: ` : '';
    return {
      ok: false,
      rejection: {
        code: 'unsupported',
        message: `This folder has a flowr.yaml, but it is not a vault format this version of Flowr supports${issue ? ` (${where}${issue.message})` : ''}.`,
      },
    };
  }
  return { ok: true, path: resolved, name: vaultName(resolved) };
}

/** Validate a folder for "Create new vault": missing, empty, or already a Flowr vault. */
export function checkNewVaultFolder(raw: string): CheckResult {
  const wanted = raw.trim();
  if (!wanted) return { ok: false, rejection: { code: 'missing', message: 'Enter a folder path first.' } };
  const resolved = path.resolve(expandHome(wanted));
  const info = inspectVaultPath(resolved);
  if (info.exists && !info.isDirectory) {
    return { ok: false, rejection: { code: 'not-a-folder', message: `${resolved} is a file, not a folder. Choose a folder path for the new vault.` } };
  }
  if (info.exists && info.isVault) {
    return {
      ok: false,
      rejection: { code: 'already-vault', message: 'That folder is already a Flowr vault. Use “Add existing vault” to open it instead.' },
    };
  }
  if (info.exists && !info.isEmpty) {
    return {
      ok: false,
      rejection: {
        code: 'occupied',
        message: 'This folder already has files in it. Pick an empty folder or a new one — Flowr won’t mix a new vault into unrelated files.',
      },
    };
  }
  return { ok: true, path: resolved, name: vaultName(resolved) };
}

function rememberVault(resolved: string): void {
  const store = readStore();
  const paths = registeredPaths(store);
  if (!paths.some((p) => samePath(p, resolved))) {
    writeStore({ vaults: [...paths, resolved] });
  }
}

/** Every known vault: the active one first, then registered ones in the order added. */
export function listVaults(): { vaults: VaultListing[]; activePath: string; defaultPath: string | null } {
  const store = readStore();
  const active = resolveVaultDir();
  const defaultPath = typeof store.defaultVaultPath === 'string' && store.defaultVaultPath.trim() ? store.defaultVaultPath : null;
  const paths: string[] = [active];
  for (const p of registeredPaths(store)) {
    if (!paths.some((q) => samePath(q, p))) paths.push(p);
  }
  // Make sure the active vault (and an existing default) are remembered for next time.
  if (paths.length > registeredPaths(store).length) writeStore({ vaults: paths });
  const vaults: VaultListing[] = paths.map((p) => {
    const exists = fs.existsSync(p);
    const check = exists ? checkExistingVault(p) : null;
    return {
      path: p,
      name: vaultName(p),
      active: samePath(p, active),
      isDefault: !!defaultPath && samePath(p, defaultPath),
      exists,
      valid: !!check && check.ok,
    };
  });
  return { vaults, activePath: active, defaultPath };
}

/** Register an existing vault folder after validating it. */
export function addVault(raw: string): { ok: true; vaults: VaultListing[] } | { ok: false; rejection: VaultRejection } {
  const check = checkExistingVault(raw);
  if (!check.ok) return check;
  rememberVault(check.path);
  return { ok: true, vaults: listVaults().vaults };
}

/** Create a brand-new vault (or set one up in an empty folder), register it and open it. */
export async function createVault(raw: string): Promise<{ ok: true; path: string; vaults: VaultListing[] } | { ok: false; rejection: VaultRejection }> {
  const check = checkNewVaultFolder(raw);
  if (!check.ok) return check;
  await initVault(check.path);
  rememberVault(check.path);
  // First vault ever → make it the default so it opens next launch.
  const cur = readStore();
  const def = typeof cur.defaultVaultPath === 'string' ? cur.defaultVaultPath : '';
  if (!def || !fs.existsSync(def)) setDefaultVault(check.path);
  await activateVault(check.path);
  return { ok: true, path: check.path, vaults: listVaults().vaults };
}

/** Point the running server at a registered vault (no restart needed — the client reloads). */
export async function activateVault(raw: string): Promise<{ ok: true; path: string } | { ok: false; rejection: VaultRejection }> {
  const check = checkExistingVault(raw);
  if (!check.ok) return check;
  rememberVault(check.path);
  process.env.FLOWR_VAULT = check.path;
  await closeVaultService();
  await getVault();
  return { ok: true, path: check.path };
}

/** Remember which vault opens on the next launch. */
export function setDefaultVault(raw: string): { ok: true; vaults: VaultListing[] } | { ok: false; rejection: VaultRejection } {
  const check = checkExistingVault(raw);
  if (!check.ok) return check;
  rememberVault(check.path);
  const patch: Record<string, unknown> = { defaultVaultPath: check.path };
  if (process.env.FLOWR_CONFIG_PATH?.trim()) patch.vaultPath = check.path; // Electron boots into this vault
  writeStore(patch);
  return { ok: true, vaults: listVaults().vaults };
}
