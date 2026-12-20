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
  /** extra search terms so "memory", "temperature", "key"… find their page */
  keywords: string;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

const NAV: NavGroup[] = [
  {
    label: "General",
    items: [
      { id: "general", label: "General", icon: Settings2, Page: GeneralPage, keywords: "name language launch startup opening delete confirm" },
      { id: "appearance", label: "Appearance", icon: Palette, Page: AppearancePage, keywords: "theme colour color accent dark light scale text size font density motion" },
      { id: "notifications", label: "Notifications", icon: Bell, Page: NotificationsPage, keywords: "desktop alerts reminders task due" },
      { id: "shortcuts", label: "Shortcuts", icon: Keyboard, Page: ShortcutsPage, keywords: "keys keyboard hotkeys bindings keycaps" },
    ],
  },
  {
    label: "AI",
    items: [
      { id: "models", label: "Models", icon: Cpu, Page: ModelsPage, keywords: "default fallback temperature creativity retries delay favourite picker compress auto-compress context" },
      { id: "providers", label: "Providers", icon: KeyRound, Page: ProvidersPage, keywords: "api key ollama lm studio openrouter gemini brave exa tavily firecrawl searxng connected web search" },
      { id: "personalization", label: "Personalization", icon: User, Page: PersonalizationPage, keywords: "instructions about you memory brain persona ai" },
      { id: "usage", label: "Usage", icon: BarChart3, Page: UsagePage, keywords: "spending cost tokens requests budget chart model usage" },
    ],
  },
  {
    label: "Vault",
    items: [
      { id: "system", label: "System", icon: HardDrive, Page: SystemPage, keywords: "files folder storage disk space index rebuild reveal erase data vault" },
      { id: "machines", label: "Machines", icon: Monitor, Page: MachinesPage, keywords: "sync computers git icloud dropbox onedrive devices" },
    ],
  },
  {
    label: "App",
    items: [{ id: "about", label: "About", icon: Info, Page: AboutPage, keywords: "version updates github bug report licence license docs" }],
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

  const open = !!modal && modal.kind === "settings";

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) closeModal();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, closeModal]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return NAV;
    return NAV.map((g) => ({ ...g, items: g.items.filter((i) => `${i.label} ${i.keywords}`.toLowerCase().includes(q)) })).filter((g) => g.items.length > 0);
  }, [query]);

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
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-current={active ? "page" : undefined}
                        onClick={() => setTab(item.id)}
                        className={cn(
                          "flex h-9 w-full items-center gap-2.5 rounded-[9px] px-2.5 text-left text-[14px] leading-none transition-colors duration-75 ease-out",
                          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)]",
                          active
                            ? "bg-[var(--bone-10)] font-medium text-[var(--bone-100)]"
                            : "text-[var(--bone-60)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]",
                        )}
                      >
                        <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={2} />
                        {item.label}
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