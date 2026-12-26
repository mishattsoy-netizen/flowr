import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { FlowrConfig } from './schemas';
import { closeVaultService, getVault, inspectVaultPath, resolveVaultDir } from './service';
import { ensureVaultDirs, initVault } from './repo';
import { backupContent } from './backups';
import { trashVaultFolder } from './trash';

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

/** Agent access for a vault: 'ask' shows an approval card first, 'allow' is the trusted allowlist. */
export type VaultAgentAccess = 'ask' | 'allow';

export interface VaultListing {
  path: string;
  name: string;
  active: boolean;
  isDefault: boolean;
  exists: boolean;
  /** false when the folder vanished or no longer looks like a Flowr vault. */
  valid: boolean;
  /** Whether the agent may work in this vault without an approval card (the trusted allowlist). */
  agentAccess: VaultAgentAccess;
}

export type VaultRejectionCode = 'missing' | 'not-a-folder' | 'empty' | 'not-a-vault' | 'unsupported' | 'occupied' | 'already-vault' | 'active-vault' | 'unknown-vault' | 'delete-failed';

export interface VaultRejection {
  code: VaultRejectionCode;
  message: string;
}

export type CheckResult = { ok: true; path: string; name: string } | { ok: false; rejection: VaultRejection };

export type VaultOpenOnStart = 'last' | 'default';

interface StoreShape {
  vaults?: unknown;
  defaultVaultPath?: unknown;
  vaultPath?: unknown;
  /** Vault that was open when Flowr last ran (used when openOnStart = 'last'). */
  lastVaultPath?: unknown;
  /** Which vault to open at app start: 'last' (last opened) or 'default' (the vault marked Default). */
  openOnStart?: unknown;
  /** Vault paths the agent may create/add/work in without an approval card (the allowlist). */
  agentTrusted?: unknown;
  [key: string]: unknown;
}

function openOnStartOf(store: StoreShape): VaultOpenOnStart {
  return store.openOnStart === 'default' ? 'default' : 'last';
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

function trustedPaths(store: StoreShape): string[] {
  if (!Array.isArray(store.agentTrusted)) return [];
  return store.agentTrusted.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
}

/** True when the user allowed the agent to work in this vault without asking (the allowlist). */
export function isVaultTrusted(raw: string): boolean {
  const wanted = raw.trim();
  if (!wanted) return false;
  const resolved = path.resolve(expandHome(wanted));
  return trustedPaths(readStore()).some((p) => samePath(p, resolved));
}

/** Turn the agent's access to a registered vault on ('allow') or off ('ask'). */
export function setVaultTrusted(raw: string, allowed: boolean): { ok: true; vaults: VaultListing[] } | { ok: false; rejection: VaultRejection } {
  const wanted = raw.trim();
  if (!wanted) return { ok: false, rejection: { code: 'missing', message: 'Missing vault path.' } };
  const resolved = path.resolve(expandHome(wanted));
  const store = readStore();
  const known = [
    resolveVaultDir(),
    ...registeredPaths(store),
    ...(typeof store.defaultVaultPath === 'string' && store.defaultVaultPath ? [store.defaultVaultPath] : []),
  ];
  if (!known.some((p) => samePath(p, resolved))) {
    return { ok: false, rejection: { code: 'unknown-vault', message: 'That vault is not in the list.' } };
  }
  const cur = trustedPaths(store);
  const next = allowed
    ? cur.some((p) => samePath(p, resolved))
      ? cur
      : [...cur, resolved]
    : cur.filter((p) => !samePath(p, resolved));
  writeStore({ agentTrusted: next });
  return { ok: true, vaults: listVaults().vaults };
}

/**
 * Refuse a folder that is inside another vault or contains one — vaults must not overlap
 * (nested folders would belong to two indexes and two settings files).
 */
export function checkVaultOverlap(raw: string): VaultRejection | null {
  const wanted = raw.trim();
  if (!wanted) return null;
  const resolved = path.resolve(expandHome(wanted));
  const norm = (s: string) => {
    const r = path.resolve(s);
    return process.platform === 'win32' ? r.toLowerCase() : r;
  };
  const target = norm(resolved);
  const store = readStore();
  const known = [resolveVaultDir(), ...registeredPaths(store)];
  for (const p of known) {
    const vp = norm(p);
    if (vp === target) continue;
    if (target.startsWith(vp + path.sep) || vp.startsWith(target + path.sep)) {
      return {
        code: 'unsupported',
        message: `That folder overlaps the vault at ${p}. Vaults cannot be nested inside each other or contain one another — pick a folder outside the other vault's tree.`,
      };
    }
  }
  return null;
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
export function listVaults(): { vaults: VaultListing[]; activePath: string; defaultPath: string | null; openOnStart: VaultOpenOnStart } {
  const store = readStore();
  const active = resolveVaultDir();
  const defaultPath = typeof store.defaultVaultPath === 'string' && store.defaultVaultPath.trim() ? store.defaultVaultPath : null;
  const paths: string[] = [active];
  for (const p of registeredPaths(store)) {
    if (!paths.some((q) => samePath(q, p))) paths.push(p);
  }
  // Make sure the active vault (and an existing default) are remembered for next time.
  if (paths.length > registeredPaths(store).length) writeStore({ vaults: paths });
  const trusted = trustedPaths(store);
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
      agentAccess: trusted.some((t) => samePath(t, p)) ? 'allow' : 'ask',
    };
  });
  return { vaults, activePath: active, defaultPath, openOnStart: openOnStartOf(store) };
}

export interface VaultPromptEntry {
  name: string;
  path: string;
  active: boolean;
  isDefault: boolean;
  agentAccess: VaultAgentAccess;
  valid: boolean;
}

/** Read-only vault list for the system prompt (never writes the store). */
export function vaultPromptIndex(): VaultPromptEntry[] {
  const store = readStore();
  const active = resolveVaultDir();
  const defaultPath = typeof store.defaultVaultPath === 'string' && store.defaultVaultPath.trim() ? store.defaultVaultPath : null;
  const trusted = trustedPaths(store);
  const paths: string[] = [active];
  for (const p of registeredPaths(store)) {
    if (!paths.some((q) => samePath(q, p))) paths.push(p);
  }
  return paths.map((p) => ({
    name: vaultName(p),
    path: p,
    active: samePath(p, active),
    isDefault: !!defaultPath && samePath(defaultPath, p),
    agentAccess: trusted.some((t) => samePath(t, p)) ? 'allow' : 'ask',
    valid: fs.existsSync(p) ? checkExistingVault(p).ok : false,
  }));
}

/** Register an existing vault folder after validating it. */
export function addVault(raw: string): { ok: true; vaults: VaultListing[] } | { ok: false; rejection: VaultRejection } {
  const check = checkExistingVault(raw);
  if (!check.ok) return check;
  rememberVault(check.path);
  return { ok: true, vaults: listVaults().vaults };
}

/** Create a brand-new vault (or set one up in an empty folder) and register it WITHOUT switching to it. */
export async function createVaultAt(raw: string): Promise<{ ok: true; path: string; vaults: VaultListing[] } | { ok: false; rejection: VaultRejection }> {
  const check = checkNewVaultFolder(raw);
  if (!check.ok) return check;
  await initVault(check.path);
  rememberVault(check.path);
  // First vault ever → make it the default so it opens next launch.
  const cur = readStore();
  const def = typeof cur.defaultVaultPath === 'string' ? cur.defaultVaultPath : '';
  if (!def || !fs.existsSync(def)) setDefaultVault(check.path);
  return { ok: true, path: check.path, vaults: listVaults().vaults };
}

/** Create a brand-new vault (or set one up in an empty folder), register it and open it. */
export async function createVault(raw: string): Promise<{ ok: true; path: string; vaults: VaultListing[] } | { ok: false; rejection: VaultRejection }> {
  const res = await createVaultAt(raw);
  if (!res.ok) return res;
  await activateVault(res.path);
  return { ok: true, path: res.path, vaults: listVaults().vaults };
}

/**
 * Make a folder a valid Flowr vault without touching its content: rewrites a missing, unreadable
 * or unsupported flowr.yaml from defaults (the broken file is backed up under .flowr/backups/config/),
 * creates missing vault folders and seeds bundled skills/design. Notes, tasks, chats and assets stay.
 * Does NOT register the vault — call addVault afterwards.
 */
export async function repairVaultAt(
  raw: string,
): Promise<{ ok: true; path: string; actions: string[]; backup: string | null } | { ok: false; rejection: VaultRejection }> {
  const wanted = raw.trim();
  if (!wanted) return { ok: false, rejection: { code: 'missing', message: 'Enter a folder path first.' } };
  const resolved = path.resolve(expandHome(wanted));
  const info = inspectVaultPath(resolved);
  if (!info.exists) {
    return { ok: false, rejection: { code: 'missing', message: `There is no folder at ${resolved}.` } };
  }
  if (!info.isDirectory) {
    return { ok: false, rejection: { code: 'not-a-folder', message: `${resolved} is a file, not a folder.` } };
  }
  const home = path.resolve(os.homedir());
  if (resolved === path.parse(resolved).root || samePath(resolved, home)) {
    return { ok: false, rejection: { code: 'unsupported', message: 'Refusing to repair that folder.' } };
  }
  const existing = checkExistingVault(resolved);
  if (existing.ok) return { ok: true, path: resolved, actions: [], backup: null };
  const actions: string[] = [];
  let backup: string | null = null;
  const yamlPath = path.join(resolved, 'flowr.yaml');
  if (fs.existsSync(yamlPath)) {
    const rawYaml = fs.readFileSync(yamlPath, 'utf8');
    backup = await backupContent(resolved, 'config', `flowr.yaml.broken-${Date.now()}.yaml`, rawYaml).catch(() => null);
    fs.writeFileSync(yamlPath, stringifyYaml(FlowrConfig.parse({ version: 1 }), { lineWidth: 0 }), 'utf8');
    actions.push(`rewrote flowr.yaml from defaults${backup ? ` (broken file backed up at ${backup})` : ''}`);
  }
  const missingDirs = await ensureVaultDirs(resolved);
  if (missingDirs.length) actions.push(`created missing folders: ${missingDirs.join(', ')}`);
  if (!fs.existsSync(yamlPath)) actions.push('created flowr.yaml with defaults');
  await initVault(resolved);
  const after = checkExistingVault(resolved);
  if (!after.ok) return after;
  return { ok: true, path: resolved, actions, backup };
}

/** Paths inside a vault that a clone never copies (runtime state, not content). */
function copySkip(rel: string, includeChats: boolean): boolean {
  if (!rel) return false;
  if (rel === '.git' || rel.startsWith('.git/')) return true;
  if (rel === '.flowr/cache' || rel.startsWith('.flowr/cache/')) return true;
  if (rel === '.flowr/logs' || rel.startsWith('.flowr/logs/')) return true;
  if (rel === '.flowr/state' || rel.startsWith('.flowr/state/')) return true;
  if (rel === '.flowr/locks' || rel.startsWith('.flowr/locks/')) return true;
  if (rel === '.flowr/index.sqlite' || rel.startsWith('.flowr/index.sqlite-')) return true;
  if (!includeChats && (rel === 'chats' || rel.startsWith('chats/'))) return true;
  return false;
}

/** What a vault clone would copy (files + bytes) — for the approval card and tests. */
export function copyVaultSummary(dir: string, opts: { chats?: boolean } = {}): { files: number; bytes: number } {
  const includeChats = opts.chats === true;
  let files = 0;
  let bytes = 0;
  const walk = (abs: string, rel: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(abs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (copySkip(r, includeChats)) continue;
      const p = path.join(abs, e.name);
      if (e.isDirectory()) walk(p, r);
      else if (e.isFile()) {
        files++;
        try {
          bytes += fs.statSync(p).size;
        } catch {
          /* ignore vanished file */
        }
      }
    }
  };
  walk(dir, '');
  return { files, bytes };
}

/**
 * Clone a registered vault folder to a new folder and register the copy (the source and the open
 * vault are untouched). Copies settings, notes, canvases, tasks, memories, brain, skills, plugins,
 * design, profiles, assets, .flowr/.env and .flowr/backups. Never copies .git, caches, logs, runtime
 * state or the search index, and leaves chats out unless `chats: true`.
 */
export async function copyVault(
  fromRaw: string,
  toRaw: string,
  opts: { chats?: boolean } = {},
): Promise<{ ok: true; path: string; files: number; bytes: number; skippedChats: boolean } | { ok: false; rejection: VaultRejection }> {
  const srcCheck = checkExistingVault(fromRaw);
  if (!srcCheck.ok) {
    return { ok: false, rejection: { code: srcCheck.rejection.code, message: `Source vault problem — ${srcCheck.rejection.message}` } };
  }
  const src = srcCheck.path;
  const store = readStore();
  const known = [resolveVaultDir(), ...registeredPaths(store)].some((p) => samePath(p, src));
  if (!known) {
    return { ok: false, rejection: { code: 'unknown-vault', message: 'The source vault is not in the Flowr vault list — add it first.' } };
  }
  const toCheck = checkNewVaultFolder(toRaw);
  if (!toCheck.ok) return { ok: false, rejection: toCheck.rejection };
  const dest = toCheck.path;
  const home = path.resolve(os.homedir());
  if (dest === path.parse(dest).root || samePath(dest, home)) {
    return { ok: false, rejection: { code: 'unsupported', message: 'Refusing to copy a vault to that folder.' } };
  }
  const overlap = checkVaultOverlap(dest);
  if (overlap) return { ok: false, rejection: overlap };
  const includeChats = opts.chats === true;
  const stat = copyVaultSummary(src, { chats: includeChats });
  try {
    await fs.promises.cp(src, dest, {
      recursive: true,
      dereference: false,
      filter: (source) => {
        const rel = path.relative(src, source).split(path.sep).join('/');
        return !copySkip(rel, includeChats);
      },
    });
  } catch (err) {
    await fs.promises.rm(dest, { recursive: true, force: true }).catch(() => {});
    return { ok: false, rejection: { code: 'unsupported', message: `Could not copy the vault: ${err instanceof Error ? err.message : String(err)}` } };
  }
  const added = addVault(dest);
  if (!added.ok) {
    await fs.promises.rm(dest, { recursive: true, force: true }).catch(() => {});
    return { ok: false, rejection: added.rejection };
  }
  return { ok: true, path: dest, files: stat.files, bytes: stat.bytes, skippedChats: !includeChats };
}

/** Point the running server at a registered vault (no restart needed — the client reloads). */
export async function activateVault(raw: string): Promise<{ ok: true; path: string } | { ok: false; rejection: VaultRejection }> {
  const check = checkExistingVault(raw);
  if (!check.ok) return check;
  rememberVault(check.path);
  process.env.FLOWR_VAULT = check.path;
  // Remember this as the vault that was last opened (and mirror it for older desktop builds).
  writeStore({ lastVaultPath: check.path, vaultPath: check.path });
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

/** Choose which vault to open on the next launch. */
export function setOpenOnStart(raw: unknown): { ok: true; vaults: VaultListing[]; openOnStart: VaultOpenOnStart } | { ok: false; rejection: VaultRejection } {
  if (raw !== 'last' && raw !== 'default') {
    return { ok: false, rejection: { code: 'missing', message: 'Choose whether Flowr opens the last opened vault or the default vault.' } };
  }
  writeStore({ openOnStart: raw });
  return { ok: true, ...listVaults() };
}

/** Remove a vault from the list (files stay on disk). The active vault cannot be removed. */
export function removeVault(raw: string): { ok: true; vaults: VaultListing[] } | { ok: false; rejection: VaultRejection } {
  const wanted = raw.trim();
  if (!wanted) return { ok: false, rejection: { code: 'missing', message: 'Missing vault path.' } };
  const resolved = path.resolve(expandHome(wanted));
  const store = readStore();
  const paths = registeredPaths(store);
  if (!paths.some((p) => samePath(p, resolved))) {
    return { ok: false, rejection: { code: 'unknown-vault', message: 'That vault is not in the list.' } };
  }
  const active = resolveVaultDir();
  if (samePath(active, resolved)) {
    return { ok: false, rejection: { code: 'active-vault', message: 'Switch to another vault before removing this one from the list.' } };
  }
  writeStore({
    vaults: paths.filter((p) => !samePath(p, resolved)),
    agentTrusted: trustedPaths(store).filter((p) => !samePath(p, resolved)),
  });
  const def = typeof store.defaultVaultPath === 'string' ? store.defaultVaultPath : '';
  if (def && samePath(def, resolved)) {
    const patch: Record<string, unknown> = { defaultVaultPath: '' };
    if (typeof store.vaultPath === 'string' && samePath(store.vaultPath, resolved)) patch.vaultPath = active;
    if (typeof store.lastVaultPath === 'string' && samePath(store.lastVaultPath, resolved)) patch.lastVaultPath = active;
    writeStore(patch);
  }
  return { ok: true, vaults: listVaults().vaults };
}

/** Delete a vault folder from disk (moved to the OS trash / Recycle Bin). The active vault is refused. */
export async function deleteVault(raw: string): Promise<{ ok: true; vaults: VaultListing[] } | { ok: false; rejection: VaultRejection }> {
  const wanted = raw.trim();
  if (!wanted) return { ok: false, rejection: { code: 'missing', message: 'Missing vault path.' } };
  const resolved = path.resolve(expandHome(wanted));
  const active = resolveVaultDir();
  if (samePath(active, resolved)) {
    return { ok: false, rejection: { code: 'active-vault', message: 'Switch to another vault before deleting this one.' } };
  }
  const store = readStore();
  const paths = registeredPaths(store);
  const known = paths.some((p) => samePath(p, resolved))
    || (typeof store.defaultVaultPath === 'string' && samePath(store.defaultVaultPath, resolved));
  if (!known) {
    return { ok: false, rejection: { code: 'unknown-vault', message: 'That vault is not in the list.' } };
  }
  // Safety: never trash a drive root or the user's home directory.
  const home = path.resolve(os.homedir());
  if (resolved === path.parse(resolved).root || samePath(resolved, home)) {
    return { ok: false, rejection: { code: 'unsupported', message: 'Refusing to delete that folder.' } };
  }
  try {
    await trashVaultFolder(resolved);
  } catch (err) {
    return {
      ok: false,
      rejection: { code: 'delete-failed', message: err instanceof Error ? err.message : 'Could not move the vault folder to the Recycle Bin.' },
    };
  }
  const patch: Record<string, unknown> = {
    vaults: paths.filter((p) => !samePath(p, resolved)),
    agentTrusted: trustedPaths(store).filter((p) => !samePath(p, resolved)),
  };
  if (typeof store.defaultVaultPath === 'string' && samePath(store.defaultVaultPath, resolved)) patch.defaultVaultPath = '';
  if (typeof store.lastVaultPath === 'string' && samePath(store.lastVaultPath, resolved)) patch.lastVaultPath = active;
  if (typeof store.vaultPath === 'string' && samePath(store.vaultPath, resolved)) patch.vaultPath = active;
  writeStore(patch);
  return { ok: true, vaults: listVaults().vaults };
}
