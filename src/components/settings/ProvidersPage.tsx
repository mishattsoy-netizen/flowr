"use client";

import { useCallback, useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import { cn } from "@/lib/utils";
import { BluePill } from "@/components/ui/blue-pill";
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

/**
 * Settings → Providers: AI model providers (Ollama, LM Studio, OpenRouter,
 * Gemini) and web search keys (Brave, Exa, Tavily, Firecrawl, SearXNG).
 * Keys are only ever shown as "saved · ends in 1234".
 */

type TestState = { status: "idle" | "testing" | "ok" | "fail"; detail?: string };

const BTN =
  "h-8 shrink-0 rounded-[9px] border border-[var(--bone-15)] bg-[var(--bone-5)] px-2.5 text-[12.5px] font-semibold text-[var(--bone-100)] transition-colors duration-150 hover:border-[var(--bone-30)] hover:bg-[var(--bone-10)] disabled:pointer-events-none disabled:opacity-40";
const BTN_PRIMARY =
  "h-8 shrink-0 rounded-[9px] bg-[var(--brand-blue)] px-3 text-[12.5px] font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] transition-[background-color,filter] duration-150 hover:brightness-110 disabled:pointer-events-none disabled:opacity-40";
const BTN_QUIET =
  "h-8 shrink-0 rounded-[9px] px-2.5 text-[12.5px] font-semibold text-[var(--bone-60)] transition-colors duration-150 hover:bg-[var(--bone-6)] hover:text-[#e0796f] disabled:pointer-events-none disabled:opacity-40";
const INPUT =
  "h-8 min-w-0 flex-1 rounded-[9px] border border-[var(--bone-12)] bg-[var(--bone-3)] px-2.5 text-[13px] text-[var(--bone-100)] outline-none transition-colors placeholder:text-[var(--bone-30)] focus:border-[var(--brand-blue)] focus:ring-1 focus:ring-[var(--brand-blue)]";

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

function keyTone(key: ProviderKeyName, state: KeyState | undefined, test: TestState | undefined): "gray" | "amber" | "green" | "red" {
  if (test?.status === "ok") return "green";
  if (test?.status === "fail") return "red";
  return state?.configured ? "amber" : "gray";
}

function errorText(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/failed to fetch|networkerror|load failed/i.test(msg)) return "Couldn't reach Flowr's local server.";
  return msg || "Something went wrong.";
}

export function ProvidersPage() {
  const [cfg, setCfg] = useState<LocalConfigState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [keyDrafts, setKeyDrafts] = useState<Record<string, string>>({});
  const [serverDrafts, setServerDrafts] = useState<Record<LocalProviderId, string>>({ ollama: "", lmstudio: "" });
  const [searxngDraft, setSearxngDraft] = useState("");
  const [keyTests, setKeyTests] = useState<Record<string, TestState>>({});
  const [serverTests, setServerTests] = useState<Record<string, TestState>>({});
  const [searxngTest, setSearxngTest] = useState<TestState>({ status: "idle" });
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const c = await localClient.getConfig();
      setCfg(c);
      setServerDrafts({ ollama: c.localUrls.ollama_url, lmstudio: c.localUrls.lmstudio_url });
      setSearxngDraft(c.web.searxng_url ?? "");
    } catch (err) {
      setLoadError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const applyKeys = (keys: KeysState, name?: string) => {
    setCfg((prev) => (prev ? { ...prev, keys } : prev));
    if (name) {
      setKeyDrafts((prev) => ({ ...prev, [name]: "" }));
      setKeyTests((prev) => ({ ...prev, [name]: { status: "idle" } }));
    }
  };

  const saveKey = async (name: ProviderKeyName) => {
    const value = (keyDrafts[name] ?? "").trim();
    if (!value) return;
    setBusy(`save:${name}`);
    setError(null);
    try {
      const res = await localClient.saveKeys({ setKeys: { [name]: value } });
      applyKeys(res.keys, name);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const clearKey = async (name: ProviderKeyName) => {
    setBusy(`clear:${name}`);
    setError(null);
    try {
      const res = await localClient.saveKeys({ clearKeys: [name] });
      applyKeys(res.keys, name);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const testKey = async (name: ProviderKeyName) => {
    const target = KEY_TEST_TARGET[name];
    if (!target) return;
    setBusy(`test:${name}`);
    setKeyTests((prev) => ({ ...prev, [name]: { status: "testing" } }));
    try {
      const res = await localClient.testProvider(target);
      setKeyTests((prev) => ({ ...prev, [name]: { status: res.ok ? "ok" : "fail", detail: res.detail } }));
    } catch (err) {
      setKeyTests((prev) => ({ ...prev, [name]: { status: "fail", detail: errorText(err) } }));
    } finally {
      setBusy(null);
    }
  };

  const detectServer = async (server: (typeof LOCAL_SERVERS)[number]) => {
    const url = (serverDrafts[server.id] ?? "").trim();
    if (!url) return;
    setBusy(`detect:${server.id}`);
    setError(null);
    try {
      await localClient.patchConfig({ local: { [server.urlKey]: url } });
      const next = await localClient.getConfig();
      setCfg(next);
      setServerDrafts({ ollama: next.localUrls.ollama_url, lmstudio: next.localUrls.lmstudio_url });
      const probe = next.local[server.id];
      setServerTests((prev) => ({
        ...prev,
        [server.id]: {
          status: probe.reachable ? "ok" : "fail",
          detail: probe.reachable ? `${probe.models?.length ?? 0} models available` : `Not running at ${probe.url}`,
        },
      }));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const testSearxng = async () => {
    const url = searxngDraft.trim();
    setBusy("searxng");
    setSearxngTest({ status: "testing" });
    try {
      await localClient.patchConfig({ web: { searxng_url: url } });
      const res = await localClient.testProvider("searxng");
      setSearxngTest({ status: res.ok ? "ok" : "fail", detail: res.detail });
    } catch (err) {
      setSearxngTest({ status: "fail", detail: errorText(err) });
    } finally {
      setBusy(null);
    }
  };

  if (loading && !cfg) return <p className="text-[14px] text-[var(--bone-60)]">Loading providers…</p>;
  if (loadError && !cfg) {
    return (
      <div className="space-y-3">
        <p className="text-[14px] text-[#e0796f]">{loadError}</p>
        <button type="button" className={BTN} onClick={() => void load()}>
          Retry
        </button>
      </div>
    );
  }
  if (!cfg) return null;

  const aiKeys = KEY_PROVIDERS.filter((p) => p.ai);
  const webKeys = KEY_PROVIDERS.filter((p) => !p.ai);

  return (
    <div className="space-y-7">
      <div>
        <h2 className="font-display text-[24px] leading-tight text-[var(--bone-100)]">Providers</h2>
        <p className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--bone-60)]">
          Local models run on this computer with no key. Cloud models and web search need a key — keys are stored only in this vault&apos;s{" "}
          <span className="font-mono">.flowr</span> folder.
        </p>
      </div>

      {/* AI models */}
      <section>
        <div className="mb-2.5 text-[12px] font-medium uppercase tracking-[0.08em] text-[var(--bone-60)]">AI models</div>
        <div className="space-y-1 rounded-[18px] border border-[var(--bone-10)] bg-[var(--bone-2)] p-2.5">
          {LOCAL_SERVERS.map((server) => {
            const probe = cfg.local[server.id];
            const activeModel = cfg.model.provider === server.id && cfg.model.model;
            return (
              <div key={server.id} className="rounded-[12px] px-2 py-2">
                <div className="flex items-center gap-2.5">
                  <Dot tone={busy === `detect:${server.id}` ? "pulse" : probe.reachable ? "green" : serverTests[server.id]?.status === "fail" ? "red" : "gray"} />
                  <span className="w-[92px] shrink-0 text-[14px] text-[var(--bone-100)]">{server.label}</span>
                  <input
                    value={serverDrafts[server.id]}
                    onChange={(e) => setServerDrafts((prev) => ({ ...prev, [server.id]: e.target.value }))}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void detectServer(server);
                    }}
                    spellCheck={false}
                    autoComplete="off"
                    aria-label={`${server.label} URL`}
                    placeholder="http://127.0.0.1:…"
                    className={cn(INPUT, "font-mono text-[12px]")}
                  />
                  <button type="button" className={BTN_PRIMARY} disabled={busy !== null || !serverDrafts[server.id]?.trim()} onClick={() => void detectServer(server)}>
                    {busy === `detect:${server.id}` ? "Checking…" : "Detect"}
                  </button>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 pl-[106px] text-[12px] text-[var(--bone-60)]">
                  <span>{probe.reachable ? `${probe.models?.length ?? 0} models · no key needed` : "Not running"}</span>
                  {probe.reachable && activeModel ? <span className="text-[var(--bone-90)]">Default model: {cfg.model.model}</span> : null}
                  {probe.reachable && (probe.models?.length ?? 0) > 0 ? (
                    <span className="flex flex-wrap items-center gap-1.5">
                      {probe.models!.slice(0, 3).map((m) => (
                        <BluePill key={m} selected={activeModel === m} className="h-6 max-w-[180px] px-2 text-[11px] font-mono" onClick={() => void pickModel(server.id, m)}>
                          <span className="truncate">{m}</span>
                        </BluePill>
                      ))}
                    </span>
                  ) : null}
                </div>
              </div>
            );
          })}
          <div className="mx-2 h-px bg-[var(--bone-8)]" />
          {aiKeys.map((p) => {
            const state = cfg.keys[p.key];
            const test = keyTests[p.key];
            const tone = keyTone(p.key, state, test);
            return (
              <div key={p.key} className="rounded-[12px] px-2 py-2">
                <div className="flex items-center gap-2.5">
                  <Dot tone={test?.status === "testing" ? "pulse" : tone} />
                  <span className="w-[92px] shrink-0 text-[14px] text-[var(--bone-100)]">{p.label}</span>
                  <input
                    type="password"
                    value={keyDrafts[p.key] ?? ""}
                    onChange={(e) => setKeyDrafts((prev) => ({ ...prev, [p.key]: e.target.value }))}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void saveKey(p.key);
                    }}
                    autoComplete="off"
                    spellCheck={false}
                    aria-label={`${p.label} API key`}
                    placeholder={state?.configured ? `Saved — ends in ${state.last4 ?? "••••"} (type to replace)` : p.placeholder}
                    className={cn(INPUT, "font-mono text-[12px]")}
                  />
                  {p.helpUrl ? (
                    <a
                      href={p.helpUrl}
                      target="_blank"
                      rel="noreferrer"
                      title={`Get a ${p.label} key`}
                      className="text-[var(--bone-60)] transition-colors hover:text-[var(--bone-100)]"
                    >
                      <ExternalLink className="h-4 w-4" strokeWidth={1.75} />
                    </a>
                  ) : null}
                  <button type="button" className={BTN_PRIMARY} disabled={busy !== null || !(keyDrafts[p.key] ?? "").trim()} onClick={() => void saveKey(p.key)}>
                    {busy === `save:${p.key}` ? "Saving…" : "Save"}
                  </button>
                  <button type="button" className={BTN} disabled={busy !== null || !state?.configured} onClick={() => void testKey(p.key)}>
                    {test?.status === "testing" ? "Testing…" : "Test"}
                  </button>
                  {state?.configured ? (
                    <button type="button" className={BTN_QUIET} disabled={busy !== null} onClick={() => void clearKey(p.key)}>
                      Clear
                    </button>
                  ) : null}
                </div>
                {test && test.status !== "idle" && test.status !== "testing" ? (
                  <p className={cn("mt-1.5 pl-[106px] text-[12px]", test.status === "ok" ? "text-[#7fbf92]" : "text-[#e0796f]")}>
                    {test.status === "ok" ? (test.detail ?? "Works") : (test.detail ?? "Failed")}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
      </section>

      {/* Web search */}
      <section>
        <div className="mb-2.5 text-[12px] font-medium uppercase tracking-[0.08em] text-[var(--bone-60)]">Web search</div>
        <div className="space-y-1 rounded-[18px] border border-[var(--bone-10)] bg-[var(--bone-2)] p-2.5">
          {webKeys.map((p) => {
            const state = cfg.keys[p.key];
            const test = keyTests[p.key];
            const tone = keyTone(p.key, state, test);
            return (
              <div key={p.key} className="rounded-[12px] px-2 py-2">
                <div className="flex items-center gap-2.5">
                  <Dot tone={test?.status === "testing" ? "pulse" : tone} />
                  <span className="w-[92px] shrink-0 text-[14px] text-[var(--bone-100)]">{p.label}</span>
                  <input
                    type="password"
                    value={keyDrafts[p.key] ?? ""}
                    onChange={(e) => setKeyDrafts((prev) => ({ ...prev, [p.key]: e.target.value }))}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void saveKey(p.key);
                    }}
                    autoComplete="off"
                    spellCheck={false}
                    aria-label={`${p.label} API key`}
                    placeholder={state?.configured ? `Saved — ends in ${state.last4 ?? "••••"} (type to replace)` : p.placeholder}
                    className={cn(INPUT, "font-mono text-[12px]")}
                  />
                  {p.helpUrl ? (
                    <a
                      href={p.helpUrl}
                      target="_blank"
                      rel="noreferrer"
                      title={`Get a ${p.label} key`}
                      className="text-[var(--bone-60)] transition-colors hover:text-[var(--bone-100)]"
                    >
                      <ExternalLink className="h-4 w-4" strokeWidth={1.75} />
                    </a>
                  ) : null}
                  <button type="button" className={BTN_PRIMARY} disabled={busy !== null || !(keyDrafts[p.key] ?? "").trim()} onClick={() => void saveKey(p.key)}>
                    {busy === `save:${p.key}` ? "Saving…" : "Save"}
                  </button>
                  <button type="button" className={BTN} disabled={busy !== null || !state?.configured} onClick={() => void testKey(p.key)}>
                    {test?.status === "testing" ? "Testing…" : "Test"}
                  </button>
                  {state?.configured ? (
                    <button type="button" className={BTN_QUIET} disabled={busy !== null} onClick={() => void clearKey(p.key)}>
                      Clear
                    </button>
                  ) : null}
                </div>
                {test && test.status !== "idle" && test.status !== "testing" ? (
                  <p className={cn("mt-1.5 pl-[106px] text-[12px]", test.status === "ok" ? "text-[#7fbf92]" : "text-[#e0796f]")}>
                    {test.status === "ok" ? (test.detail ?? "Works") : (test.detail ?? "Failed")}
                  </p>
                ) : null}
              </div>
            );
          })}
          <div className="mx-2 h-px bg-[var(--bone-8)]" />
          {/* SearXNG: URL + Test */}
          <div className="rounded-[12px] px-2 py-2">
            <div className="flex items-center gap-2.5">
              <Dot tone={busy === "searxng" ? "pulse" : searxngTest.status === "ok" ? "green" : searxngTest.status === "fail" ? "red" : searxngDraft.trim() ? "amber" : "gray"} />
              <span className="w-[92px] shrink-0 text-[14px] text-[var(--bone-100)]">SearXNG</span>
              <input
                value={searxngDraft}
                onChange={(e) => setSearxngDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void testSearxng();
                }}
                spellCheck={false}
                autoComplete="off"
                aria-label="SearXNG URL"
                placeholder="http://localhost:8888"
                className={cn(INPUT, "font-mono text-[12px]")}
              />
              <button type="button" className={BTN} disabled={busy !== null} onClick={() => void testSearxng()}>
                {busy === "searxng" ? "Testing…" : "Test"}
              </button>
            </div>
            {searxngTest.status === "ok" || searxngTest.status === "fail" ? (
              <p className={cn("mt-1.5 pl-[106px] text-[12px]", searxngTest.status === "ok" ? "text-[#7fbf92]" : "text-[#e0796f]")}>
                {searxngTest.detail ?? (searxngTest.status === "ok" ? "Works" : "Failed")}
              </p>
            ) : null}
          </div>
        </div>
        <p className="mt-2.5 text-[12.5px] leading-relaxed text-[var(--bone-60)]">
          Web search works without a key by default (DuckDuckGo). Add a provider above to make it faster and more reliable.
        </p>
      </section>

      {error ? (
        <p role="alert" className="text-[13px] text-[#e0796f]">
          {error}
        </p>
      ) : null}
    </div>
  );

  // pick/clear the default model straight from a detected local list
  async function pickModel(provider: LocalProviderId, model: string) {
    if (!cfg) return;
    const isSelected = cfg.model.provider === provider && cfg.model.model === model;
    const nextModel = isSelected ? "" : model;
    setBusy(`model:${model}`);
    setCfg((prev) => (prev ? { ...prev, model: { ...prev.model, provider, model: nextModel } } : prev));
    try {
      const res = await localClient.patchConfig({ model: { provider, model: nextModel } });
      setCfg((prev) => (prev ? { ...prev, model: res.model } : prev));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }
}
