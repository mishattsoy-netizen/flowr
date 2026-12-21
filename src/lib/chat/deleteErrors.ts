/** API "not found" errors on deletion mean the item is already gone — treat them as success. */
export function isAlreadyGoneDeleteError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /not found|already (deleted|gone)|404/i.test(msg);
}
