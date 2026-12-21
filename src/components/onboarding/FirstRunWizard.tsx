"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Check, ChevronDown, FolderOpen, FolderPlus, RefreshCw } from "lucide-react";
import { AIAvatar } from "@/components/assistant/components/AIAvatar";
import { Popup, PopupButton } from "@/components/ui/popup";
import { BluePill } from "@/components/ui/blue-pill";
import { cn } from "@/lib/utils";
import { vaultClient, type VaultInspect } from "@/data/vaultClient";
import {
  KEY_PROVIDERS,
  LOCAL_SERVERS,
  localClient,
  type LocalConfigState,
  type ProviderKeyName,
} from "@/data/localClient";

/**
 * First-launch wizard (Task 2.4): choose the vault folder → optional provider
 * quick step → done. Rendered by AppClient while `vault.exists === false`;
 * `onReady` re-hydrates the store and unmounts the wizard.
 */

type Step = "folder" | "providers" | "done";
type Busy = null | "init" | "save" | "open";
const QUICK_KEYS: ProviderKeyName[] = ["OPENROUTER_API_KEY", "GEMINI_API_KEY"];

interface PickFolderResult {
  canceled: boolean;
  path: string | null;
}
type PickFolderFn = (opts?: { title?: string; defaultPath?: string }) => Promise<PickFolderResult>;

function getPickFolder(): PickFolderFn | undefined {
  if (typeof window === "undefined") return undefined;
  const desk = (window as unknown as { flowrDesktop?: { pickFolder?: PickFolderFn } }).flowrDesktop;
  return typeof desk?.pickFolder === "function" ? desk.pickFolder.bind(desk) : undefined;
}

function friendlyError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  if (/failed to fetch|networkerror|load failed/i.test(message)) {
    return "Couldn't reach Flowr's local server. Make sure the app is still running, then try again.";
  }
  return message || "Something went wrong.";
}

function StepDots({ index }: { index: number }) {
  return (
    <div className="flex items-center gap-1.5" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className={cn(
            "h-1.5 rounded-full transition-all duration-300",
            i === index ? "w-5 bg-[var(--bone-100)]" : i < index ? "w-1.5 bg-[var(--bone-60)]" : "w-1.5 bg-[var(--bone-15)]",
          )}
        />
      ))}
    </div>
  );
}

export function FirstRunWizard({ onReady }: { onReady: () => Promise<void> | void }) {
  const [step, setStep] = useState<Step>("folder");
  const [pathValue, setPathValue] = useState("~/Flowr");
  const [target, setTarget] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [hasPicker, setHasPicker] = useState(false);

  // providers step
  const [cfg, setCfg] = useState<LocalConfigState | null>(null);
  const [loadingCfg, setLoadingCfg] = useState(false);
  const [cfgFailed, setCfgFailed] = useState(false);
  const [keyInputs, setKeyInputs] = useState<Record<string, string>>({});

  // folder validation (new folder → create, empty folder → create, existing Flowr vault → open, anything else → blocked)
  const [inspect, setInspect] = useState<VaultInspect | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const inspectSeq = useRef(0);

  useEffect(() => {
    setHasPicker(Boolean(getPickFolder()));
    // Show the server's resolved default path (works for custom FLOWR_VAULT too)
    let cancelled = false;
    vaultClient
      .bootstrap()
      .then((boot) => {
        if (!cancelled && boot.vault?.path) setPathValue(boot.vault.path);
      })
      .catch(() => {
        /* keep ~/Flowr */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const loadConfig = useCallback(async () => {
    setLoadingCfg(true);
    setCfgFailed(false);
    try {
      const next = await localClient.getConfig();
      setCfg(next);
    } catch {
      setCfgFailed(true);
    } finally {
      setLoadingCfg(false);
    }
  }, []);

  useEffect(() => {
    if (step === "providers" && !cfg) void loadConfig();
  }, [step, cfg, loadConfig]);

  // Check the typed/picked folder as it changes so the button + hint always match reality.
  useEffect(() => {
    if (step !== "folder") return;
    const wanted = pathValue.trim();
    const seq = ++inspectSeq.current;
    setInspect(null);
    if (!wanted) {
      setInspecting(false);
      return;
    }
    setInspecting(true);
    const timer = setTimeout(() => {
      vaultClient
        .inspectVault(wanted)
        .then((res) => {
          if (inspectSeq.current === seq) setInspect(res);
        })
        .catch(() => {
          if (inspectSeq.current === seq) setInspect(null);
        })
        .finally(() => {
          if (inspectSeq.current === seq) setInspecting(false);
        });
    }, 250);
    return () => clearTimeout(timer);
  }, [pathValue, step]);

  const handleBrowse = async () => {
    const pick = getPickFolder();
    if (!pick) return;
    try {
      const res = await pick({
        title: "Choose your Flowr folder",
        defaultPath: pathValue && !pathValue.startsWith("~") ? pathValue : undefined,
      });
      if (!res.canceled && res.path) {
        setPathValue(res.path);
        setError(null);
      }
    } catch {
      /* dialog canceled or unavailable — keep the typed path */
    }
  };

  const handleInit = async () => {
    const wanted = pathValue.trim();
    if (!wanted) {
      setError("Enter a folder path first.");
      return;
    }
    if (busy) return;
    const wasVault = folderState === "existing-vault";
    setBusy("init");
    setError(null);
    try {
      const boot = await vaultClient.initVault(wanted);
      setTarget(boot.vault.path);
      setPathValue(boot.vault.path);
      setStep(wasVault ? "done" : "providers");
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(null);
    }
  };

  const selectModel = async (provider: "ollama" | "lmstudio", model: string) => {
    const previous = cfg?.model;
    if (!previous) return;
    // clicking the active pill again clears the choice (models are optional)
    const isSelected = previous.provider === provider && previous.model === model;
    const nextModel = isSelected ? "" : model;
    setError(null);
    // optimistic: the pill turns blue/plain immediately, no "saving" state in the UI
    setCfg((prev) => (prev ? { ...prev, model: { ...prev.model, provider, model: nextModel } } : prev));
    try {
      const res = await localClient.patchConfig({ model: { provider, model: nextModel } });
      setCfg((prev) => (prev ? { ...prev, model: res.model } : prev));
    } catch (err) {
      setCfg((prev) => (prev ? { ...prev, model: previous } : prev));
      setError(friendlyError(err));
    }
  };

  const handleFinish = async () => {
    if (busy) return;
    setBusy("save");
    setError(null);
    try {
      const setKeys: Partial<Record<ProviderKeyName, string>> = {};
      for (const k of QUICK_KEYS) {
        const v = (keyInputs[k] ?? "").trim();
        if (v) setKeys[k] = v;
      }
      if (Object.keys(setKeys).length > 0) {
        const res = await localClient.saveKeys({ setKeys });
        setCfg((prev) => (prev ? { ...prev, keys: res.keys } : prev));
        setKeyInputs({});
      }
      setStep("done");
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(null);
    }
  };

  const handleOpen = async () => {
    if (busy) return;
    setBusy("open");
    setError(null);
    try {
      await onReady();
    } catch (err) {
      setError(friendlyError(err));
      setBusy(null);
    }
  };

  // ── Step 1: folder ────────────────────────────────────────────────────────
  const folderState: "empty-input" | "checking" | "new" | "empty-dir" | "existing-vault" | "blocked" | "file" | "unknown" =
    !pathValue.trim()
      ? "empty-input"
      : inspecting
        ? "checking"
        : !inspect
          ? "unknown"
          : inspect.exists && !inspect.isDirectory
            ? "file"
            : inspect.exists && inspect.isVault
              ? "existing-vault"
              : inspect.exists && !inspect.isEmpty
                ? "blocked"
                : inspect.exists
                  ? "empty-dir"
                  : "new";

  const folderProblem = folderState === "blocked" || folderState === "file";
  const folderHint =
    folderState === "existing-vault"
      ? "This is already a Flowr vault — it will be opened as it is."
      : folderState === "blocked"
        ? "This folder already has files in it. Pick an empty folder or create a new one."
        : folderState === "file"
          ? "That path is a file, not a folder."
          : folderState === "new"
            ? "A new folder will be created here."
            : folderState === "empty-dir"
              ? "Empty folder — the vault will be set up here."
              : folderState === "checking"
                ? "Checking folder…"
                : hasPicker
                  ? "Click the path to pick a folder in Finder or Explorer."
                  : "Plain files only — nothing leaves this computer.";

  if (step === "folder") {
    return (
      <Popup
        icon={<FolderPlus strokeWidth={1.75} />}
        title="Welcome to Flowr"
        description="Flowr keeps your notes, tasks and canvases as plain files in one folder on this computer. Choose where it should live — Flowr creates the folder if it isn't there yet."
        headerRight={<StepDots index={0} />}
        dismissible={false}
        actions={
          <PopupButton
            variant="primary"
            onClick={handleInit}
            disabled={busy === "init" || folderState === "checking" || folderProblem}
          >
            {busy === "init"
              ? folderState === "existing-vault"
                ? "Opening…"
                : "Creating folder…"
              : folderState === "existing-vault"
                ? "Open vault"
                : "Create vault"}
            {busy === "init" ? null : <ArrowRight className="h-4 w-4" strokeWidth={2} />}
          </PopupButton>
        }
      >
        <div className="relative">
          <FolderOpen
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--bone-60)]"
            strokeWidth={1.75}
          />
          <input
            value={pathValue}
            onChange={(e) => {
              setPathValue(e.target.value);
              if (error) setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") void handleInit();
            }}
            onClick={hasPicker ? () => void handleBrowse() : undefined}
            readOnly={hasPicker}
            title={hasPicker ? "Click to choose a folder" : undefined}
            spellCheck={false}
            autoComplete="off"
            placeholder="~/Flowr"
            aria-label="Vault folder path"
            className={cn(
              "h-12 w-full rounded-[14px] border border-[var(--bone-15)] bg-[var(--bone-3)] pl-10 font-mono text-[13px] text-[var(--bone-100)] outline-none transition-colors placeholder:text-[var(--bone-30)] focus:border-[var(--brand-blue)] focus:ring-1 focus:ring-[var(--brand-blue)]",
              hasPicker ? "cursor-pointer pr-10 hover:border-[var(--bone-30)]" : "pr-3.5",
            )}
          />
          {hasPicker ? (
            <ChevronDown
              className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--bone-60)]"
              strokeWidth={1.75}
            />
          ) : null}
        </div>
        <p
          className={cn(
            "mt-3 text-[12.5px] leading-relaxed",
            folderProblem
              ? "text-[#E5484D]"
              : folderState === "existing-vault"
                ? "text-[var(--bone-90)]"
                : "text-[var(--bone-60)]",
          )}
        >
          {folderHint}
        </p>
        {error ? (
          <p role="alert" className="mt-3 text-[13px] leading-snug text-[#E5484D]">
            {error}
          </p>
        ) : null}
      </Popup>
    );
  }

  // ── Step 2: providers ─────────────────────────────────────────────────────
  if (step === "providers") {
    return (
      <Popup
        icon={<AIAvatar className="h-7 w-7" />}
        title="Connect your AI"
        description="Optional — Flowr works without it. Pick a model running on this computer, or paste an API key. You can change this any time in Settings."
        headerRight={<StepDots index={1} />}
        dismissible={false}
        width={520}
        actions={
          <>
            <PopupButton variant="secondary" onClick={() => setStep("done")} disabled={busy === "save"}>
              Skip for now
            </PopupButton>
            <PopupButton variant="primary" onClick={() => void handleFinish()} disabled={busy === "save"}>
              {busy === "save" ? "Finishing…" : "Finish setup"}
            </PopupButton>
          </>
        }
      >
        <div className="space-y-5">
          <div className="space-y-4">
            {loadingCfg && !cfg ? (
              <p className="text-[13.5px] text-[var(--bone-60)]">Looking for models on this computer…</p>
            ) : null}
            {cfgFailed && !cfg ? (
              <div className="flex items-center justify-between gap-3">
                <p className="text-[13.5px] text-[var(--bone-60)]">Couldn&apos;t check for local models.</p>
                <button
                  type="button"
                  onClick={() => void loadConfig()}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--bone-15)] px-3 py-1 text-[12.5px] font-medium text-[var(--bone-90)] hover:border-[var(--bone-30)] hover:text-[var(--bone-100)]"
                >
                  <RefreshCw className="h-3 w-3" strokeWidth={2} /> Retry
                </button>
              </div>
            ) : null}
            {cfg
              ? LOCAL_SERVERS.map((server) => {
                  const probe = cfg.local[server.id];
                  const models = probe.models ?? [];
                  const modelsShown = models.slice(0, 8);
                  const activeHere = cfg.model.provider === server.id;
                  return (
                    <div key={server.id}>
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className={cn(
                              "h-2 w-2 shrink-0 rounded-full",
                              probe.reachable ? "bg-[#22C55E]" : "bg-[var(--bone-30)]",
                            )}
                          />
                          <span className="text-[14.5px] font-medium text-[var(--bone-100)]">{server.label}</span>
                          <span className="truncate font-mono text-[12px] text-[var(--bone-60)]">
                            {probe.url.replace(/^https?:\/\//, "")}
                          </span>
                        </div>
                        <span className="shrink-0 text-[12.5px] text-[var(--bone-60)]">
                          {probe.reachable
                            ? models.length > 0
                              ? `${models.length} model${models.length === 1 ? "" : "s"}`
                              : "no models yet"
                            : "not running"}
                        </span>
                      </div>
                      {probe.reachable && models.length > 0 ? (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {modelsShown.map((m) => (
                            <BluePill
                              key={m}
                              selected={activeHere && cfg.model.model === m}
                              onClick={() => void selectModel(server.id, m)}
                              className="max-w-[230px] font-mono"
                            >
                              <span className="truncate">{m}</span>
                            </BluePill>
                          ))}
                          {models.length > modelsShown.length ? (
                            <span className="flex h-7 items-center text-[12px] text-[var(--bone-60)]">
                              +{models.length - modelsShown.length} more
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  );
                })
              : null}
          </div>

          <div className="h-px bg-[var(--bone-10)]" />

          <div>
            <div className="mb-2.5 text-[12px] font-medium uppercase tracking-[0.08em] text-[var(--bone-60)]">
              Or paste an API key
            </div>
            <div className="space-y-2.5">
              {KEY_PROVIDERS.filter((p) => QUICK_KEYS.includes(p.key)).map((p) => {
                const saved = cfg?.keys?.[p.key];
                return (
                  <label key={p.key} className="flex items-center gap-3">
                    <span className="w-[104px] shrink-0 text-[14px] text-[var(--bone-90)]">{p.label}</span>
                    <input
                      type="password"
                      autoComplete="off"
                      spellCheck={false}
                      value={keyInputs[p.key] ?? ""}
                      onChange={(e) => {
                        setKeyInputs((prev) => ({ ...prev, [p.key]: e.target.value }));
                        if (error) setError(null);
                      }}
                      placeholder={
                        saved?.configured
                          ? `Saved — ends in ${saved.last4 ?? "••••"} (type to replace)`
                          : p.placeholder
                      }
                      aria-label={`${p.label} API key`}
                      className="h-11 min-w-0 flex-1 rounded-[12px] border border-[var(--bone-15)] bg-[var(--bone-3)] px-3.5 text-[14px] text-[var(--bone-100)] outline-none transition-colors placeholder:text-[var(--bone-30)] focus:border-[var(--brand-blue)] focus:ring-1 focus:ring-[var(--brand-blue)]"
                    />
                  </label>
                );
              })}
            </div>
            <p className="mt-3 text-[12.5px] leading-relaxed text-[var(--bone-60)]">
              Keys are stored only inside this vault&apos;s <span className="font-mono">.flowr</span> folder — never uploaded anywhere.
            </p>
          </div>

          {error ? (
            <p role="alert" className="text-[13px] leading-snug text-[#E5484D]">
              {error}
            </p>
          ) : null}
        </div>
      </Popup>
    );
  }

  // ── Step 3: done ──────────────────────────────────────────────────────────
  return (
    <Popup
      icon={<Check strokeWidth={1.75} />}
      title="You're all set!"
      description={
        <>
          Your vault is ready in{" "}
          <span className="break-all font-mono text-[13px] text-[var(--bone-90)]">{target ?? pathValue}</span>. Flowr keeps it
          in sync while you work — the files stay plain and readable by any editor or AI tool.
        </>
      }
      headerRight={<StepDots index={2} />}
      dismissible={false}
      actions={
        <PopupButton variant="primary" onClick={() => void handleOpen()} disabled={busy === "open"}>
          {busy === "open" ? "Opening…" : "Open Flowr"}
        </PopupButton>
      }
    >
      {error ? (
        <p role="alert" className="text-[13px] leading-snug text-[#E5484D]">
          {error}
        </p>
      ) : null}
    </Popup>
  );
}
