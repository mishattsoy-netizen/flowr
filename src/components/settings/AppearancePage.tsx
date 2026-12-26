"use client";

import { useEffect, useState } from "react";
import { localClient, peekLocalConfigCache } from "@/data/localClient";
import { useChatStore } from "@/data/chatStore";
import {
  ACCENT_COLORS,
  ACCENT_LABELS,
  getAppearance,
  loadAppearance,
  updateAppearance,
  type AppearanceAccent,
  type AppearanceSettings,
} from "@/data/appearanceSettings";
import { AlignJustify, Check, Circle, EyeOff, Feather, FileText, Minus, Percent, Rows3, Type } from "lucide-react";
import { PAGE_ICON_COLORS } from "@/lib/entityColors";
import { Tooltip } from "@/components/layout/Tooltip";
import { cn } from "@/lib/utils";
import {
  FOCUS_RING,
  Segmented,
  Select,
  SettingsNote,
  SettingsPage,
  SettingsRow,
  SettingsSection,
  SettingsToggleRow,
  TRANSITION,
} from "./kit";
import { ZOOM_STOPS } from "@/lib/zoom";

/** Settings → Appearance: accent, font, sidebar density, reduce motion + the saved chat context meter. */

const ACCENTS = (Object.keys(ACCENT_COLORS) as AppearanceAccent[]).map((id) => ({
  id,
  label: ACCENT_LABELS[id],
  swatch: ACCENT_COLORS[id],
}));

type ContextBarStyle = "off" | "linear" | "circle" | "percent";

function toContextBar(v: unknown): ContextBarStyle {
  return v === "off" || v === "circle" || v === "percent" ? v : "linear";
}

export function AppearancePage() {
  const [appearance, setAppearance] = useState<AppearanceSettings>(() => getAppearance());
  const toolCards = useChatStore((s) => s.chatSettings.toolCards);
  const [contextBar, setContextBar] = useState<ContextBarStyle>(() => toContextBar(peekLocalConfigCache()?.ui?.chat?.context_bar));
  const [contextBarCodeOnly, setContextBarCodeOnly] = useState<boolean>(() => peekLocalConfigCache()?.ui?.chat?.context_bar_code_only !== false);
  const [workingNotes, setWorkingNotes] = useState<boolean>(() => peekLocalConfigCache()?.ui?.chat?.show_working_notes === true);
  const [zoomAvailable, setZoomAvailable] = useState(false);

  useEffect(() => {
    const bridge = (window as unknown as { flowrDesktop?: { setZoom?: unknown } }).flowrDesktop;
    if (bridge?.setZoom) setZoomAvailable(true);
    // Keep the controls in sync when zoom changes from the keyboard or the sidebar theme toggle.
    const onAppearance = (e: Event) => {
      const detail = (e as CustomEvent<AppearanceSettings>).detail;
      if (detail) setAppearance(detail);
    };
    window.addEventListener("flowr:appearance", onAppearance);
    let alive = true;
    void loadAppearance().then((a) => {
      if (alive) setAppearance(a);
    });
    void (async () => {
      try {
        const c = await localClient.getConfig({ base: true });
        if (!alive) return;
        setContextBar(toContextBar(c.ui?.chat.context_bar));
        setContextBarCodeOnly(c.ui?.chat?.context_bar_code_only !== false);
        setWorkingNotes(c.ui?.chat?.show_working_notes === true);
      } catch {
        /* keep default */
      }
    })();
    return () => {
      alive = false;
      window.removeEventListener("flowr:appearance", onAppearance);
    };
  }, []);

  const save = async (patch: Partial<AppearanceSettings>) => {
    setAppearance((prev) => ({ ...prev, ...patch }));
    const ok = await updateAppearance(patch);
    if (!ok) setAppearance(getAppearance());
  };

  const saveContextBar = async (v: ContextBarStyle) => {
    setContextBar(v);
    useChatStore.getState().setChatSettings({ contextBar: v });
    try {
      await localClient.patchConfig({ ui: { chat: { context_bar: v } } } as never);
    } catch {
      /* optimistic */
    }
  };

  const saveContextBarCodeOnly = async (v: boolean) => {
    setContextBarCodeOnly(v);
    useChatStore.getState().setChatSettings({ contextBarCodeOnly: v });
    try {
      await localClient.patchConfig({ ui: { chat: { context_bar_code_only: v } } } as never);
    } catch {
      /* optimistic */
    }
  };

  const saveToolCards = async (v: string) => {
    const next = v === "hide" ? "hide" : "keep";
    useChatStore.getState().setChatSettings({ toolCards: next });
    try {
      await localClient.patchConfig({ ui: { chat: { tool_cards: next } } } as never);
    } catch {
      /* optimistic */
    }
  };

  const saveWorkingNotes = async (v: boolean) => {
    setWorkingNotes(v);
    useChatStore.getState().setChatSettings({ showWorkingNotes: v });
    try {
      await localClient.patchConfig({ ui: { chat: { show_working_notes: v } } } as never);
    } catch {
      /* optimistic */
    }
  };

  return (
    <SettingsPage title="Appearance" lead="How Flowr looks and feels. These options are saved with this vault.">
      <SettingsSection label="Theme">
        <SettingsRow
          title="Accent colour"
          description="Used for buttons, switches and selections."
          control={
            <div className="flex items-center gap-2" role="group" aria-label="Accent colour">
              {ACCENTS.map((a) => {
                const active = appearance.accent === a.id;
                return (
                  <Tooltip key={a.id} content={a.label} ignoreSuppression>
                    <button
                      type="button"
                      aria-label={a.label}
                      aria-pressed={active}
                      onClick={() => void save({ accent: a.id })}
                      className={cn(
                        "flex h-[26px] w-[26px] items-center justify-center rounded-full",
                        TRANSITION,
                        FOCUS_RING,
                        active
                          ? "ring-2 ring-[var(--bone-100)] ring-offset-2 ring-offset-[var(--sys-color)]"
                          : "opacity-75 hover:opacity-100",
                      )}
                      style={{ backgroundColor: a.swatch }}
                    >
                      {active ? <Check className="h-3.5 w-3.5 text-white" strokeWidth={2.5} /> : null}
                    </button>
                  </Tooltip>
                );
              })}
            </div>
          }
        />
      </SettingsSection>

      <SettingsSection label="Size">
        {zoomAvailable ? (
          <SettingsRow
            title="Interface scale"
            description="Makes the whole interface larger or smaller (90%–110%). Ctrl/Cmd + and − step it, Ctrl/Cmd 0 resets to 100%."
            control={
              <Segmented
                ariaLabel="Interface scale"
                value={String(appearance.interface_zoom)}
                onChange={(v) => {
                  const next = Number(v);
                  if (next !== appearance.interface_zoom) void save({ interface_zoom: next });
                }}
                options={ZOOM_STOPS.map((z) => ({ value: String(z), label: `${z}%` }))}
              />
            }
          />
        ) : null}
        <SettingsRow
          title="Preview"
          description="How the AI's replies will read."
          control={
            <p
              className={cn(
                "max-w-[300px] leading-[1.5] text-[15px] text-[var(--bone-90)]",
                appearance.font === "serif" ? "font-display" : "font-sans",
              )}
            >
              The quick brown fox jumps over the lazy dog.
            </p>
          }
        />
      </SettingsSection>

      <SettingsSection label="Chat">
        <SettingsRow
          title="Context meter"
          description="How context usage is shown in the message bar: a bar, a ring, a percentage pill, or off."
          control={
            <Segmented
              ariaLabel="Context meter shape"
              value={contextBar}
              onChange={(v) => void saveContextBar(toContextBar(v))}
              options={[
                { value: "linear", label: "Linear", icon: <Minus className="h-3.5 w-3.5" strokeWidth={2} /> },
                { value: "circle", label: "Circular", icon: <Circle className="h-3.5 w-3.5" strokeWidth={2} /> },
                { value: "percent", label: "Percentage", icon: <Percent className="h-3.5 w-3.5" strokeWidth={2} /> },
                { value: "off", label: "Off", icon: <EyeOff className="h-3.5 w-3.5" strokeWidth={2} /> },
              ]}
            />
          }
        />
        <SettingsToggleRow
          title="Show in Code mode only"
          description="Keep the context meter hidden in Chat process style and show it only while the process style is Code."
          checked={contextBarCodeOnly}
          onChange={(v) => void saveContextBarCodeOnly(v)}
        />
        <SettingsToggleRow
          title="Working notes"
          description="Show the model's short notes before it uses tools in chat. Hidden by default."
          checked={workingNotes}
          onChange={(v) => void saveWorkingNotes(v)}
        />
        <SettingsRow
          title="Resolved tool cards in chat"
          description="After you answer questions or confirm a deletion, keep a compact expandable summary in history or hide the card automatically once it is handled."
          control={
            <Select
              ariaLabel="Resolved tool cards in chat"
              value={toolCards}
              onChange={(v) => void saveToolCards(v)}
              options={[
                { value: "keep", label: "Keep compact summary" },
                { value: "hide", label: "Hide automatically" },
              ]}
              className="w-[230px]"
            />
          }
        />
      </SettingsSection>

      <SettingsSection label="Interface">
        <SettingsRow
          title="Chat font"
          description="Typeface used for the AI's replies in chat."
          control={
            <Segmented
              ariaLabel="Chat font"
              value={appearance.font}
              onChange={(v) => void save({ font: v === "serif" ? "serif" : "sans" })}
              options={[
                { value: "sans", label: "Sans", icon: <Type className="h-3.5 w-3.5" strokeWidth={2} /> },
                { value: "serif", label: "Serif", icon: <Feather className="h-3.5 w-3.5" strokeWidth={2} /> },
              ]}
            />
          }
        />
        <SettingsRow
          title="Sidebar density"
          description="How much space each row in the sidebar takes."
          control={
            <Segmented
              ariaLabel="Sidebar density"
              value={appearance.sidebar_density}
              onChange={(v) => void save({ sidebar_density: v === "compact" ? "compact" : "comfortable" })}
              options={[
                { value: "comfortable", label: "Comfortable", icon: <Rows3 className="h-3.5 w-3.5" strokeWidth={2} /> },
                { value: "compact", label: "Compact", icon: <AlignJustify className="h-3.5 w-3.5" strokeWidth={2} /> },
              ]}
            />
          }
        />
        <SettingsToggleRow
          title="Reduce motion"
          description="Turn off animations and transitions across the interface."
          checked={appearance.reduce_motion}
          onChange={(v) => void save({ reduce_motion: v })}
        />
        <SettingsRow
          title="Colored sidebar icons"
          description="Colored gives note, canvas and interactive icons in the sidebar the same colors as tabs. Mono keeps them in the plain text color."
          control={
            <Segmented
              ariaLabel="Colored sidebar icons"
              value={appearance.sidebar_colored_icons ? "colored" : "mono"}
              onChange={(v) => void save({ sidebar_colored_icons: v === "colored" })}
              options={[
                {
                  value: "colored",
                  label: "Colored",
                  icon: <FileText className="h-3.5 w-3.5" strokeWidth={2} style={{ color: PAGE_ICON_COLORS.note }} />,
                },
                {
                  value: "mono",
                  label: "Mono",
                  icon: <FileText className="h-3.5 w-3.5 text-[var(--bone-60)]" strokeWidth={2} />,
                },
              ]}
            />
          }
        />
      </SettingsSection>

      <SettingsNote>Colour mode and text size are coming in a later update.</SettingsNote>
    </SettingsPage>
  );
}
