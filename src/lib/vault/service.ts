import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { createRepo, initVault, migrateAgentsGuide } from './repo';
import { migrateBrainToMemories } from '@/lib/memory/migration';
import { createModelClient } from '@/lib/agent/models';
import { resumeMemoryReviewQueue } from '@/lib/agent/memoryReview';
import { readEnv as readVaultEnv } from './env';
import { cleanupOrphanAttachments, cleanupTempAttachments } from './attachments';
import type { VaultEvent } from './watch';
import { seedBundledSkills } from '@/lib/skills/install';
import { seedBundledDesignSystems } from '@/lib/design/library';

/**
 * Process-wide vault singleton for the Next server (one writer process owns
 * the vault: writer + index + watcher + repo). The vault folder is
 * process.env.FLOWR_VAULT, or ~/Flowr by default.
 */

export type VaultRepo = ReturnType<typeof createRepo>;

export interface VaultService {
  vaultDir: string;
  repo: VaultRepo;
  subscribe(fn: (e: VaultEvent) => void): () => void;
  /** Fan out a synthetic vault event (e.g. a server-created chat) to SSE subscribers. */
  emit(e: VaultEvent): void;
  close(): Promise<void>;
}

function expandHome(p: string): string {
  return p.replace(/^~(?=$|[\\/])/, os.homedir());
}

/**
 * The vault the registry chose last time (defaultVaultPath / vaultPath in the desktop
 * flowr.json or ~/.flowr/vaults.json). Plain `next dev` starts without FLOWR_VAULT and
 * used to fall back to ~/Flowr even when the user's real vault was registered elsewhere.
 */
function configuredVaultDir(): string | null {
  try {
    const cfg = process.env.FLOWR_CONFIG_PATH?.trim();
    const file = cfg && cfg.length > 0 ? cfg : path.join(os.homedir(), '.flowr', 'vaults.json');
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      defaultVaultPath?: unknown;
      vaultPath?: unknown;
      lastVaultPath?: unknown;
      openOnStart?: unknown;
    };
    const order =
      parsed.openOnStart === 'default'
        ? [parsed.defaultVaultPath, parsed.lastVaultPath, parsed.vaultPath]
        : [parsed.lastVaultPath, parsed.vaultPath, parsed.defaultVaultPath];
    for (const v of order) {
      if (typeof v === 'string' && v.trim().length > 0) return v.trim();
    }
  } catch {
    /* no registry store yet (first run) */
  }
  return null;
}

export function resolveVaultDir(): string {
  const fromEnv = process.env.FLOWR_VAULT?.trim();
  if (fromEnv && fromEnv.length > 0) return path.resolve(expandHome(fromEnv));
  return path.resolve(expandHome(configuredVaultDir() ?? path.join(os.homedir(), 'Flowr')));
}

/** A folder counts as a vault once it has flowr.yaml or AGENTS.md. */
export function vaultExists(dir: string): boolean {
  return fs.existsSync(path.join(dir, 'flowr.yaml')) || fs.existsSync(path.join(dir, 'AGENTS.md'));
}

const IGNORED_DIR_ENTRIES = new Set(['.DS_Store', 'Thumbs.db']);

export interface VaultPathInfo {
  path: string;
  exists: boolean;
  isDirectory: boolean;
  isVault: boolean;
  isEmpty: boolean;
  entryCount: number;
}

/** Inspect a candidate vault folder (first-run wizard, init safety checks). */
export function inspectVaultPath(input: string): VaultPathInfo {
  const resolved = path.resolve(expandHome(input));
  let stat: fs.Stats | null = null;
  try {
    stat = fs.statSync(resolved);
  } catch {
    stat = null;
  }
  if (!stat) return { path: resolved, exists: false, isDirectory: false, isVault: false, isEmpty: false, entryCount: 0 };
  if (!stat.isDirectory()) return { path: resolved, exists: true, isDirectory: false, isVault: false, isEmpty: false, entryCount: 0 };
  let entries: string[] = [];
  try {
    entries = fs.readdirSync(resolved).filter((n) => !IGNORED_DIR_ENTRIES.has(n));
  } catch {
    entries = [];
  }
  return {
    path: resolved,
    exists: true,
    isDirectory: true,
    isVault: vaultExists(resolved),
    isEmpty: entries.length === 0,
    entryCount: entries.length,
  };
}

let service: VaultService | null = null;
let serviceDir: string | null = null;

function buildService(dir: string): VaultService {
  // Temp chat attachments never persist across a server restart; unsent chat assets are orphans.
  // Sequential so temp cleanup removes its cache entries before orphan cleanup scans the cache dirs.
  void (async () => {
    await cleanupTempAttachments(dir).catch(() => 0);
    await cleanupOrphanAttachments(dir).catch(() => []);
  })();
  const subscribers = new Set<(e: VaultEvent) => void>();
  const repo = createRepo(dir, {
    watch: true,
    onEvent: (e) => {
      for (const fn of subscribers) {
        try {
          fn(e);
        } catch {
          // a broken subscriber must never break the watcher
        }
      }
    },
  });
  return {
    vaultDir: dir,
    repo,
    emit(e) {
      for (const fn of subscribers) {
        try {
          fn(e);
        } catch {
          // a broken subscriber must never break the emitter
        }
      }
    },
    subscribe(fn) {
      subscribers.add(fn);
      return () => {
        subscribers.delete(fn);
      };
    },
    async close() {
      subscribers.clear();
      await repo.close();
    },
  };
}

export async function closeVaultService(): Promise<void> {
  if (!service) return;
  const s = service;
  service = null;
  serviceDir = null;
  await s.close();
}

/** The vault singleton, or null when the vault folder is not initialized yet. */
export async function getVault(): Promise<VaultService | null> {
  const dir = resolveVaultDir();
  if (!vaultExists(dir)) {
    if (service && serviceDir !== dir) await closeVaultService();
    return null;
  }
  if (!service || serviceDir !== dir) {
    await closeVaultService();
    service = buildService(dir);
    serviceDir = dir;
    try {
      await migrateBrainToMemories(service.repo, dir);
    } catch (err) {
      console.error('[memory] migration failed:', err instanceof Error ? err.message : err);
    }
    try {
      await migrateAgentsGuide(dir);
    } catch (err) {
      console.error('[vault] AGENTS.md guide migration failed:', err instanceof Error ? err.message : err);
    }
    try {
      seedBundledSkills(dir);
      seedBundledDesignSystems(dir);
    } catch (err) {
      console.error('[skills] seeding failed:', err instanceof Error ? err.message : err);
    }
    if (service.repo.docCount() === 0) {
      try {
        service.repo.rebuildIndex();
      } catch (err) {
        console.error('[vault] initial index rebuild failed:', err instanceof Error ? err.message : err);
      }
    }
    // Resume a persisted memory-review queue after a restart (durable jobs must not wait for the next turn).
    if (process.env.NODE_ENV !== 'test') {
      void resumeMemoryReviewQueue(service.repo, dir, { createModel: createModelClient, readEnv: readVaultEnv }).catch(() => {});
    }
  }
  return service;
}

/** Create the vault skeleton at `dir`, remember it, and return the live service. */
export async function initVaultAt(dir: string): Promise<VaultService> {
  const resolved = path.resolve(expandHome(dir));
  await initVault(resolved);

  // Desktop: remember the chosen vault in userData/flowr.json (path handed over by Electron).
  if (process.env.FLOWR_DESKTOP === '1' && process.env.FLOWR_CONFIG_PATH) {
    try {
      const cfgPath = process.env.FLOWR_CONFIG_PATH;
      let current: Record<string, unknown> = {};
      try {
        current = (JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Record<string, unknown>) || {};
      } catch {
        // first run: no config yet
      }
      fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
      fs.writeFileSync(cfgPath, JSON.stringify({ ...current, vaultPath: resolved }, null, 2), 'utf8');
    } catch (err) {
      console.error('[vault] could not save desktop config:', err instanceof Error ? err.message : err);
    }
  }

  process.env.FLOWR_VAULT = resolved;
  await closeVaultService();
  service = buildService(resolved);
  serviceDir = resolved;
  return service;
}

export { listSkills, listEnabledSkills, readSkillsDisabled } from './skills';
export type { SkillInfo } from './skills';

function frontmatterLoose(raw: string): Record<string, unknown> {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw.replace(/^\uFEFF/, ''));
  if (!m) return {};
  try {
    return ((parseYaml(m[1]) ?? {}) as Record<string, unknown>) || {};
  } catch {
    return {};
  }
}

/** Plugin listing shape (name + description line). */
export interface PluginInfo {
  name: string;
  description: string;
}

/** Flowr plugins: plugins/<name>/plugin.yaml. */
export function listPlugins(vaultDir: string): PluginInfo[] {
  const out: PluginInfo[] = [];
  const root = path.join(vaultDir, 'plugins');
  let dirs: fs.Dirent[] = [];
  try {
    dirs = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const d of dirs) {
    if (!d.isDirectory() || d.name.startsWith('.')) continue;
    let fm: Record<string, unknown> = {};
    for (const fname of ['plugin.yaml', 'plugin.yml']) {
      try {
        fm = frontmatterLoose('---\n' + fs.readFileSync(path.join(root, d.name, fname), 'utf8') + '\n---');
        break;
      } catch {
        // try next candidate
      }
    }
    const name = typeof fm.name === 'string' ? fm.name : d.name;
    const description = [fm.description, fm.version].filter((v) => typeof v === 'string').join(' · ');
    out.push({ name, description });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
