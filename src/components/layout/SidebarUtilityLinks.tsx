"use client";

import { useEffect, useState } from "react";
import { Plug, Search } from "lucide-react";
import { useStore } from "@/data/store";
import { cn } from "@/lib/utils";
import { currentPlatform, formatShortcut, type Platform } from "@/lib/platform";

/**
 * Two quiet rows above the profile box: Search (opens the command palette,
 * with the OS-correct shortcut hint) and Plugins (opens the full Plugins page).
 */

const ROW =
  "flex h-8 w-full items-center gap-2.5 rounded-[10px] px-2.5 text-left text-[13px] leading-none text-[var(--bone-60)] transition-[background-color,color] duration-150 ease-out hover:bg-[var(--bone-6)] hover:text-[var(--bone-100)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)]";

export function SidebarUtilityLinks({ collapsed }: { collapsed: boolean }) {
  const toggleCommandPalette = useStore((s) => s.toggleCommandPalette);
  const setActiveEntityId = useStore((s) => s.setActiveEntityId);
  const activeEntityId = useStore((s) => s.activeEntityId);

  const [platform, setPlatform] = useState<Platform>("windows");
  useEffect(() => {
    setPlatform(currentPlatform());
  }, []);

  const pluginsActive = activeEntityId === "plugins";
  const searchHint = formatShortcut(["Mod", "K"], platform);

  if (collapsed) {
    return (
      <div className="mt-auto flex w-full flex-col items-center gap-1 border-t border-[var(--bone-6)] pb-1 pt-2">
        <button
          type="button"
          title={`Search (${searchHint})`}
          aria-label="Search"
          onClick={() => toggleCommandPalette()}
          className="flex h-9 w-9 items-center justify-center rounded-[10px] text-[var(--bone-60)] transition-colors duration-150 hover:bg-[var(--app-dark)] hover:text-[var(--bone-100)]"
        >
          <Search className="h-4 w-4" strokeWidth={1.75} />
        </button>
        <button
          type="button"
          title="Plugins"
          aria-label="Plugins"
          onClick={() => setActiveEntityId("plugins")}
          className={cn(
            "flex h-9 w-9 items-center justify-center rounded-[10px] transition-colors duration-150 hover:bg-[var(--app-dark)] hover:text-[var(--bone-100)]",
            pluginsActive ? "bg-[var(--app-dark)] text-[var(--bone-100)]" : "text-[var(--bone-60)]",
          )}
        >
          <Plug className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </div>
    );
  }

  return (
    <div className="mx-[10px] mb-2 mt-auto border-t border-[var(--bone-6)] pt-2">
      <button type="button" onClick={() => toggleCommandPalette()} className={ROW} aria-label={`Search (${searchHint})`}>
        <Search className="h-4 w-4 shrink-0" strokeWidth={1.75} />
        <span className="min-w-0 flex-1 truncate">Search</span>
        <span className="shrink-0 font-mono text-[10.5px] text-[var(--bone-35)]">{searchHint}</span>
      </button>
      <button
        type="button"
        onClick={() => setActiveEntityId("plugins")}
        aria-current={pluginsActive ? "page" : undefined}
        className={cn(ROW, pluginsActive && "bg-[var(--bone-6)] text-[var(--bone-100)]")}
      >
        <Plug className="h-4 w-4 shrink-0" strokeWidth={1.75} />
        <span className="min-w-0 flex-1 truncate">Plugins</span>
      </button>
    </div>
  );
}
