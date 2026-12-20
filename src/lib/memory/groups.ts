/** Default memory groups (locked in docs/memory-design.md). Pure data. */

export interface MemoryGroupDef {
  id: string;
  name: string;
  order?: number;
}

export const DEFAULT_MEMORY_GROUPS: MemoryGroupDef[] = [
  { id: 'personal', name: 'Personal', order: 0 },
  { id: 'preferences', name: 'Preferences', order: 1 },
  { id: 'work', name: 'Work', order: 2 },
  { id: 'design', name: 'Design', order: 3 },
  { id: 'health', name: 'Health', order: 4 },
  { id: 'development', name: 'Development', order: 5 },
  { id: 'other', name: 'Other', order: 6 },
];

/** Resolve a group label to a canonical name: matches an id or a name (case-insensitive), else custom trimmed. */
export function resolveGroupName(input: unknown, custom: MemoryGroupDef[]): string {
  const raw = typeof input === 'string' ? input.trim() : '';
  if (!raw) return 'Other';
  const all = [...DEFAULT_MEMORY_GROUPS, ...custom];
  const hit = all.find((g) => g.id.toLowerCase() === raw.toLowerCase() || g.name.toLowerCase() === raw.toLowerCase());
  return hit ? hit.name : raw.slice(0, 40);
}

export function groupIdFor(name: string, custom: MemoryGroupDef[]): string {
  const all = [...DEFAULT_MEMORY_GROUPS, ...custom];
  const hit = all.find((g) => g.name.toLowerCase() === name.trim().toLowerCase() || g.id.toLowerCase() === name.trim().toLowerCase());
  return hit ? hit.id : name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'other';
}
