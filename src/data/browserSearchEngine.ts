"use client";

import { localClient, peekLocalConfigCache } from "@/data/localClient";
import { isSearchEngine, type SearchEngineId } from "@/lib/browser/address";

/**
 * Session-wide browser search engine (Settings → General → Browser → Search engine).
 * Kept in memory so new browser tabs open the right home page and address-bar searches use the
 * right engine immediately, without waiting for a config fetch.
 */

let explicit: SearchEngineId | null = null;

export function getBrowserSearchEngine(): SearchEngineId {
  if (explicit) return explicit;
  const cached = peekLocalConfigCache()?.ui?.browser?.search_engine;
  return isSearchEngine(cached) ? cached : "duckduckgo";
}

export function setBrowserSearchEngine(engine: unknown): void {
  if (isSearchEngine(engine)) explicit = engine;
}

/** Load the saved engine at app start (fast base config) so new tabs open the right home page. */
export async function loadBrowserSearchEngine(): Promise<SearchEngineId> {
  try {
    const cfg = await localClient.getConfig({ base: true });
    setBrowserSearchEngine(cfg?.ui?.browser?.search_engine);
  } catch {
    /* keep cache/default */
  }
  return getBrowserSearchEngine();
}
