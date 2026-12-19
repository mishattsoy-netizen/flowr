"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useStore } from "@/data/store";
import { vaultClient, type VaultStats } from "@/data/vaultClient";
import { formatBytes } from "./catalog";
import { SettingsButton, SettingsPage, SettingsRow, SettingsSection } from "./kit";

/**
 * Settings → System: where files live, storage use, the search index and
 * danger actions. Reveal / rebuild / erase are wired; storage numbers come from
 * /api/vault/stats.
 */

type Desk = { revealItem?: (p: string) => Promise<boolean> };

function errorText(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/failed to fetch|networkerror|load failed/i.test(msg)) return "Couldn't reach Flowr's local server.";
  return msg || "Something went wrong.";
}

function Bar({ pct }: { pct: number }) {
  return (
    <span className="block h-1.5 w-[200px] overflow-hidden rounded-full bg-[var(--bone-10)]" aria-hidden="true">
      <span className="block h-full rounded-full bg-[var(--brand-blue)]" style={{ width: `${Math.max(2, Math.min(100, pct))}%` }} />
    </span>
  );
}

export function SystemPage() {
  const [vaultPath, setVaultPath] = useState<string | null>(null);
  const [stats, setStats] = useState<VaultStats | null>(null);
  const [indexResult, setIndexResult] = useState<{ indexed: number; broken: number } | null>(null);
  const [busy, setBusy] = useState<"rebuild" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [canReveal, setCanReveal] = useState(false);

  const openModal = useStore((s) => s.openModal);

  const load = useCallback(async () => {
    try {
      const [boot, st] = await Promise.all([
        vaultClient.bootstrap(),
        vaultClient.stats().catch(() => null),
      ]);
      setVaultPath(boot.vault.path);
      if (st) setStats(st);
    } catch (err) {
      setError(errorText(err));
    }
  }, []);

  useEffect(() => {
    void load();
    if (typeof window !== "undefined") {
      const desk = (window as unknown as { flowrDesktop?: Desk }).flowrDesktop;
      setCanReveal(typeof desk?.revealItem === "function");
    }
  }, [load]);

  const reveal = async (target: string) => {
    const desk = (window as unknown as { flowrDesktop?: Desk }).flowrDesktop;
    try {
      await desk?.revealItem?.(target);
    } catch (err) {
      setError(errorText(err));
    }
  };

  const rebuild = async () => {
    setBusy("rebuild");
    setError(null);
    try {
      const res = await vaultClient.rebuildIndex();
      setIndexResult(res);
      void load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const vaultDir = vaultPath ?? "";
  const sep = vaultDir.includes("\\") ? "\\" : "/";
  const join = (rel: string) => (vaultDir ? `${vaultDir}${sep}${rel}` : "");
  const diskUsedPct = stats && stats.totalBytes > 0 ? ((stats.totalBytes - stats.freeBytes) / stats.totalBytes) * 100 : 0;

  return (
    <SettingsPage title="System" lead="Your vault is an ordinary folder of plain files. Here you can find it, see how much space it uses and run maintenance.">
      <SettingsSection label="Files">
        <SettingsRow
          title="Vault folder"
          description={<span className="break-all font-mono text-[11.5px] text-[var(--bone-60)]">{vaultDir || "…"}</span>}
          control={
            <SettingsButton variant="secondary" disabled={!canReveal || !vaultDir} onClick={() => void reveal(vaultDir)}>
              Reveal
            </SettingsButton>
          }
        />
        <SettingsRow
          title="Config file"
          description={
            <>
              <span className="font-mono text-[11.5px]">flowr.yaml</span> — vault name, default model and web search settings.
            </>
          }
          control={
            <SettingsButton variant="secondary" disabled={!canReveal || !vaultDir} onClick={() => void reveal(join("flowr.yaml"))}>
              Show file
            </SettingsButton>
          }
        />
        <SettingsRow
          title="Data folder"
          description={
            <>
              <span className="font-mono text-[11.5px]">.flowr</span> — local keys, the search index and cache.
            </>
          }
          control={
            <SettingsButton variant="secondary" disabled={!canReveal || !vaultDir} onClick={() => void reveal(join(".flowr"))}>
              Reveal
            </SettingsButton>
          }
        />
      </SettingsSection>

      <SettingsSection label="Storage">
        <SettingsRow
          title="Vault files"
          description="Notes, canvases, tasks, chats, brain, skills and attachments."
          control={<span className="text-[13px] tabular-nums text-[var(--bone-90)]">{stats ? formatBytes(stats.vaultBytes) : "…"}</span>}
        />
        <SettingsRow
          title="Search index"
          description="Disposable — Flowr rebuilds it from your files whenever needed."
          control={<span className="text-[13px] tabular-nums text-[var(--bone-90)]">{stats ? formatBytes(stats.indexBytes) : "…"}</span>}
        />
        <SettingsRow
          title="Disk space"
          description={
            stats && stats.totalBytes > 0
              ? `${formatBytes(stats.freeBytes)} free of ${formatBytes(stats.totalBytes)} on this drive`
              : "Free space on the drive that holds the vault."
          }
          control={<Bar pct={diskUsedPct} />}
        />
      </SettingsSection>

      <SettingsSection label="Search index">
        <SettingsRow
          title="Rebuild index"
          description={
            indexResult
              ? `Done — ${indexResult.indexed} ${indexResult.indexed === 1 ? "entry" : "entries"} indexed${indexResult.broken > 0 ? `, ${indexResult.broken} unreadable` : ""}.`
              : "Rebuild if search misses notes or after editing files by hand."
          }
          control={
            <SettingsButton variant="secondary" disabled={busy === "rebuild"} onClick={() => void rebuild()}>
              <RefreshCw className={`h-3.5 w-3.5 ${busy === "rebuild" ? "animate-spin" : ""}`} strokeWidth={2} />
              {busy === "rebuild" ? "Rebuilding…" : "Rebuild index"}
            </SettingsButton>
          }
        />
      </SettingsSection>

      <SettingsSection label="Danger zone" tone="danger">
        <SettingsRow
          title={<span className="text-[#e0796f]">Erase all data</span>}
          description="Delete every note, canvas, task, chat, memory and saved key in this vault. This cannot be undone."
          control={
            <SettingsButton variant="danger" onClick={() => openModal({ kind: "deleteAllDataConfirm" })}>
              Erase all data…
            </SettingsButton>
          }
        />
      </SettingsSection>

      {error ? (
        <p role="alert" className="text-[13px] text-[#e0796f]">
          {error}
        </p>
      ) : null}
    </SettingsPage>
  );
}
