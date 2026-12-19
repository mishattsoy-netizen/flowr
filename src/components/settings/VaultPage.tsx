"use client";

import { useCallback, useEffect, useState } from "react";
import { FolderOpen, RefreshCw } from "lucide-react";
import { vaultClient } from "@/data/vaultClient";
import { localClient } from "@/data/localClient";

/** Settings → Vault: where the files live, reveal in file manager, rebuild the search index. */

const BTN =
  "inline-flex h-9 items-center justify-center gap-2 rounded-[10px] border border-[var(--bone-15)] bg-[var(--bone-5)] px-3.5 text-[13px] font-semibold text-[var(--bone-100)] transition-colors duration-150 hover:border-[var(--bone-30)] hover:bg-[var(--bone-10)] disabled:pointer-events-none disabled:opacity-40";
const BTN_PRIMARY =
  "inline-flex h-9 items-center justify-center gap-2 rounded-[10px] bg-[var(--brand-blue)] px-3.5 text-[13px] font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] transition-[background-color,filter] duration-150 hover:brightness-110 disabled:pointer-events-none disabled:opacity-40";

type Desk = { revealItem?: (p: string) => Promise<boolean> };

function errorText(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/failed to fetch|networkerror|load failed/i.test(msg)) return "Couldn't reach Flowr's local server.";
  return msg || "Something went wrong.";
}

export function VaultPage() {
  const [vaultPath, setVaultPath] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [stats, setStats] = useState<{ indexed: number; broken: number } | null>(null);
  const [busy, setBusy] = useState<"rebuild" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [canReveal, setCanReveal] = useState(false);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const cfg = await localClient.getConfig();
      setVaultPath(cfg.vaultPath);
    } catch (err) {
      // /api/local/config needs a vault; the path is the only thing shown here
      try {
        const boot = await vaultClient.bootstrap();
        setVaultPath(boot.vault.path);
      } catch {
        setLoadError(errorText(err));
      }
    }
  }, []);

  useEffect(() => {
    void load();
    if (typeof window !== "undefined") {
      const desk = (window as unknown as { flowrDesktop?: Desk }).flowrDesktop;
      setCanReveal(typeof desk?.revealItem === "function");
    }
  }, [load]);

  const reveal = async () => {
    if (!vaultPath) return;
    const desk = (window as unknown as { flowrDesktop?: Desk }).flowrDesktop;
    try {
      await desk?.revealItem?.(vaultPath);
    } catch (err) {
      setError(errorText(err));
    }
  };

  const rebuild = async () => {
    setBusy("rebuild");
    setError(null);
    try {
      const res = await vaultClient.rebuildIndex();
      setStats(res);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  if (loadError && !vaultPath) {
    return (
      <div className="space-y-3">
        <p className="text-[14px] text-[#e0796f]">{loadError}</p>
        <button type="button" className={BTN} onClick={() => void load()}>
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-7">
      <div>
        <h2 className="font-display text-[24px] leading-tight text-[var(--bone-100)]">Vault</h2>
        <p className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--bone-60)]">
          Your vault is an ordinary folder of plain files. Notes, tasks, canvases and settings stay readable in any editor — Flowr just keeps them in
          sync.
        </p>
      </div>

      <section>
        <div className="mb-2.5 text-[12px] font-medium uppercase tracking-[0.08em] text-[var(--bone-60)]">Location</div>
        <div className="flex items-center gap-3 rounded-[14px] border border-[var(--bone-10)] bg-[var(--bone-3)] px-4 py-3">
          <FolderOpen className="h-4 w-4 shrink-0 text-[var(--bone-60)]" strokeWidth={1.75} />
          <span className="min-w-0 flex-1 break-all font-mono text-[12.5px] text-[var(--bone-90)]">{vaultPath ?? "…"}</span>
          {canReveal ? (
            <button type="button" className={BTN} onClick={() => void reveal()}>
              Reveal in file manager
            </button>
          ) : null}
        </div>
      </section>

      <section>
        <div className="mb-2.5 text-[12px] font-medium uppercase tracking-[0.08em] text-[var(--bone-60)]">Search index</div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={BTN_PRIMARY} disabled={busy === "rebuild"} onClick={() => void rebuild()}>
            <RefreshCw className={`h-3.5 w-3.5 ${busy === "rebuild" ? "animate-spin" : ""}`} strokeWidth={2} />
            {busy === "rebuild" ? "Rebuilding…" : "Rebuild index"}
          </button>
          <span className="text-[13px] text-[var(--bone-60)]">
            {stats
              ? `Index rebuilt · ${stats.indexed} ${stats.indexed === 1 ? "entry" : "entries"}${stats.broken > 0 ? ` · ${stats.broken} unreadable` : ""}`
              : "Rebuild if search misses notes or after editing files by hand."}
          </span>
        </div>
        <p className="mt-3 text-[12.5px] leading-relaxed text-[var(--bone-60)]">
          The index lives in <span className="font-mono">.flowr/index.sqlite</span> and is disposable — Flowr recreates it from the files on disk.
        </p>
      </section>

      {error ? (
        <p role="alert" className="text-[13px] text-[#e0796f]">
          {error}
        </p>
      ) : null}
    </div>
  );
}
