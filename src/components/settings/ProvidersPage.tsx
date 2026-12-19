"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, MoreHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  KEY_PROVIDERS,
  KEY_TEST_TARGET,
  LOCAL_SERVERS,
  localClient,
  type KeyState,
  type KeysState,
  type LocalConfigState,
  type LocalProviderId,
  type ProviderKeyName,
} from "@/data/localClient";
import {
  FOCUS_RING,
  SettingsButton,
  SettingsNote,
  SettingsPage,
  SettingsSection,
  TRANSITION,
  TextInput,
} from "./kit";

/**
 * Settings → Providers.
 * Top: only what is actually connected (local servers that respond + saved
 * keys), with a quick Test and a "…" menu. Bottom: the full catalog — pick a
 * provider to expand one clean inline form. No model picking here: models are
 * chosen per chat session.
 */

type TestState = { status: "idle" | "testing" | "ok" | "fail"; detail?: string };

const MONOGRAM: Record<string, string> = {
  ollama: "Ol",
  lmstudio: "LM",
  OPENROUTER_API_KEY: "OR",
  GEMINI_API_KEY: "Ge",
  brave: "B",
  exa: "E",
  tavily: "T",
  firecrawl: "F",
  searxng: "S",
  duckduckgo: "D",
};

const DESCRIPTIONS: Record<string, string> = {
  ollama: "Run open models on this computer.",
  lmstudio: "Local models served by the LM Studio app.",
  OPENROUTER_API_KEY: "One key for most cloud models.",
  GEMINI_API_KEY: "Google's Gemini models.",
  brave: "Fast web search with a free tier.",
  exa: "Search built for AI research.",
  tavily: "A search API made for agents.",
  firecrawl: "Search and read full web pages.",
  searxng: "Your own private search server.",
};

function errorText(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/failed to fetch|networkerror|load failed/i.test(msg)) return "Couldn't reach Flowr's local server.";
  return msg || "Something went wrong.";
}

function Dot({ tone }: { tone: "gray" | "amber" | "green" | "red" | "pulse" }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "h-2 w-2 shrink-0 rounded-full",
        tone === "gray" && "bg-[var(--bone-30)]",
        tone === "amber" && "bg-[#d39440]",
        tone === "green" && "bg-[#53a86d]",
        tone === "red" && "bg-[#c2493f]",
        tone === "pulse" && "animate-pulse bg-[var(--bone-60)]",
      )}
    />
  );
}

function Monogram({ id }: { id: string }) {
  return (
    <span
      aria-hidden="true"
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] border border-[var(--bone-10)] bg-[var(--bone-5)] text-[11.5px] font-semibold leading-none text-[var(--bone-90)]"
    >
      {MONOGRAM[id] ?? id.slice(0, 2)}
    </span>
  );
}

function RowMenu({
  items,
  disabled,
}: {
  items: Array<{ label: string; danger?: boolean; onSelect: () => void }>;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label="More options"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "flex h-8 w-8 items-center justify-center rounded-[9px] border border-transparent text-[var(--bone-60)]",
          TRANSITION,
          FOCUS_RING,
          "hover:border-[var(--bone-12)] hover:bg-[var(--bone-5)] hover:text-[var(--bone-100)]",
          "disabled:pointer-events-none disabled:opacity-40",
        )}
      >
        <MoreHorizontal className="h-4 w-4" strokeWidth={2} />
      </button>
      {open ? (
        <div
          role="menu"
          className="absolute right-0 top-[calc(100%+6px)] z-30 w-[184px] overflow-hidden rounded-[12px] border border-[var(--bone-12)] bg-[#242423] p-1 shadow-[0_16px_40px_rgba(0,0,0,0.5)]"
        >
          {items.map((it) => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                it.onSelect();
              }}
              className={cn(
                "flex h-8 w-full items-center rounded-[8px] px-2.5 text-left text-[13px]",
                TRANSITION,
                it.danger ? "text-[#e0796f] hover:bg-[var(--bone-6)]" : "text-[var(--bone-90)] hover:bg-[var(--bone-6)] hover:text-[var(--bone-100)]",
              )}
            >
              {it.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

type BrowseItem =
  | { kind: "local"; id: LocalProviderId }
  | { kind: "key"; key: ProviderKeyName }
  | { kind: "duckduckgo" }
  | { kind: "searxng" };

const BROWSE_GROUPS: Array<{ label: string; items: BrowseItem[] }> = [
  {
    label: "Local models",
    items: [
      { kind: "local", id: "ollama" },
      { kind: "local", id: "lmstudio" },
    ],
  },
  {
    label: "Cloud models",
    items: [
      { kind: "key", key: "OPENROUTER_API_KEY" },
      { kind: "key", key: "GEMINI_API_KEY" },
    ],
  },
  {
    label: "Web search",
    items: [
      { kind: "duckduckgo" },
      { kind: "key", key: "BRAVE_SEARCH_API_KEY" },
      { kind: "key", key: "EXA_API_KEY" },
      { kind: "key", key: "TAVILY_API_KEY" },
      { kind: "key", key: "FIRECRAWL_API_KEY" },
      { kind: "searxng" },
    ],
  },
];

export function ProvidersPage() {
  const [cfg, setCfg] = useState<LocalConfigState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  /** expanded inline form in the Browse list: item id ("local:ollama", "key:OPENROUTER_API_KEY", "searxng") */
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [tests, setTests] = useState<Record<string, TestState>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setCfg(await localClient.getConfig());
    } catch (err) {
      setLoadError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const keyMeta = (key: ProviderKeyName) => KEY_PROVIDERS.find((p) => p.key === key)!;
  const serverMeta = (id: LocalProviderId) => LOCAL_SERVERS.find((s) => s.id === id)!;
  const setTest = (id: string, state: TestState) => setTests((prev) => ({ ...prev, [id]: state }));

  const patchKeys = (keys: KeysState) => setCfg((prev) => (prev ? { ...prev, keys } : prev));

  const saveKey = async (key: ProviderKeyName, value: string) => {
    if (!value.trim()) return;
    setBusy(`save:${key}`);
    setError(null);
    try {
      const res = await localClient.saveKeys({ setKeys: { [key]: value.trim() } });
      patchKeys(res.keys);
      setEditing(null);
      setDraft("");
      setTest(`key:${key}`, { status: "idle" });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const clearKey = async (key: ProviderKeyName) => {
    setBusy(`clear:${key}`);
    setError(null);
    try {
      const res = await localClient.saveKeys({ clearKeys: [key] });
      patchKeys(res.keys);
      setTest(`key:${key}`, { status: "idle" });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const detectServer = async (id: LocalProviderId, url: string) => {
    if (!url.trim()) return;
    const urlKey = serverMeta(id).urlKey;
    setBusy(`local:${id}`);
    setError(null);
    setTest(`local:${id}`, { status: "testing" });
    try {
      await localClient.patchConfig({ local: { [urlKey]: url.trim() } });
      const next = await localClient.getConfig();
      setCfg(next);
      const probe = next.local[id];
      setTest(`local:${id}`, {
        status: probe.reachable ? "ok" : "fail",
        detail: probe.reachable ? `Running · ${probe.models?.length ?? 0} models available` : `Not running at ${probe.url}`,
      });
      if (probe.reachable) {
        setEditing(null);
        setDraft("");
      }
    } catch (err) {
      setTest(`local:${id}`, { status: "fail", detail: errorText(err) });
    } finally {
      setBusy(null);
    }
  };

  const testServer = async (id: LocalProviderId) => {
    setBusy(`test:${id}`);
    setTest(`local:${id}`, { status: "testing" });
    try {
      const res = await localClient.testProvider(id);
      setTest(`local:${id}`, { status: res.ok ? "ok" : "fail", detail: res.detail });
    } catch (err) {
      setTest(`local:${id}`, { status: "fail", detail: errorText(err) });
    } finally {
      setBusy(null);
    }
  };

  const testKey = async (key: ProviderKeyName) => {
    const target = KEY_TEST_TARGET[key];
    if (!target) return;
    setBusy(`test:${key}`);
    setTest(`key:${key}`, { status: "testing" });
    try {
      const res = await localClient.testProvider(target);
      setTest(`key:${key}`, { status: res.ok ? "ok" : "fail", detail: res.detail });
    } catch (err) {
      setTest(`key:${key}`, { status: "fail", detail: errorText(err) });
    } finally {
      setBusy(null);
    }
  };

  const testSearxng = async () => {
    setBusy("test:searxng");
    setTest("searxng", { status: "testing" });
    try {
      const res = await localClient.testProvider("searxng");
      setTest("searxng", { status: res.ok ? "ok" : "fail", detail: res.detail });
    } catch (err) {
      setTest("searxng", { status: "fail", detail: errorText(err) });
    } finally {
      setBusy(null);
    }
  };

  const saveSearxng = async (url: string) => {
    setBusy("save:searxng");
    setError(null);
    try {
      await localClient.patchConfig({ web: { searxng_url: url.trim() } });
      const next = await localClient.getConfig();
      setCfg(next);
      setEditing(null);
      setDraft("");
      setTest("searxng", { status: "idle" });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const clearSearxng = async () => {
    setBusy("clear:searxng");
    try {
      await localClient.patchConfig({ web: { searxng_url: "" } });
      const next = await localClient.getConfig();
      setCfg(next);
      setTest("searxng", { status: "idle" });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const openEditor = (item: BrowseItem) => {
    const id = item.kind === "local" ? `local:${item.id}` : item.kind === "key" ? `key:${item.key}` : item.kind === "searxng" ? "searxng" : "";
    if (!id) return;
    if (editing === id) {
      setEditing(null);
      return;
    }
    setEditing(id);
    setError(null);
    if (item.kind === "local" && cfg) setDraft(cfg.localUrls[serverMeta(item.id).urlKey]);
    else if (item.kind === "searxng" && cfg) setDraft(cfg.web.searxng_url ?? "");
    else setDraft("");
  };

  if (loading && !cfg) return <p className="text-[14px] text-[var(--bone-60)]">Loading providers…</p>;
  if (loadError && !cfg) {
    return (
      <div className="space-y-3">
        <p className="text-[14px] text-[#e0796f]">{loadError}</p>
        <SettingsButton onClick={() => void load()}>Retry</SettingsButton>
      </div>
    );
  }
  if (!cfg) return null;

  const localConnected = LOCAL_SERVERS.filter((s) => cfg.local[s.id].reachable);
  const keysConnected = KEY_PROVIDERS.filter((p) => cfg.keys[p.key]?.configured);
  const searxngConfigured = !!(cfg.web.searxng_url ?? "").trim();
  const connectedCount = localConnected.length + keysConnected.length + (searxngConfigured ? 1 : 0);

  const statusLine = (id: string, test: TestState | undefined): React.ReactNode => {
    if (!test || test.status === "idle") return null;
    if (test.status === "testing") return <span className="text-[var(--bone-60)]">Testing…</span>;
    return (
      <span className={test.status === "ok" ? "text-[#7fbf92]" : "text-[#e0796f]"}>
        {test.detail ?? (test.status === "ok" ? "Works" : "Failed")}
      </span>
    );
  };

  const keyDot = (key: ProviderKeyName, state: KeyState | undefined, test: TestState | undefined) => {
    if (test?.status === "ok") return "green" as const;
    if (test?.status === "fail") return "red" as const;
    return state?.configured ? ("amber" as const) : ("gray" as const);
  };

  const connectedRow = (opts: {
    id: string;
    monogram: string;
    title: string;
    status: string;
    tone: "green" | "amber" | "red" | "gray" | "pulse";
    testKeyName: string;
    onTest: () => void;
    menu: Array<{ label: string; danger?: boolean; onSelect: () => void }>;
  }) => {
    const test = tests[opts.testKeyName];
    return (
      <div key={opts.id} className="flex items-center gap-3 px-4 py-3.5">
        <Monogram id={opts.monogram} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-[14px] leading-snug text-[var(--bone-100)]">{opts.title}</span>
            <Dot tone={test?.status === "testing" ? "pulse" : opts.tone} />
          </div>
          <div className="mt-0.5 break-words text-[12.5px] leading-[1.5] text-[var(--bone-60)]">
            {opts.status}
            {test && test.status !== "idle" ? (
              <>
                {" · "}
                {statusLine(opts.testKeyName, test)}
              </>
            ) : null}
          </div>
        </div>
        <SettingsButton variant="secondary" className="h-8 px-3 text-[12.5px]" disabled={busy !== null} onClick={opts.onTest}>
          {test?.status === "testing" ? "Testing…" : "Test"}
        </SettingsButton>
        <RowMenu items={opts.menu} disabled={busy !== null} />
      </div>
    );
  };

  return (
    <SettingsPage
      title="Providers"
      lead="Connect the AI models and web search you want Flowr to use. Local models need no key; everything else is one key or one address away."
    >
      <SettingsSection label="Connected">
        {connectedCount === 0 ? (
          <div className="px-4 py-6 text-center">
            <div className="text-[14px] text-[var(--bone-90)]">Nothing connected yet</div>
            <div className="mx-auto mt-1 max-w-[320px] text-[12.5px] leading-[1.5] text-[var(--bone-60)]">
              Pick a provider below — local ones need no key, cloud models and search providers need one.
            </div>
          </div>
        ) : (
          <>
            {localConnected.map((s) => {
              const probe = cfg.local[s.id];
              return connectedRow({
                id: s.id,
                monogram: s.id,
                title: s.label,
                status: `Running · ${probe.models?.length ?? 0} model${(probe.models?.length ?? 0) === 1 ? "" : "s"}`,
                tone: "green",
                testKeyName: `local:${s.id}`,
                onTest: () => void testServer(s.id),
                menu: [
                  {
                    label: "Change address",
                    onSelect: () => {
                      setEditing(`local:${s.id}`);
                      setDraft(cfg.localUrls[s.urlKey]);
                    },
                  },
                ],
              });
            })}
            {keysConnected.map((p) => {
              const state = cfg.keys[p.key];
              const test = tests[`key:${p.key}`];
              return connectedRow({
                id: p.key,
                monogram: p.key,
                title: p.label,
                status: `Key saved · ends in ${state.last4 ?? "••••"}`,
                tone: keyDot(p.key, state, test),
                testKeyName: `key:${p.key}`,
                onTest: () => void testKey(p.key),
                menu: [
                  {
                    label: "Replace key",
                    onSelect: () => {
                      setEditing(`key:${p.key}`);
                      setDraft("");
                    },
                  },
                  { label: "Remove key", danger: true, onSelect: () => void clearKey(p.key) },
                ],
              });
            })}
            {searxngConfigured
              ? connectedRow({
                  id: "searxng",
                  monogram: "searxng",
                  title: "SearXNG",
                  status: cfg.web.searxng_url ?? "",
                  tone: tests.searxng?.status === "ok" ? "green" : tests.searxng?.status === "fail" ? "red" : "amber",
                  testKeyName: "searxng",
                  onTest: () => void testSearxng(),
                  menu: [
                    {
                      label: "Change address",
                      onSelect: () => {
                        setEditing("searxng");
                        setDraft(cfg.web.searxng_url ?? "");
                      },
                    },
                    { label: "Remove", danger: true, onSelect: () => void clearSearxng() },
                  ],
                })
              : null}
          </>
        )}
      </SettingsSection>

      <SettingsSection label="Browse all providers">
        {BROWSE_GROUPS.map((group, gi) => (
          <div key={group.label}>
            <div className={cn("px-4 pb-1 text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--bone-35)]", gi === 0 ? "pt-3.5" : "pt-4")}>
              {group.label}
            </div>
            <div className="divide-y divide-[var(--bone-6)]">
              {group.items.map((item) => {
                if (item.kind === "duckduckgo") {
                  return (
                    <div key="duckduckgo" className="flex items-center gap-3 px-4 py-3">
                      <Monogram id="duckduckgo" />
                      <div className="min-w-0 flex-1">
                        <div className="text-[14px] leading-snug text-[var(--bone-100)]">DuckDuckGo</div>
                        <div className="mt-0.5 text-[12.5px] leading-[1.5] text-[var(--bone-60)]">
                          Free web search — built in, no key needed.
                        </div>
                      </div>
                      <span className="flex items-center gap-1 text-[12px] text-[var(--bone-35)]">
                        <Check className="h-3.5 w-3.5" strokeWidth={2} />
                        Always on
                      </span>
                    </div>
                  );
                }

                const isKey = item.kind === "key";
                const isLocal = item.kind === "local";
                const id = isLocal ? `local:${item.id}` : isKey ? `key:${item.key}` : "searxng";
                const label = isLocal ? serverMeta(item.id).label : isKey ? keyMeta(item.key).label : "SearXNG";
                const configured = isLocal
                  ? cfg.local[item.id].reachable
                  : isKey
                    ? !!cfg.keys[item.key]?.configured
                    : searxngConfigured;
                const isEditing = editing === id;
                const test = tests[isLocal ? `local:${item.id}` : isKey ? `key:${item.key}` : "searxng"];
                const meta = isKey ? keyMeta(item.key) : null;

                return (
                  <div key={id}>
                    <div className="flex items-center gap-3 px-4 py-3">
                      <Monogram id={isKey ? item.key : item.kind === "local" ? item.id : "searxng"} />
                      <div className="min-w-0 flex-1">
                        <div className="text-[14px] leading-snug text-[var(--bone-100)]">{label}</div>
                        <div className="mt-0.5 text-[12.5px] leading-[1.5] text-[var(--bone-60)]">
                          {isKey ? DESCRIPTIONS[item.key] : isLocal ? DESCRIPTIONS[item.id] : DESCRIPTIONS.searxng}
                        </div>
                      </div>
                      {configured && !isEditing ? (
                        <span className="flex items-center gap-1 text-[12px] text-[#7fbf92]">
                          <Check className="h-3.5 w-3.5" strokeWidth={2} />
                          Connected
                        </span>
                      ) : null}
                      <SettingsButton
                        variant={isEditing ? "secondary" : "primary"}
                        className="h-8 px-3 text-[12.5px]"
                        disabled={busy !== null}
                        onClick={() => openEditor(item)}
                      >
                        {isEditing ? "Cancel" : configured ? "Manage" : "Connect"}
                      </SettingsButton>
                    </div>

                    {isEditing ? (
                      <div className="mx-4 mb-3.5 rounded-[12px] border border-[var(--bone-10)] bg-[var(--bone-3)] p-3">
                        <div className="flex items-center gap-2">
                          <TextInput
                            autoFocus
                            type={isKey ? "password" : "text"}
                            aria-label={`${label} ${isKey ? "API key" : "address"}`}
                            value={draft}
                            onChange={(e) => setDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key !== "Enter") return;
                              if (isKey) void saveKey(item.key, draft);
                              else if (isLocal) void detectServer(item.id, draft);
                              else void saveSearxng(draft);
                            }}
                            placeholder={isKey ? meta!.placeholder : isLocal ? cfg.localUrls[serverMeta(item.id).urlKey] : "http://localhost:8888"}
                            className={cn("flex-1", !isKey && "font-mono text-[12.5px]")}
                          />
                          {isKey && meta?.helpUrl ? (
                            <a
                              href={meta.helpUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="shrink-0 text-[12.5px] font-medium text-[var(--brand-blue)] hover:underline"
                            >
                              Get a key ↗
                            </a>
                          ) : null}
                          <SettingsButton
                            variant="primary"
                            className="h-8 px-3 text-[12.5px]"
                            disabled={busy !== null || !draft.trim()}
                            onClick={() => {
                              if (isKey) void saveKey(item.key, draft);
                              else if (isLocal) void detectServer(item.id, draft);
                              else void saveSearxng(draft);
                            }}
                          >
                            {busy === `save:${isKey ? item.key : ""}` ? "Saving…" : isLocal ? "Detect" : "Save"}
                          </SettingsButton>
                        </div>
                        {test && test.status !== "idle" ? (
                          <p className="mt-2 text-[12px]">
                            {test.status === "ok" ? (
                              <span className="text-[#7fbf92]">{test.detail ?? "Works"}</span>
                            ) : test.status === "fail" ? (
                              <span className="text-[#e0796f]">{test.detail ?? "Failed"}</span>
                            ) : (
                              <span className="text-[var(--bone-60)]">Checking…</span>
                            )}
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </SettingsSection>

      {error ? (
        <p role="alert" className="text-[13px] text-[#e0796f]">
          {error}
        </p>
      ) : null}
      <SettingsNote>
        Keys are stored only in this vault&apos;s <span className="font-mono">.flowr</span> folder on your computer and never leave it. Models are
        chosen per chat session — set your defaults in Models.
      </SettingsNote>
    </SettingsPage>
  );
}
