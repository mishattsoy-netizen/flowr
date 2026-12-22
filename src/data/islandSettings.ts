"use client";

import { useSyncExternalStore } from "react";

/**
 * Activity island on/off (`flowr.yaml` → ui.activity_island, default on).
 * Tiny external store so the sidebar island, the Settings toggle and anything
 * else stay in sync without pulling in the whole vault store. Loaded once from
 * /api/local/config; toggling is optimistic and reverts on a failed save.
 */

let enabled = true;
let loaded = false;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const fn of listeners) fn();
}

export function getIslandEnabled(): boolean {
  return enabled;
}

export function subscribeIslandSetting(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useIslandEnabled(): boolean {
  return useSyncExternalStore(subscribeIslandSetting, getIslandEnabled, () => true);
}

export async function loadIslandSetting(force = false): Promise<void> {
  if (loaded && !force) return;
  if (loading && !force) return loading;
  loading = (async () => {
    try {
      const res = await fetch("/api/local/config");
      if (res.ok) {
        const data = (await res.json()) as { ui?: { activity_island?: unknown } };
        if (typeof data.ui?.activity_island === "boolean") enabled = data.ui.activity_island;
      }
    } catch {
      /* keep the default (on) when the config cannot be read yet */
    } finally {
      loaded = true;
      loading = null;
      emit();
    }
  })();
  return loading;
}

export async function setIslandEnabled(next: boolean): Promise<void> {
  const prev = enabled;
  enabled = next;
  loaded = true;
  emit();
  try {
    const res = await fetch("/api/local/config", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ui: { activity_island: next } }),
    });
    if (!res.ok) throw new Error(`status ${res.status}`);
  } catch {
    enabled = prev;
    emit();
  }
}
