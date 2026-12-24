"use client";

import { useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import { currentPlatform, shortcutDisplayTokens, shortcutFromEvent, type Platform } from "@/lib/platform";
import { SHORTCUT_GROUPS } from "./catalog";
import { loadShortcutOverrides, saveShortcutOverrides } from "@/lib/shortcuts";
import { FOCUS_RING, Kbd, SettingsButton, SettingsNote, SettingsPage, SettingsRow, SettingsSection, TRANSITION } from "./kit";

/**
 * Settings → Shortcuts: every action with OS-correct keycaps
 * (Ctrl / Alt / Shift on Windows, ⌘ / ⌥ / ⇧ on macOS). Click a binding, press
 * the new combo to record it; Escape cancels; Reset restores the defaults.
 */

function Keycaps({ tokens, platform }: { tokens: string[]; platform: Platform }) {
  const labels = shortcutDisplayTokens(tokens, platform);
  return (
    <span className="flex items-center gap-1">
      {labels.map((l, i) => (
        <span key={`${l}-${i}`} className="flex items-center gap-1">
          {i > 0 && platform !== "mac" ? <span className="text-[11px] text-[var(--bone-35)]">+</span> : null}
          <Kbd>{l}</Kbd>
        </span>
      ))}
    </span>
  );
}

const KEYCAP_BUTTON =
  "flex items-center rounded-[10px] px-1.5 py-1 hover:bg-[var(--hover-bg)]";

export function ShortcutsPage() {
  const [platform] = useState<Platform>(() => currentPlatform());
  const [overrides, setOverrides] = useState<Record<string, string[]>>({});
  const [editing, setEditing] = useState<string | null>(null);

  // Overrides live in localStorage (per device) and are shared with the real key handlers.
  useEffect(() => {
    setOverrides(loadShortcutOverrides());
  }, []);

  useEffect(() => {
    if (!editing) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      if (e.key === "Escape") {
        setEditing(null);
        return;
      }
      const tokens = shortcutFromEvent(e, platform);
      if (!tokens) return;
      const next = { ...loadShortcutOverrides(), [editing]: tokens };
      saveShortcutOverrides(next);
      setOverrides(next);
      setEditing(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [editing, platform]);

  const hasOverrides = Object.keys(overrides).length > 0;

  return (
    <SettingsPage
      title="Shortcuts"
      lead={`Keyboard shortcuts on ${platform === "mac" ? "macOS" : platform === "windows" ? "Windows" : "Linux"}. Click a shortcut and press a new key combination to change it.`}
      actions={
        <SettingsButton variant="ghost" disabled={!hasOverrides} onClick={() => { saveShortcutOverrides({}); setOverrides({}); setEditing(null); }}>
          <RotateCcw className="h-3.5 w-3.5" strokeWidth={2} />
          Reset to defaults
        </SettingsButton>
      }
    >
      {SHORTCUT_GROUPS.map((group) => (
        <SettingsSection key={group.label} label={group.label}>
          {group.items.map((def) => {
            const tokens = overrides[def.id] ?? def.tokens;
            const active = editing === def.id;
            return (
              <SettingsRow
                key={def.id}
                title={def.label}
                control={
                  <button
                    type="button"
                    aria-label={`Change shortcut for ${def.label}`}
                    onClick={() => setEditing(active ? null : def.id)}
                    className={cn(KEYCAP_BUTTON, TRANSITION, FOCUS_RING, active && "bg-[var(--tone-blue-soft)]")}
                  >
                    {active ? (
                      <span className="px-1 text-[12px] font-medium leading-none text-[var(--brand-blue)] animate-pulse">Press keys…</span>
                    ) : (
                      <Keycaps tokens={tokens} platform={platform} />
                    )}
                  </button>
                }
              />
            );
          })}
        </SettingsSection>
      ))}
      <SettingsNote>
        {editing
          ? "Press the new combination, or Escape to cancel."
          : "Bindings are saved on this device. The command palette, sidebar toggle and chat navigation (previous/next prompt, find in chat) are active now; the other actions are shown for reference."}
      </SettingsNote>
    </SettingsPage>
  );
}