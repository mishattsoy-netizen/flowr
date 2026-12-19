"use client";

import { useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { BluePill } from "@/components/ui/blue-pill";
import { localClient, type AIProviderId, type LocalConfigState } from "@/data/localClient";

/** Settings → Model: default AI provider + model + temperature (stored in flowr.yaml). */

const PROVIDERS: Array<{ id: AIProviderId; label: string }> = [
  { id: "ollama", label: "Ollama" },
  { id: "lmstudio", label: "LM Studio" },
  { id: "openrouter", label: "OpenRouter" },
  { id: "gemini", label: "Gemini API" },
];

const BTN =
  "h-8 shrink-0 rounded-[9px] border border-[var(--bone-15)] bg-[var(--bone-5)] px-3 text-[12.5px] font-semibold text-[var(--bone-100)] transition-colors duration-150 hover:border-[var(--bone-30)] hover:bg-[var(--bone-10)] disabled:pointer-events-none disabled:opacity-40";
const BTN_PRIMARY =
  "h-8 shrink-0 rounded-[9px] bg-[var(--brand-blue)] px-3 text-[12.5px] font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] transition-[background-color,filter] duration-150 hover:brightness-110 disabled:pointer-events-none disabled:opacity-40";
const INPUT =
  "h-8 min-w-0 flex-1 rounded-[9px] border border-[var(--bone-12)] bg-[var(--bone-3)] px-2.5 text-[13px] text-[var(--bone-100)] outline-none transition-colors placeholder:text-[var(--bone-30)] focus:border-[var(--brand-blue)] focus:ring-1 focus:ring-[var(--brand-blue)]";

function errorText(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/failed to fetch|networkerror|load failed/i.test(msg)) return "Couldn't reach Flowr's local server.";
  return msg || "Something went wrong.";
}

export function ModelPage() {
  const [cfg, setCfg] = useState<LocalConfigState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [modelDraft, setModelDraft] = useState("");
  const [tempDraft, setTempDraft] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const c = await localClient.getConfig();
      setCfg(c);
      setModelDraft(c.model.model);
      setTempDraft(String(c.model.temperature));
    } catch (err) {
      setLoadError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const saveModel = async (patch: { provider?: AIProviderId; model?: string; temperature?: number }, busyKey: string) => {
    if (!cfg) return;
    const previous = cfg.model;
    const next = { ...previous, ...patch };
    setBusy(busyKey);
    setError(null);
    setCfg((prev) => (prev ? { ...prev, model: next } : prev));
    try {
      const res = await localClient.patchConfig({ model: patch });
      setCfg((prev) => (prev ? { ...prev, model: res.model } : prev));
      setModelDraft(res.model.model);
      setTempDraft(String(res.model.temperature));
    } catch (err) {
      setCfg((prev) => (prev ? { ...prev, model: previous } : prev));
      setModelDraft(previous.model);
      setTempDraft(String(previous.temperature));
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  if (loading && !cfg) return <p className="text-[14px] text-[var(--bone-60)]">Loading model settings…</p>;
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

  const { provider, model, temperature } = cfg.model;
  const isLocal = provider === "ollama" || provider === "lmstudio";
  const localProbe = isLocal ? cfg.local[provider] : null;
  const localModels = localProbe?.models ?? [];
  const tempInvalid = Number.isNaN(Number(tempDraft)) || Number(tempDraft) < 0 || Number(tempDraft) > 2;

  return (
    <div className="space-y-7">
      <div>
        <h2 className="font-display text-[24px] leading-tight text-[var(--bone-100)]">Model</h2>
        <p className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--bone-60)]">
          The default AI model Flowr uses for chats and agents. Pick a local model for full privacy, or a cloud provider with a key from the Providers
          tab.
        </p>
      </div>

      {/* Provider */}
      <section>
        <div className="mb-2.5 text-[12px] font-medium uppercase tracking-[0.08em] text-[var(--bone-60)]">Provider</div>
        <div className="flex flex-wrap gap-1.5">
          {PROVIDERS.map((p) => (
            <BluePill
              key={p.id}
              selected={provider === p.id}
              className="h-8 px-3.5 text-[13px] font-sans"
              disabled={busy !== null}
              onClick={() => {
                if (p.id === provider) return;
                void saveModel({ provider: p.id, model: "" }, `provider:${p.id}`);
              }}
            >
              {p.label}
            </BluePill>
          ))}
        </div>
      </section>

      {/* Model */}
      <section>
        <div className="mb-2.5 text-[12px] font-medium uppercase tracking-[0.08em] text-[var(--bone-60)]">Model</div>
        {isLocal ? (
          localModels.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {localModels.map((m) => (
                <BluePill
                  key={m}
                  selected={model === m}
                  disabled={busy !== null}
                  className="max-w-[260px] font-mono"
                  onClick={() => void saveModel({ model: model === m ? "" : m }, `model:${m}`)}
                >
                  <span className="truncate">{m}</span>
                </BluePill>
              ))}
            </div>
          ) : (
            <p className="text-[13.5px] text-[var(--bone-60)]">
              {localProbe && !localProbe.reachable
                ? `No server running at ${localProbe.url}. Start it and press Detect in Providers, or type a model name below.`
                : "No models installed yet. Type a model name below or pull one in Ollama / LM Studio."}
            </p>
          )
        ) : null}

        {(isLocal ? !localProbe?.reachable || localModels.length === 0 : true) ? (
          <div className="mt-2.5 flex items-center gap-2.5">
            <input
              value={modelDraft}
              onChange={(e) => setModelDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && modelDraft.trim() && modelDraft.trim() !== model) void saveModel({ model: modelDraft.trim() }, "model:text");
              }}
              spellCheck={false}
              autoComplete="off"
              aria-label="Model name"
              placeholder={provider === "openrouter" ? "e.g. anthropic/claude-3.5-haiku" : provider === "gemini" ? "e.g. gemini-2.0-flash" : "Model name"}
              className={cn(INPUT, "font-mono text-[12px]")}
            />
            <button
              type="button"
              className={BTN_PRIMARY}
              disabled={busy !== null || !modelDraft.trim() || modelDraft.trim() === model}
              onClick={() => void saveModel({ model: modelDraft.trim() }, "model:text")}
            >
              Save model
            </button>
          </div>
        ) : null}
        <p className="mt-2.5 text-[12.5px] leading-relaxed text-[var(--bone-60)]">
          {model ? (
            <>
              Current model: <span className="font-mono text-[12px] text-[var(--bone-90)]">{model}</span>
            </>
          ) : (
            "No default model chosen yet — click a pill or type a model name."
          )}
        </p>
      </section>

      {/* Temperature */}
      <section>
        <div className="mb-2.5 text-[12px] font-medium uppercase tracking-[0.08em] text-[var(--bone-60)]">Temperature</div>
        <div className="flex items-center gap-2.5">
          <input
            type="number"
            min={0}
            max={2}
            step={0.1}
            value={tempDraft}
            onChange={(e) => setTempDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !tempInvalid && Number(tempDraft) !== temperature) void saveModel({ temperature: Number(tempDraft) }, "temp");
            }}
            aria-label="Temperature"
            className={cn(INPUT, "max-w-[120px] flex-none")}
          />
          <button
            type="button"
            className={BTN}
            disabled={busy !== null || tempInvalid || Number(tempDraft) === temperature}
            onClick={() => void saveModel({ temperature: Number(tempDraft) }, "temp")}
          >
            Save
          </button>
          <span className="text-[12.5px] text-[var(--bone-60)]">0 = focused, 1 = balanced, 2 = creative</span>
        </div>
        {tempInvalid ? <p className="mt-2 text-[12.5px] text-[#e0796f]">Use a number between 0 and 2.</p> : null}
      </section>

      {error ? (
        <p role="alert" className="text-[13px] text-[#e0796f]">
          {error}
        </p>
      ) : null}
    </div>
  );
}
