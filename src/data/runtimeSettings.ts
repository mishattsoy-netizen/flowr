"use client";

import { localClient } from "@/data/localClient";

/**
 * Small runtime mirror of a few flowr.yaml settings the UI needs synchronously at click time
 * (confirm before deleting) or once at startup (startup view). Loaded once per page from
 * `/api/local/config?scope=base`; Settings pages call the setters so a change applies at once.
 */

export interface RuntimeSettings {
  confirmDelete: boolean;
  startupView: "last" | "home";
}

let settings: RuntimeSettings = { confirmDelete: true, startupView: "last" };
let loaded = false;
let loadPromise: Promise<RuntimeSettings> | null = null;

export async function loadRuntimeSettings(force = false): Promise<RuntimeSettings> {
  if (loaded && !force) return settings;
  if (!loadPromise) {
    loadPromise = localClient
      .getConfig({ base: true })
      .then((cfg) => {
        settings = {
          confirmDelete: cfg?.ui?.confirm_delete !== false,
          startupView: cfg?.ui?.startup?.view === "home" ? "home" : "last",
        };
        loaded = true;
        return settings;
      })
      .catch(() => settings)
      .finally(() => {
        loadPromise = null;
      });
  }
  return loadPromise;
}

/** Current value; kicks off the first load in the background (default true until it lands). */
export function confirmDeleteEnabled(): boolean {
  if (!loaded) void loadRuntimeSettings();
  return settings.confirmDelete;
}

export function startupView(): "last" | "home" {
  return settings.startupView;
}

export function setConfirmDeleteSetting(value: boolean): void {
  settings = { ...settings, confirmDelete: value };
  loaded = true;
}

export function setStartupViewSetting(value: "last" | "home"): void {
  settings = { ...settings, startupView: value };
}

// ── Last opened entity, remembered per vault ──────────────────────────────────

const LAST_ENTITY_PREFIX = "flowr.lastEntity.";

const lastEntityKey = (vaultPath: string) => `${LAST_ENTITY_PREFIX}${vaultPath}`;

export function rememberLastEntity(vaultPath: string | undefined, entityId: string | null): void {
  if (!vaultPath || !entityId) return;
  try {
    localStorage.setItem(lastEntityKey(vaultPath), entityId);
  } catch {
    /* storage full or blocked — startup recall is best effort */
  }
}

export function readLastEntity(vaultPath: string): string | null {
  try {
    return localStorage.getItem(lastEntityKey(vaultPath));
  } catch {
    return null;
  }
}

/**
 * Which entity to open after the vault loads. `validIds` = entity ids + system routes that
 * exist in this vault. Pure so it can be unit-tested without the store.
 */
export function resolveStartupEntityId(
  view: "last" | "home",
  lastEntity: string | null,
  validIds: ReadonlySet<string>,
): string | null {
  if (view === "home") return "dashboard";
  if (lastEntity && validIds.has(lastEntity)) return lastEntity;
  return null;
}
