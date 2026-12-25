import { vaultClient } from '@/data/vaultClient';

let cachedVaultPath: string | null = null;

/** Absolute path of the open vault (cached after the first lookup). */
async function resolveVaultPath(): Promise<string | null> {
  if (cachedVaultPath) return cachedVaultPath;
  try {
    const boot = await vaultClient.bootstrap();
    cachedVaultPath = boot?.vault?.path ?? null;
  } catch {
    cachedVaultPath = null;
  }
  return cachedVaultPath;
}

/** Vault-relative path chain used when an entity has no file on disk (e.g. system pages). */
function entityChain(entity: { id: string; title?: string; parentId?: string | null }, entities: { id: string; title: string; parentId?: string | null }[]): string {
  const parts: string[] = [];
  let cur: { id: string; title?: string; parentId?: string | null } | undefined = entity;
  const seen = new Set<string>();
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    parts.unshift(cur.title || 'Untitled');
    cur = entities.find((e) => e.id === cur!.parentId);
  }
  return `/flowr/${parts.join('/')}`;
}

/**
 * Copy the entity's full location to the clipboard: the absolute file path when the entity lives on
 * disk (`vaultDir + filePath`), else the internal `/flowr/...` path.
 */
export async function copyEntityPath(entity: {
  id: string;
  title?: string;
  parentId?: string | null;
  filePath?: string;
}, entities: { id: string; title: string; parentId?: string | null }[] = []): Promise<string> {
  const root = await resolveVaultPath();
  let text: string;
  if (entity.filePath) {
    if (root) {
      const sep = root.includes('\\') ? '\\' : '/';
      const rel = entity.filePath.replace(/^[\\/]+/, '').split(/[\\/]+/).join(sep);
      text = `${root.replace(/[\\/]+$/, '')}${sep}${rel}`;
    } else {
      text = entity.filePath;
    }
  } else {
    text = entityChain(entity, entities);
  }
  await navigator.clipboard.writeText(text);
  return text;
}
