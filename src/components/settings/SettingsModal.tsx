"use client";

import { useEffect, useState } from "react";
import { Cpu, FolderOpen, KeyRound, X } from "lucide-react";
import { useStore } from "@/data/store";
import { Portal } from "@/components/layout/Portal";
import { cn } from "@/lib/utils";
import { ProvidersPage } from "./ProvidersPage";
import { ModelPage } from "./ModelPage";
import { VaultPage } from "./VaultPage";

/** Settings window — same look as Flowr popups, laid out as a big card with a left nav. */

type Tab = "providers" | "model" | "vault";

const TABS: Array<{ id: Tab; label: string; icon: typeof KeyRound }> = [
  { id: "providers", label: "Providers", icon: KeyRound },
  { id: "model", label: "Model", icon: Cpu },
  { id: "vault", label: "Vault", icon: FolderOpen },
];

export function SettingsModal() {
  const modal = useStore((s) => s.modal);
  const closeModal = useStore((s) => s.closeModal);
  const [tab, setTab] = useState<Tab>(() => {
    if (modal && modal.kind === "settings" && (modal.tab === "providers" || modal.tab === "model" || modal.tab === "vault")) {
      return modal.tab;
    }
    return "providers";
  });

  const open = !!modal && modal.kind === "settings";

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeModal();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, closeModal]);

  if (!open) return null;

  return (
    <Portal>
      <div className="fixed inset-0 z-[400] flex items-center justify-center p-5">
        <div className="flowr-popup-backdrop absolute inset-0 bg-black/55 backdrop-blur-[3px]" onClick={closeModal} />
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Settings"
          className="flowr-popup-card relative flex h-[min(690px,calc(100vh-40px))] w-full max-w-[940px] overflow-hidden rounded-[28px] border border-[var(--bone-10)] bg-[var(--sys-color)] shadow-[0_28px_70px_rgba(0,0,0,0.55)]"
        >
          <nav className="flex w-[200px] shrink-0 flex-col gap-1 border-r border-[var(--bone-8)] p-4">
            <div className="px-3 pb-4 pt-2 font-display text-[22px] leading-none text-[var(--bone-100)]">Settings</div>
            {TABS.map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={cn(
                    "flex items-center gap-2.5 rounded-[10px] px-3 py-2 text-left text-[14px] transition-colors duration-150",
                    active
                      ? "bg-[var(--bone-10)] text-[var(--bone-100)]"
                      : "text-[var(--bone-60)] hover:bg-[var(--bone-5)] hover:text-[var(--bone-100)]",
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                  {t.label}
                </button>
              );
            })}
          </nav>

          <div className="relative min-w-0 flex-1">
            <button
              type="button"
              onClick={closeModal}
              aria-label="Close settings"
              className="absolute right-4 top-4 z-10 flex h-8 w-8 items-center justify-center rounded-full border border-[var(--bone-10)] bg-[var(--bone-5)] text-[var(--bone-60)] transition-colors duration-150 hover:border-[var(--bone-30)] hover:text-[var(--bone-100)]"
            >
              <X className="h-4 w-4" strokeWidth={2} />
            </button>
            <div className="h-full overflow-y-auto p-7 pr-12">
              {tab === "providers" ? <ProvidersPage /> : null}
              {tab === "model" ? <ModelPage /> : null}
              {tab === "vault" ? <VaultPage /> : null}
            </div>
          </div>
        </div>
      </div>
    </Portal>
  );
}
