"use client";

import { useEffect, useState } from "react";
import { localClient } from "@/data/localClient";
import { useChatStore } from "@/data/chatStore";
import { TONES } from "@/lib/palette";
import { AlignJustify, Check, Circle, Feather, Minus, Monitor, Moon, Percent, Rows3, Sun, Type } from "lucide-react";
import { Tooltip } from "@/components/layout/Tooltip";
import { cn } from "@/lib/utils";
import {
  FOCUS_RING,
  Segmented,
  SettingsNote,
  SettingsPage,
  SettingsRow,
  SettingsSection,
  SettingsToggleRow,
  Slider,
  TRANSITION,
} from "./kit";

/** Settings → Appearance: theme, accent, scale, text size, density. */

const ACCENTS: Array<{ id: string; label: string; swatch: string }> = [
  { id: "blue", label: "Flowr blue", swatch: TONES.blue },
  { id: "violet", label: "Violet", swatch: TONES.purple },
  { id: "cyan", label: "Cyan", swatch: TONES.cyan },
  { id: "amber", label: "Amber", swatch: TONES.amber },
  { id: "red", label: "Red", swatch: TONES.red },
  { id: "graphite", label: "Graphite", swatch: TONES.gray },
];

export function AppearancePage() {
  const [theme, setTheme] = useState<"auto" | "dark" | "light">("dark");
  const [accent, setAccent] = useState("blue");
  const [scale, setScale] = useState(100);
  const [textSize, setTextSize] = useState(15);
  const [font, setFont] = useState<"sans" | "serif">("sans");
  const [density, setDensity] = useState<"comfortable" | "compact">("comfortable");
  const [reduceMotion, setReduceMotion] = useState(false);
  const [contextBar, setContextBar] = useState<"linear" | "circle" | "percent">("linear");

  useEffect(() => {
    void (async () => {
      try {
        const c = await localClient.getConfig();
        setContextBar(c.ui?.chat.context_bar === "circle" ? "circle" : c.ui?.chat.context_bar === "percent" ? "percent" : "linear");
      } catch {
        /* keep default */
      }
    })();
  }, []);

  const saveContextBar = async (v: "linear" | "circle" | "percent") => {
    setContextBar(v);
    useChatStore.getState().setChatSettings({ contextBar: v });
    try {
      await localClient.patchConfig({ ui: { chat: { context_bar: v } } } as never);
    } catch {
      /* optimistic */
    }
  };

  return (
    <SettingsPage title="Appearance" lead="How Flowr looks and feels. Colour themes and custom fonts are on the way.">
      <SettingsSection label="Theme">
        <SettingsRow
          title="Colour mode"
          description="Auto follows your computer's light or dark setting."
          control={
            <Segmented
              ariaLabel="Colour mode"
              value={theme}
              onChange={setTheme}
              options={[
                { value: "auto", label: "Auto", icon: <Monitor className="h-3.5 w-3.5" strokeWidth={2} /> },
                { value: "dark", label: "Dark", icon: <Moon className="h-3.5 w-3.5" strokeWidth={2} /> },
                { value: "light", label: "Light", icon: <Sun className="h-3.5 w-3.5" strokeWidth={2} /> },
              ]}
            />
          }
        />
        <SettingsRow
          title="Accent colour"
          description="Used for buttons, switches and selections."
          control={
            <div className="flex items-center gap-2" role="group" aria-label="Accent colour">
              {ACCENTS.map((a) => {
                const active = accent === a.id;
                return (
                  <Tooltip key={a.id} content={a.label} ignoreSuppression>
                    <button
                      type="button"
                      aria-label={a.label}
                      aria-pressed={active}
                      onClick={() => setAccent(a.id)}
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
        <SettingsRow
          title="Interface scale"
          description="Makes the whole interface larger or smaller."
          control={<Slider ariaLabel="Interface scale" value={scale} min={90} max={125} step={5} onChange={setScale} valueText={`${scale}%`} />}
        />
        <SettingsRow
          title="Text size"
          description="Size of text in notes, lists and the sidebar."
          control={<Slider ariaLabel="Text size" value={textSize} min={12} max={20} step={1} onChange={setTextSize} valueText={`${textSize}px`} />}
        />
        <SettingsRow
          title="Preview"
          description="How your notes will read."
          control={
            <p
              className={cn("max-w-[300px] leading-[1.5] text-[var(--bone-90)]", font === "serif" ? "font-display" : "font-sans")}
              style={{ fontSize: `${textSize}px` }}
            >
              The quick brown fox jumps over the lazy dog.
            </p>
          }
        />
      </SettingsSection>

      <SettingsSection label="Chat">
        <SettingsRow
          title="Context meter"
          description="How context usage is shown in the message bar: a bar, a ring, or a percentage pill."
          control={
            <Segmented
              ariaLabel="Context meter shape"
              value={contextBar}
              onChange={(v) => void saveContextBar(v)}
              options={[
                { value: "linear", label: "Linear", icon: <Minus className="h-3.5 w-3.5" strokeWidth={2} /> },
                { value: "circle", label: "Circular", icon: <Circle className="h-3.5 w-3.5" strokeWidth={2} /> },
                { value: "percent", label: "Percentage", icon: <Percent className="h-3.5 w-3.5" strokeWidth={2} /> },
              ]}
            />
          }
        />
      </SettingsSection>

      <SettingsSection label="Interface">
        <SettingsRow
          title="App font"
          description="Typeface used across the interface."
          control={
            <Segmented
              ariaLabel="App font"
              value={font}
              onChange={setFont}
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
              value={density}
              onChange={setDensity}
              options={[
                { value: "comfortable", label: "Comfortable", icon: <Rows3 className="h-3.5 w-3.5" strokeWidth={2} /> },
                { value: "compact", label: "Compact", icon: <AlignJustify className="h-3.5 w-3.5" strokeWidth={2} /> },
              ]}
            />
          }
        />
        <SettingsToggleRow
          title="Reduce motion"
          description="Turn off popup and sidebar animations."
          checked={reduceMotion}
          onChange={setReduceMotion}
        />
      </SettingsSection>

      <SettingsNote>These options are a preview — they don&apos;t change the app yet.</SettingsNote>
    </SettingsPage>
  );
}
