"use client";

import { useEffect, useState } from "react";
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
 * Settings window — a large popup-style card: left nav grouped into
 * General / AI / Vault / App, page content on the right.
 */

interface NavItem {
  id: SettingsTab;
  label: string;
  icon: typeof Settings2;
  Page: () => React.ReactNode;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

const NAV: NavGroup[] = [
  {
    label: "General",
    items: [
      { id: "general", label: "General", icon: Settings2, Page: GeneralPage },
      { id: "appearance", label: "Appearance", icon: Palette, Page: AppearancePage },
      { id: "notifications", label: "Notifications", icon: Bell, Page: NotificationsPage },
      { id: "shortcuts", label: "Shortcuts", icon: Keyboard, Page: ShortcutsPage },
    ],
  },
  {
    label: "AI",
    items: [
      { id: "models", label: "Models", icon: Cpu, Page: ModelsPage },
      { id: "providers", label: "Providers", icon: KeyRound, Page: ProvidersPage },
      { id: "personalization", label: "Personalization", icon: User, Page: PersonalizationPage },
      { id: "usage", label: "Usage", icon: BarChart3, Page: UsagePage },
    ],
  },
  {
    label: "Vault",
    items: [
      { id: "system", label: "System", icon: HardDrive, Page: SystemPage },
      { id: "machines", label: "Machines", icon: Monitor, Page: MachinesPage },
    ],
  },
  {
    label: "App",
    items: [{ id: "about", label: "About", icon: Info, Page: AboutPage }],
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

  const open = !!modal && modal.kind === "settings";

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) closeModal();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, closeModal]);

  if (!open) return null;

  const current = ALL_ITEMS.find((i) => i.id === tab) ?? ALL_ITEMS[0];
  const Page = current.Page;

  return (
    <Portal>
      <div className="fixed inset-0 z-[400] flex items-center justify-center p-5">
        <div className="flowr-popup-backdrop absolute inset-0 bg-black/55 backdrop-blur-[3px]" onClick={closeModal} />
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Settings"
          className="flowr-popup-card relative flex h-[min(700px,calc(100vh-40px))] w-full max-w-[1000px] overflow-hidden rounded-[28px] border border-[var(--bone-10)] bg-[var(--sys-color)] shadow-[0_28px_70px_rgba(0,0,0,0.55)]"
        >
          <nav className="flex w-[220px] shrink-0 flex-col overflow-y-auto border-r border-[var(--bone-8)] px-3.5 pb-4 pt-6">
            <div className="px-3 pb-3 font-display text-[24px] leading-none tracking-[-0.01em] text-[var(--bone-100)]">Settings</div>
            {NAV.map((group, gi) => (
              <div key={group.label} className={cn(gi === 0 ? "mt-2" : "mt-4")}>
                <div className="px-3 pb-1.5 text-[11px] font-medium uppercase tracking-[0.09em] text-[var(--bone-35)]">{group.label}</div>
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
                          "flex h-9 w-full items-center gap-2.5 rounded-[10px] border px-3 text-left text-[13.5px] leading-none transition-[background-color,border-color,color] duration-150 ease-out",
                          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)]",
                          active
                            ? "border-[var(--brand-blue)] bg-[color-mix(in_srgb,var(--brand-blue)_20%,transparent)] font-medium text-white shadow-[inset_0_0_0_0.5px_var(--brand-blue)]"
                            : "border-transparent text-[var(--bone-60)] hover:bg-[var(--bone-6)] hover:text-[var(--bone-100)]",
                        )}
                      >
                        <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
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
              className="absolute right-4 top-4 z-10 flex h-8 w-8 items-center justify-center rounded-full border border-[var(--bone-10)] bg-[var(--bone-5)] text-[var(--bone-60)] transition-[background-color,border-color,color] duration-150 ease-out hover:border-[var(--bone-30)] hover:text-[var(--bone-100)]"
            >
              <X className="h-4 w-4" strokeWidth={2} />
            </button>
            <div key={tab} className="h-full overflow-y-auto px-8 py-7 pr-14">
              <Page />
            </div>
          </div>
        </div>
      </div>
    </Portal>
  );
}
