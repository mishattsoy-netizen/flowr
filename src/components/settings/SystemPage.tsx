"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, RefreshCw, RotateCcw } from "lucide-react";
import { useStore } from "@/data/store";
import { VAULTS_CHANGED_EVENT, switchVaultAndReload, vaultClient, type VaultListing, type VaultStats } from "@/data/vaultClient";
import { formatBytes } from "./catalog";
import { Segmented, SettingsButton, SettingsNote, SettingsPage, SettingsRow, SettingsSection, TextInput } from "./kit";
import { localClient, peekLocalConfigCache, type LocalConfigState } from "@/data/localClient";
import { ShareLinksSection } from "./ShareLinksSection";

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

type ShellCfg = LocalConfigState["shell"];

/** Chips editor for the shell allow / deny lists (add on Enter or button, remove with ×). */
function CommandListEditor({
  label,
  hint,
  items,
  placeholder,
  busy,
  onAdd,
  onRemove,
}: {
  label: string;
  hint: string;
  items: string[];
  placeholder: string;
  busy: boolean;
  onAdd: (value: string) => void;
  onRemove: (value: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const v = draft.trim().replace(/\s+/g, " ");
    if (!v || busy) return;
    onAdd(v);
    setDraft("");
  };
  return (
    <div className="px-4 py-4">
      <div className="text-[14px] font-medium leading-snug text-[var(--bone-100)]">{label}</div>
      <div className="mt-0.5 text-[12.5px] leading-[1.5] text-[var(--bone-60)]">{hint}</div>
      {items.length > 0 ? (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {items.map((item) => (
            <span
              key={item}
              className="inline-flex h-7 max-w-full items-center gap-1 rounded-[8px] bg-[var(--bone-6)] pl-2.5 pr-1 text-[12px] font-medium text-[var(--bone-90)]"
            >
              <span className="truncate font-mono">{item}</span>
              <button
                type="button"
                aria-label={`Remove ${item}`}
                disabled={busy}
                onClick={() => onRemove(item)}
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] text-[var(--bone-60)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)] disabled:opacity-40"
              >
                <span aria-hidden="true" className="text-[14px] leading-none">×</span>
              </button>
            </span>
          ))}
        </div>
      ) : (
        <p className="mt-2 text-[12px] text-[var(--bone-35)]">No entries yet.</p>
      )}
      <div className="mt-2.5 flex items-center gap-2">
        <TextInput
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          placeholder={placeholder}
          aria-label={label}
          className="h-8 w-[220px] text-[13px]"
        />
        <SettingsButton variant="secondary" disabled={busy || !draft.trim()} onClick={add}>
          Add
        </SettingsButton>
      </div>
    </div>
  );
}

export function SystemPage() {
  const [vaultPath, setVaultPath] = useState<string | null>(null);
  const [stats, setStats] = useState<VaultStats | null>(null);
  const [indexResult, setIndexResult] = useState<{ indexed: number; broken: number } | null>(null);
  const [busy, setBusy] = useState<"rebuild" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [canReveal, setCanReveal] = useState(false);
  const [vaults, setVaults] = useState<VaultListing[] | null>(null);
  const [vaultBusy, setVaultBusy] = useState<string | null>(null);
  const [openOnStart, setOpenOnStartState] = useState<"last" | "default">("last");
  const cachedShell = peekLocalConfigCache()?.shell ?? null;
  const [shell, setShell] = useState<ShellCfg | null>(cachedShell);
  const [shellBusy, setShellBusy] = useState(false);
  const [timeoutText, setTimeoutText] = useState(() => String(cachedShell?.timeout_s ?? 30));
  const [backups, setBackups] = useState<Array<{ id: string; category: string; target: string; bytes: number; modifiedAt: string }>>([]);
  const [diagBusy, setDiagBusy] = useState(false);
  const [backupBusy, setBackupBusy] = useState<string | null>(null);

  const openModal = useStore((s) => s.openModal);

  const loadBackups = useCallback(async () => {
    try {
      const res = await fetch("/api/vault/backups");
      if (res.ok) {
        const j = (await res.json()) as { backups?: Array<{ id: string; category: string; target: string; bytes: number; modifiedAt: string }> };
        setBackups(j.backups ?? []);
      }
    } catch {
      /* list is best-effort */
    }
  }, []);

  const exportDiagnostics = async () => {
    if (diagBusy) return;
    setDiagBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/vault/diagnostics");
      if (!res.ok) throw new Error(`Diagnostics failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "flowr-diagnostics.json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setDiagBusy(false);
    }
  };

  const restoreSnapshot = async (id: string, target: string) => {
    if (backupBusy) return;
    setBackupBusy(id);
    setError(null);
    try {
      const res = await fetch("/api/vault/backups", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "restore", id }),
      });
      const j = (await res.json().catch(() => null)) as { error?: string; backups?: typeof backups } | null;
      if (!res.ok) throw new Error(j?.error || `Restore failed (${res.status})`);
      if (j?.backups) setBackups(j.backups);
      else void loadBackups();
      await load();
      setIndexResult(null);
      setError(null);
      void target;
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBackupBusy(null);
    }
  };

  const load = useCallback(async () => {
    try {
      const [boot, st, cfg] = await Promise.all([
        vaultClient.bootstrap(),
        vaultClient.stats().catch(() => null),
        localClient.getConfig({ base: true }).catch(() => null),
      ]);
      setVaultPath(boot.vault.path);
      if (st) setStats(st);
      if (cfg?.shell) {
        setShell(cfg.shell);
        setTimeoutText(String(cfg.shell.timeout_s));
      }
    } catch (err) {
      setError(errorText(err));
    }
  }, []);

  const loadVaults = useCallback(async () => {
    try {
      const res = await vaultClient.listVaults();
      setVaults(res.vaults);
      setOpenOnStartState(res.openOnStart === "default" ? "default" : "last");
    } catch {
      /* keep last list */
    }
  }, []);

  useEffect(() => {
    void load();
    void loadVaults();
    void loadBackups();
    if (typeof window !== "undefined") {
      const desk = (window as unknown as { flowrDesktop?: Desk }).flowrDesktop;
      setCanReveal(typeof desk?.revealItem === "function");
    }
    const onChanged = () => void loadVaults();
    window.addEventListener(VAULTS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(VAULTS_CHANGED_EVENT, onChanged);
  }, [load, loadVaults, loadBackups]);

  const setDefaultVault = async (path: string) => {
    if (vaultBusy) return;
    setVaultBusy(`default:${path}`);
    setError(null);
    try {
      await vaultClient.setDefaultVault(path);
      await loadVaults();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setVaultBusy(null);
    }
  };

  const removeVault = async (path: string) => {
    if (vaultBusy) return;
    setVaultBusy(`remove:${path}`);
    setError(null);
    try {
      const res = await vaultClient.removeVault(path);
      setVaults(res.vaults);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setVaultBusy(null);
    }
  };

  const setAgentAccess = async (path: string, allowed: boolean) => {
    if (vaultBusy) return;
    setVaultBusy(`agent:${path}`);
    setError(null);
    try {
      const res = await vaultClient.setVaultAgentAccess(path, allowed);
      setVaults(res.vaults);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setVaultBusy(null);
    }
  };

  const saveOpenOnStart = async (mode: "last" | "default") => {
    const prev = openOnStart;
    setOpenOnStartState(mode);
    setError(null);
    try {
      const res = await vaultClient.setOpenOnStart(mode);
      setOpenOnStartState(res.openOnStart === "default" ? "default" : "last");
    } catch (err) {
      setOpenOnStartState(prev);
      setError(errorText(err));
    }
  };

  const switchToVault = async (path: string) => {
    if (vaultBusy) return;
    setVaultBusy(`switch:${path}`);
    setError(null);
    try {
      await switchVaultAndReload(path);
    } catch (err) {
      setError(errorText(err));
      setVaultBusy(null);
    }
  };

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

  const saveShell = async (patch: Partial<ShellCfg>) => {
    if (!shell || shellBusy) return;
    const prev = shell;
    setShellBusy(true);
    setError(null);
    setShell((s) => (s ? { ...s, ...patch } : s));
    try {
      const res = await localClient.patchConfig({ shell: patch });
      if (res.shell) {
        setShell(res.shell);
        setTimeoutText(String(res.shell.timeout_s));
      }
    } catch (err) {
      setShell(prev);
      setTimeoutText(String(prev.timeout_s));
      setError(errorText(err));
    } finally {
      setShellBusy(false);
    }
  };

  const addListItem = (key: "allow" | "deny", value: string) => {
    if (!shell) return;
    const clean = key === "allow" ? value.toLowerCase() : value;
    if (shell[key].includes(clean)) return;
    void saveShell({ [key]: [...shell[key], clean] } as Partial<ShellCfg>);
  };
  const removeListItem = (key: "allow" | "deny", value: string) => {
    if (!shell) return;
    void saveShell({ [key]: shell[key].filter((v) => v !== value) } as Partial<ShellCfg>);
  };
  const commitTimeout = () => {
    if (!shell) return;
    const n = Number.parseInt(timeoutText, 10);
    if (!Number.isFinite(n)) {
      setTimeoutText(String(shell.timeout_s));
      return;
    }
    const clamped = Math.min(600, Math.max(1, n));
    setTimeoutText(String(clamped));
    if (clamped !== shell.timeout_s) void saveShell({ timeout_s: clamped });
  };

  const vaultDir = vaultPath ?? "";
  const sep = vaultDir.includes("\\") ? "\\" : "/";
  const join = (rel: string) => (vaultDir ? `${vaultDir}${sep}${rel}` : "");
  const diskUsedPct = stats && stats.totalBytes > 0 ? ((stats.totalBytes - stats.freeBytes) / stats.totalBytes) * 100 : 0;

  return (
    <SettingsPage title="System" lead="Your vault is an ordinary folder of plain files. Here you can find it, see how much space it uses and run maintenance.">
      <SettingsSection
        label="Vaults"
        description="Each vault is its own Flowr folder on this computer. Switch between them here or from the sidebar. Removing takes a vault off this list; deleting moves the whole folder to the Recycle Bin / Trash. Agent access: ask first shows an approval card before the agent creates, adds or works in a vault; allowed lets it work there without asking. The agent can never switch, remove or delete vaults."
      >
        {vaults
          ? vaults.map((v) => (
              <SettingsRow
                key={v.path}
                title={
                  <span className="flex items-center gap-2">
                    <span className="truncate">{v.name}</span>
                    {v.isDefault ? (
                      <span className="rounded-[6px] bg-[var(--bone-6)] px-1.5 py-[1px] text-[11px] font-medium leading-none text-[var(--bone-60)]">
                        Default
                      </span>
                    ) : null}
                    {v.active ? (
                      <span className="rounded-[6px] bg-[var(--tone-blue-soft)] px-1.5 py-[1px] text-[11px] font-medium leading-none text-[var(--bone-90)]">
                        Open now
                      </span>
                    ) : null}
                    {v.agentAccess === "allow" ? (
                      <span className="rounded-[6px] bg-[var(--bone-6)] px-1.5 py-[1px] text-[11px] font-medium leading-none text-[var(--bone-60)]">
                        Agent allowed
                      </span>
                    ) : null}
                    {!v.valid ? (
                      <span className="rounded-[6px] bg-[var(--tone-red-soft)] px-1.5 py-[1px] text-[11px] font-medium leading-none text-[#CC3925]">
                        {v.exists ? "Not readable" : "Folder missing"}
                      </span>
                    ) : null}
                  </span>
                }
                description={<span className="break-all font-mono text-[11.5px] text-[var(--bone-60)]">{v.path}</span>}
                control={
                  <>
                    {!v.isDefault ? (
                      <SettingsButton variant="secondary" disabled={vaultBusy !== null || !v.valid} onClick={() => void setDefaultVault(v.path)}>
                        {vaultBusy === `default:${v.path}` ? "Saving…" : "Set as default"}
                      </SettingsButton>
                    ) : null}
                    {!v.active ? (
                      <SettingsButton variant="secondary" disabled={vaultBusy !== null || !v.valid} onClick={() => void switchToVault(v.path)}>
                        {vaultBusy === `switch:${v.path}` ? "Opening…" : "Switch to"}
                      </SettingsButton>
                    ) : null}
                    <SettingsButton
                      variant="secondary"
                      disabled={vaultBusy !== null}
                      onClick={() => void setAgentAccess(v.path, v.agentAccess !== "allow")}
                    >
                      {vaultBusy === `agent:${v.path}` ? "Saving…" : v.agentAccess === "allow" ? "Revoke agent access" : "Allow agent"}
                    </SettingsButton>
                    {!v.active ? (
                      <SettingsButton variant="secondary" disabled={vaultBusy !== null} onClick={() => void removeVault(v.path)}>
                        {vaultBusy === `remove:${v.path}` ? "Removing…" : "Remove"}
                      </SettingsButton>
                    ) : null}
                    {!v.active ? (
                      <SettingsButton
                        variant="danger"
                        disabled={vaultBusy !== null}
                        onClick={() => openModal({ kind: "deleteVaultConfirm", path: v.path, name: v.name })}
                      >
                        Delete
                      </SettingsButton>
                    ) : null}
                  </>
                }
              />
            ))
          : null}
        <SettingsRow
          title="Vault to open on app start"
          description="Last opened continues with the vault you used last. Default vault always opens the vault marked Default above."
          control={
            <Segmented
              ariaLabel="Vault to open on app start"
              value={openOnStart}
              onChange={(v) => void saveOpenOnStart(v === "default" ? "default" : "last")}
              options={[
                { value: "last", label: "Last opened" },
                { value: "default", label: "Default vault" },
              ]}
            />
          }
        />
        <SettingsRow
          title="Add or create a vault"
          description="Add an existing Flowr vault folder from disk, or set up a brand-new one in a new or empty folder."
          control={
            <>
              <SettingsButton variant="secondary" onClick={() => openModal({ kind: "addVault", fromSettings: true })}>
                Add existing vault
              </SettingsButton>
              <SettingsButton variant="secondary" onClick={() => openModal({ kind: "newVault", fromSettings: true })}>
                Create new vault
              </SettingsButton>
            </>
          }
        />
      </SettingsSection>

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

      <SettingsSection
        label="Shell"
        description="The agent's run_command tool works inside your vault folder. This policy decides when it must ask you first; deny rules always win."
      >
        {shell ? (
          <>
            <SettingsRow
              title="Approval mode"
              description={
                shell.mode === "off"
                  ? "Approvals off — every command runs without asking, including risky ones."
                  : shell.mode === "ask"
                    ? "Every command shows an approval card in chat before it runs."
                    : shell.mode === "allowlist"
                      ? "Commands on the allow list run silently; everything else asks first."
                      : shell.mode === "auto"
                        ? "Safe commands run silently; risky ones (git reset --hard, global installs, writes outside the vault) ask first; dangerous ones stay blocked."
                        : "No restrictions at all — every command runs without asking or blocking."
              }
              control={
                <Segmented
                  ariaLabel="Shell approval mode"
                  value={shell.mode}
                  onChange={(mode) => void saveShell({ mode })}
                  options={[
                    { value: "ask", label: "Ask first" },
                    { value: "allowlist", label: "Allowlist" },
                    { value: "auto", label: "Auto" },
                    { value: "off", label: "Off" },
                  ]}
                />
              }
            />
            {shell.mode === "auto" ? (
              <SettingsNote>
                <span className="text-[#d9a441]">Auto is the default: safe commands run silently, risky commands ask, dangerous commands are blocked.</span> Switching this only affects the next turn — a running reply is never interrupted.
              </SettingsNote>
            ) : null}
            <CommandListEditor
              label="Allowed commands"
              hint="Used in Allowlist mode. A program like git allows every git command; a two-word prefix like npm run allows only that prefix."
              items={shell.allow}
              placeholder="e.g. git or npm run"
              busy={shellBusy}
              onAdd={(v) => addListItem("allow", v)}
              onRemove={(v) => removeListItem("allow", v)}
            />
            <CommandListEditor
              label="Denied commands"
              hint="Prefixes always blocked in Ask, Allowlist and Auto modes. Built-in blocks such as rm -rf /, curl | sh and git push --force apply even when this list is empty. Off mode runs everything."
              items={shell.deny}
              placeholder="e.g. docker rm"
              busy={shellBusy}
              onAdd={(v) => addListItem("deny", v)}
              onRemove={(v) => removeListItem("deny", v)}
            />
            <SettingsRow
              title="Timeout"
              description="Default seconds a command may run before it is stopped (1–600). The agent can request a shorter timeout per command."
              control={
                <div className="flex items-center gap-1.5">
                  <TextInput
                    value={timeoutText}
                    onChange={(e) => setTimeoutText(e.target.value.replace(/[^0-9]/g, ""))}
                    onBlur={commitTimeout}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        (e.target as HTMLInputElement).blur();
                      }
                    }}
                    inputMode="numeric"
                    aria-label="Shell command timeout in seconds"
                    className="h-8 w-[64px] text-right text-[13px]"
                  />
                  <span className="text-[13px] text-[var(--bone-60)]">seconds</span>
                </div>
              }
            />
            <SettingsRow
              title="Shell log"
              description="Every command, decision and exit code is appended to .flowr/logs/shell.log as JSON lines (never API keys)."
              control={
                <SettingsButton variant="secondary" disabled={!canReveal || !vaultDir} onClick={() => void reveal(join(".flowr/logs/shell.log"))}>
                  Reveal shell log
                </SettingsButton>
              }
            />
          </>
        ) : (
          <SettingsNote>Loading shell settings…</SettingsNote>
        )}
      </SettingsSection>

      <SettingsSection label="Reliability">
        <SettingsRow
          title="Export diagnostics"
          description="Redacted report for bug reports: app version, health checks, config summary and recent logs — never API keys."
          control={
            <SettingsButton variant="secondary" disabled={diagBusy} onClick={() => void exportDiagnostics()}>
              <Download className="h-3.5 w-3.5" strokeWidth={2} />
              {diagBusy ? "Preparing…" : "Export"}
            </SettingsButton>
          }
        />
        {backups.slice(0, 3).map((b) => (
          <SettingsRow
            key={b.id}
            title={`Restore ${b.target}`}
            description={`${b.category} snapshot · ${new Date(b.modifiedAt).toLocaleString()} · ${formatBytes(b.bytes)}`}
            control={
              <SettingsButton variant="secondary" disabled={backupBusy === b.id} onClick={() => void restoreSnapshot(b.id, b.target)}>
                <RotateCcw className={`h-3.5 w-3.5 ${backupBusy === b.id ? "animate-spin" : ""}`} strokeWidth={2} />
                {backupBusy === b.id ? "Restoring…" : "Restore"}
              </SettingsButton>
            }
          />
        ))}
        {backups.length === 0 ? (
          <SettingsNote>Snapshots are saved automatically under .flowr/backups before a file is deleted or settings change.</SettingsNote>
        ) : null}
      </SettingsSection>

      <ShareLinksSection />

      <SettingsSection label="Maintenance" tone="danger">
        <SettingsRow
          title="Clear local cache"
          description="Remove Flowr’s local app cache (tabs, layout, shortcuts) and reload. Files in your vault folder are not deleted."
          control={
            <SettingsButton variant="secondary" onClick={() => openModal({ kind: "deleteAllDataConfirm" })}>
              Clear cache…
            </SettingsButton>
          }
        />
      </SettingsSection>

      {error ? (
        <p role="alert" className="text-[13px] text-[#CC3925]">
          {error}
        </p>
      ) : null}
    </SettingsPage>
  );
}
