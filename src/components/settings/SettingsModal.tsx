"use client";

import { useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  Bell,
  Cpu,
  HardDrive,
  Info,
  KeyRound,
  Keyboard,
  Monitor,
  Palette,
  Search,
  Settings2,
  User,
  X,
} from "lucide-react";
import { useStore } from "@/data/store";
import { Portal } from "@/components/layout/Portal";
import { cn } from "@/lib/utils";
import { AboutPage } from "./AboutPage";
import { AppearancePage } from "./AppearancePage";
import { GeneralPage } from "./GeneralPage";
import { MachinesPage } from "./MachinesPage";
import { ModelsPage } from "./ModelsPage";
import { NotificationsPage } from "./NotificationsPage";
import { PersonalizationPage } from "./PersonalizationPage";
import { ProvidersPage } from "./ProvidersPage";
import { ShortcutsPage } from "./ShortcutsPage";
import { SystemPage } from "./SystemPage";
import { UsagePage } from "./UsagePage";
import { DEFAULT_SETTINGS_TAB } from "./catalog";
import { flattenHits, searchNav, type SearchHit } from "./settingsSearch";
import type { SettingsTab } from "@/data/store.types";

/**
 * Settings window — a large popup-style card. Left column is darker than the
 * page: title, search field, grouped nav (General / AI / Vault / App). Right
 * column scrolls the active page.
 */

interface NavItem {
  id: SettingsTab;
  label: string;
  icon: typeof Settings2;
  Page: () => React.ReactNode;
  /** control labels + synonyms on this page so search ("zoom", "dark", "budget") finds it */
  terms: string[];
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

const NAV: NavGroup[] = [
  {
    label: "General",
    items: [
      {
        id: "general",
        label: "General",
        icon: Settings2,
        Page: GeneralPage,
        terms: [
          "Your name", "Profile", "Language", "When Flowr opens", "Startup", "Confirm before deleting",
          "Delete confirmation", "Search engine", "Web search", "Browser",
          "Process style", "Chat", "Cancel unanswered cards", "Unanswered",
        ],
      },
      {
        id: "appearance",
        label: "Appearance",
        icon: Palette,
        Page: AppearancePage,
        terms: [
          "Theme", "Colour mode", "Color mode", "Dark", "Light", "Auto", "Accent colour", "Accent color",
          "Chat font", "Serif", "Sans", "Sidebar density", "Comfortable", "Compact", "Reduce motion",
          "Interface scale", "Zoom", "Text size", "Size", "Preview", "Context meter", "Resolved tool cards", "Tool cards",
        ],
      },
      {
        id: "notifications",
        label: "Notifications",
        icon: Bell,
        Page: NotificationsPage,
        terms: [
          "Activity island", "Desktop notifications", "Desktop", "Task reminders", "Reminders",
          "Remind me", "When an AI task finishes", "Test notification", "Alerts",
        ],
      },
      {
        id: "shortcuts",
        label: "Shortcuts",
        icon: Keyboard,
        Page: ShortcutsPage,
        terms: [
          "Keyboard shortcuts", "Hotkeys", "Bindings", "Keycaps", "Command palette", "Search",
          "Open settings", "Toggle sidebar", "New note", "New design page", "New task", "Split view",
          "AI chat", "Chat navigation",
        ],
      },
    ],
  },
  {
    label: "AI",
    items: [
      {
        id: "models",
        label: "Models",
        icon: Cpu,
        Page: ModelsPage,
        terms: [
          "Default model", "Fallback chain", "Fallback", "Temperature", "Creativity", "Max retries",
          "Retries", "Wait before retrying", "Local model", "Ollama", "LM Studio", "Context window",
          "Context window override", "Auto-compress at", "Compress", "Shared tools", "Tools",
          "Vision (images)", "Whisper model", "Spoken language", "Audio", "Video", "PDF / files",
          "Media transcription", "Max media duration", "Model picker in chats", "Capability icons",
          "Sort models", "Advanced", "Overrides", "Model capabilities override",
        ],
      },
      {
        id: "providers",
        label: "Providers",
        icon: KeyRound,
        Page: ProvidersPage,
        terms: [
          "API keys", "API key", "Ollama", "LM Studio", "OpenRouter", "Gemini", "Brave", "Exa",
          "Tavily", "Firecrawl", "SearXNG", "Connected", "Web search", "Browse all providers",
        ],
      },
      {
        id: "personalization",
        label: "Personalization",
        icon: User,
        Page: PersonalizationPage,
        terms: [
          "About you", "Custom instructions", "Instructions for the AI", "Memories Flowr learns",
          "Memory", "Persona", "AI",
        ],
      },
      {
        id: "usage",
        label: "Usage",
        icon: BarChart3,
        Page: UsagePage,
        terms: [
          "Spend budget", "Budget", "Warn me at 80%", "Provider quota", "OpenRouter credits",
          "Tokens over time", "Tokens per period", "By model", "Requests", "Est. cost", "Spending", "Cost",
        ],
      },
    ],
  },
  {
    label: "Vault",
    items: [
      {
        id: "system",
        label: "System",
        icon: HardDrive,
        Page: SystemPage,
        terms: [
          "Vault folder", "Data folder", "Vaults", "Add or create a vault", "Remove vault", "Delete vault", "Vault to open on app start", "Last opened", "Default vault", "Vault files", "Files",
          "Disk space", "Storage", "Search index", "Rebuild index", "Config file",
          "Clear local cache", "Cache", "Shell", "Approval mode", "Allowed commands",
          "Denied commands", "Shell command timeout", "Timeout", "Shell log", "Export diagnostics",
          "Maintenance", "Reliability",
        ],
      },
      {
        id: "machines",
        label: "Machines",
        icon: Monitor,
        Page: MachinesPage,
        terms: ["Sync", "Synced folder", "Git repository", "Your computers", "Devices", "Computers", "iCloud", "Dropbox"],
      },
    ],
  },
  {
    label: "App",
    items: [{
      id: "about",
      label: "About",
      icon: Info,
      Page: AboutPage,
      terms: ["Version", "Check for updates", "Install updates automatically", "Auto-update", "Update channel", "Links", "GitHub", "Bug report", "Docs", "Licence", "License"],
    }],
  },
];

const ALL_ITEMS = NAV.flatMap((g) => g.items);

function isTab(id: unknown): id is SettingsTab {
  return ALL_ITEMS.some((i) => i.id === id);
}

export function SettingsModal() {
  const modal = useStore((s) => s.modal);
  const closeModal = useStore((s) => s.closeModal);
  const [tab, setTab] = useState<SettingsTab>(() => {
    if (modal && modal.kind === "settings" && isTab(modal.tab)) return modal.tab;
    return isTab(DEFAULT_SETTINGS_TAB) ? DEFAULT_SETTINGS_TAB : "general";
  });
  const [query, setQuery] = useState("");
  const [hi, setHi] = useState(0);

  const open = !!modal && modal.kind === "settings";

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) closeModal();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, closeModal]);

  const filtered = useMemo(() => searchNav(NAV, query), [query]);
  const hits = useMemo(() => flattenHits(filtered), [filtered]);
  const searching = query.trim().length > 0;

  useEffect(() => { setHi(0); }, [query]);

  const pick = (hit: SearchHit<NavItem> | undefined) => {
    if (!hit) return;
    setTab(hit.id);
    setQuery("");
  };

  if (!open) return null;

  const current = ALL_ITEMS.find((i) => i.id === tab) ?? ALL_ITEMS[0];
  const Page = current.Page;

  return (
    <Portal>
      <div className="fixed inset-0 z-[400] flex items-center justify-center p-5">
        <div className="flowr-popup-backdrop absolute inset-0 bg-black/60" onClick={closeModal} />
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Settings"
          className="flowr-popup-card relative flex h-[min(700px,calc(100vh-40px))] w-full max-w-[1000px] overflow-hidden rounded-[28px] border border-[var(--bone-10)] bg-[var(--surface-nested)] shadow-[0_28px_70px_rgba(0,0,0,0.55)]"
        >
          <nav className="flex w-[232px] shrink-0 flex-col overflow-y-auto bg-[color-mix(in_srgb,#000_32%,var(--sys-color))] px-3 pb-4 pt-6">
            <div className="px-3 pb-1 font-display text-[24px] leading-none tracking-[-0.01em] text-[var(--bone-100)]">Settings</div>

            <label className="relative mx-1 mb-3 mt-4 block">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--bone-35)]"
                strokeWidth={2}
              />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    e.nativeEvent.stopImmediatePropagation();
                    setQuery("");
                  } else if (e.key === "ArrowDown" && hits.length > 0) {
                    e.preventDefault();
                    setHi((h) => (h + 1) % hits.length);
                  } else if (e.key === "ArrowUp" && hits.length > 0) {
                    e.preventDefault();
                    setHi((h) => (h - 1 + hits.length) % hits.length);
                  } else if (e.key === "Enter" && hits.length > 0) {
                    e.preventDefault();
                    pick(hits[Math.min(hi, hits.length - 1)]);
                  }
                }}
                placeholder="Search settings"
                aria-label="Search settings"
                spellCheck={false}
                autoComplete="off"
                className="h-9 w-full rounded-[10px] bg-[var(--bone-6)] pl-8 pr-2.5 text-[13px] text-[var(--bone-100)] outline-none transition-colors duration-75 placeholder:text-[var(--bone-35)] hover:bg-[var(--bone-10)] focus:ring-1 focus:ring-[var(--brand-blue)]"
              />
            </label>

            {filtered.length === 0 ? (
              <div className="px-3 py-3 text-[13px] leading-[1.5] text-[var(--bone-35)]">No settings match “{query.trim()}”.</div>
            ) : null}

            {filtered.map((group, gi) => (
              <div key={group.label} className={cn(gi === 0 ? "mt-1" : "mt-4")}>
                <div className="px-3 pb-1.5 text-[12.5px] font-semibold text-[var(--bone-35)]">{group.label}</div>
                <div className="flex flex-col gap-0.5">
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active = item.id === tab;
                    const isHi = searching && hits[hi]?.id === item.id;
                    const hasHints = item.hints.length > 0;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-current={active ? "page" : undefined}
                        onClick={() => pick(item)}
                        className={cn(
                          "flex w-full items-center gap-2.5 rounded-[9px] px-2.5 text-left text-[14px] transition-colors duration-75 ease-out",
                          hasHints ? "py-2" : "h-9",
                          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)]",
                          active
                            ? "bg-[var(--bone-10)] font-medium text-[var(--bone-100)]"
                            : isHi
                              ? "bg-[var(--hover-bg)] text-[var(--bone-100)]"
                              : "text-[var(--bone-60)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]",
                        )}
                      >
                        <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={2} />
                        <span className="min-w-0 flex-1">
                          <span className="block leading-[18px]">{item.label}</span>
                          {hasHints && (
                            <span className="mt-0.5 block truncate text-[12px] leading-[16px] text-[var(--bone-35)]">
                              {item.hints.join(" · ")}
                            </span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>

          <div className="relative min-w-0 flex-1">
            <button
              type="button"
              onClick={closeModal}
              aria-label="Close settings"
              className="absolute right-4 top-4 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-[var(--bone-6)] text-[var(--bone-60)] transition-colors duration-100 ease-out hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)]"
            >
              <X className="h-4 w-4" strokeWidth={2} />
            </button>
            <div key={tab} className="flowr-settings-scroll h-full overflow-y-auto overscroll-contain px-8 py-7 pr-14">
              <Page />
            </div>
          </div>
        </div>
      </div>
    </Portal>
  );
}