"use client";

import { Tooltip } from "@/components/layout/Tooltip"
import { useEffect, useState } from "react";
import { Plug, Search } from "lucide-react";
import { useStore } from "@/data/store";
import { cn } from "@/lib/utils";
import { currentPlatform, type Platform } from "@/lib/platform";
import { bindingLabel, SHORTCUTS_CHANGED_EVENT } from "@/lib/shortcuts";

/**
 * Two rows above the profile box, styled exactly like the other sidebar
 * buttons (New Page / Home): Search opens the command palette with the
 * OS-correct hint, Plugins switches to the Plugins page.
 */

const ROW =
  "sidebar-item-row flex h-8 w-full cursor-pointer select-none items-center rounded-[7px] pl-[10px] pr-[4px] text-[var(--bone-70)] transition-colors duration-100 hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)]";

export function SidebarUtilityLinks({ collapsed }: { collapsed: boolean }) {
  const toggleCommandPalette = useStore((s) => s.toggleCommandPalette);
  const setActiveEntityId = useStore((s) => s.setActiveEntityId);
  const activeEntityId = useStore((s) => s.activeEntityId);

  const [platform, setPlatform] = useState<Platform>("windows");
  const [hintTick, setHintTick] = useState(0);
  useEffect(() => {
    setPlatform(currentPlatform());
    const onChanged = () => setHintTick((t) => t + 1);
    window.addEventListener(SHORTCUTS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(SHORTCUTS_CHANGED_EVENT, onChanged);
  }, []);

  const pluginsActive = activeEntityId === "plugins";
  // Current binding for the command palette (default Ctrl+Space; editable in Settings → Shortcuts).
  const searchHint = hintTick >= 0 ? bindingLabel("commandPalette", undefined, platform) : "";

  if (collapsed) {
    return (
      <div className="sidebar-fade-in mt-auto flex w-full flex-col items-center gap-1 px-3 pt-1">
        <div className="mb-1 h-px w-10 shrink-0 rounded-full bg-[var(--bone-15)]" aria-hidden="true" />
        <Tooltip content={`Search (${searchHint})`} delay={300}>
          <button
            type="button"
            aria-label="Search"
            onClick={() => toggleCommandPalette()}
            className="sidebar-item-row flex h-10 w-10 items-center justify-center rounded-[10px] border border-transparent text-[var(--bone-70)] transition-colors duration-150 hover:bg-[var(--bone-6)] hover:text-[var(--bone-100)]"
          >
            <Search strokeWidth={2} className="w-[18px] h-[18px]" />
          </button>
        </Tooltip>
        <Tooltip content="Plugins" delay={300}>
          <button
            type="button"
            aria-label="Plugins"
            aria-current={pluginsActive ? "page" : undefined}
            onClick={() => setActiveEntityId("plugins")}
            className={cn(
              "sidebar-item-row flex h-10 w-10 items-center justify-center rounded-[10px] border border-transparent transition-colors duration-150 hover:bg-[var(--bone-6)] hover:text-[var(--bone-100)]",
              pluginsActive ? "bg-[var(--bone-10)] text-[var(--bone-100)]" : "text-[var(--bone-70)]",
            )}
          >
            <Plug strokeWidth={2} className="w-[18px] h-[18px]" />
          </button>
        </Tooltip>
      </div>
    );
  }

  return (
    <div className="mx-[10px] mb-1 mt-auto flex flex-col gap-[1px] border-t border-[var(--bone-6)] pb-1 pt-2">
      <button type="button" onClick={() => toggleCommandPalette()} className={ROW} aria-label={`Search (${searchHint})`}>
        <span className="flex w-[18px] shrink-0 items-center justify-center">
          <Search strokeWidth={2} className="w-[18px] h-[18px]" />
        </span>
        <span className="ml-[7px] flex-1 truncate text-left text-[15px] tracking-wide">Search</span>
        <span className="shrink-0 pr-1 font-mono text-[11.5px] font-normal text-[var(--bone-35)]">{searchHint}</span>
      </button>
      <button
        type="button"
        onClick={() => setActiveEntityId("plugins")}
        aria-current={pluginsActive ? "page" : undefined}
        className={cn(ROW, pluginsActive && "bg-[var(--bone-10)] text-[var(--bone-100)]")}
      >
        <span className="flex w-[18px] shrink-0 items-center justify-center">
          <Plug strokeWidth={2} className="w-[18px] h-[18px]" />
        </span>
        <span className="ml-[7px] flex-1 truncate text-left text-[15px] tracking-wide">Plugins</span>
      </button>
    </div>
  );
}