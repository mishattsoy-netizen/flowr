"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Minus, Plus, Star, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { BluePill } from "@/components/ui/blue-pill";
import { localClient, type AIProviderId, type LocalConfigState } from "@/data/localClient";
import {
  FOCUS_RING,
  Select,
  SettingsButton,
  SettingsNote,
  SettingsPage,
  SettingsRow,
  SettingsSection,
  SettingsToggleRow,
  Slider,
  Switch,
  TRANSITION,
} from "./kit";

/**
 * Settings → Models: default model, fallback chain, creativity (temperature),
 * retry behaviour and which models show up in the chat model picker.
 * Default model + temperature persist in flowr.yaml; the rest is preview UI.
 */

const PROVIDER_LABELS: Record<AIProviderId, string> = {
  ollama: "Ollama",
  lmstudio: "LM Studio",
  openrouter: "OpenRouter",
  gemini: "Gemini API",
};

const CLOUD_KEY: Partial<Record<AIProviderId, "OPENROUTER_API_KEY" | "GEMINI_API_KEY">> = {
  openrouter: "OPENROUTER_API_KEY",
  gemini: "GEMINI_API_KEY",
};

interface ModelOption {
  key: string;
  provider: AIProviderId;
  model: string;
  label: string;
  providerLabel: string;
}

function availableModels(cfg: LocalConfigState): ModelOption[] {
  const out: ModelOption[] = [];
  const seen = new Set<string>();
  for (const id of ["ollama", "lmstudio"] as const) {
    for (const m of cfg.local[id].models ?? []) {
      const key = `${id}:${m}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ key, provider: id, model: m, label: m, providerLabel: PROVIDER_LABELS[id] });
    }
  }
  for (const id of ["openrouter", "gemini"] as const) {
    const keyName = CLOUD_KEY[id];
    const configured = keyName ? cfg.keys[keyName]?.configured : false;
    if (configured && cfg.model.provider === id && cfg.model.model) {
      const key = `${id}:${cfg.model.model}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push({ key, provider: id, model: cfg.model.model, label: cfg.model.model, providerLabel: PROVIDER_LABELS[id] });
      }
    }
  }
  return out;
}

const TEMP_LABELS = ["Precise", "Balanced", "Creative", "Unpredictable"];

function temperatureWord(t: number): string {
  if (t <= 0.35) return "Precise";
  if (t <= 0.85) return "Balanced";
  if (t <= 1.35) return "Creative";
  return "Unpredictable";
}

export function ModelsPage() {
  const [cfg, setCfg] = useState<LocalConfigState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [temp, setTemp] = useState(0.7);
  const tempSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tempPersisted = useRef(0.7);

  // Preview-only state (not persisted yet)
  const [fallbacks, setFallbacks] = useState<string[]>([]);
  const [retries, setRetries] = useState(2);
  const [retryDelay, setRetryDelay] = useState("2");
  const [switchOnFail, setSwitchOnFail] = useState(true);
  const [favourites, setFavourites] = useState<Set<string>>(new Set());
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [favouritesFirst, setFavouritesFirst] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const c = await localClient.getConfig();
      setCfg(c);
      setTemp(c.model.temperature);
      tempPersisted.current = c.model.temperature;
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    return () => {
      if (tempSaveTimer.current) clearTimeout(tempSaveTimer.current);
    };
  }, []);

  const options = useMemo(() => (cfg ? availableModels(cfg) : []), [cfg]);
  const defaultKey = cfg?.model.model ? `${cfg.model.provider}:${cfg.model.model}` : "";

  const saveDefault = async (key: string) => {
    if (!cfg) return;
    const opt = options.find((o) => o.key === key);
    const nextProvider = opt ? opt.provider : cfg.model.provider;
    const nextModel = opt ? opt.model : "";
    setBusy("default");
    setError(null);
    setCfg((prev) => (prev ? { ...prev, model: { ...prev.model, provider: nextProvider, model: nextModel } } : prev));
    try {
      const res = await localClient.patchConfig({ model: { provider: nextProvider, model: nextModel } });
      setCfg((prev) => (prev ? { ...prev, model: res.model } : prev));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      void load();
    } finally {
      setBusy(null);
    }
  };

  const onTempChange = (v: number) => {
    setTemp(v);
    if (tempSaveTimer.current) clearTimeout(tempSaveTimer.current);
    tempSaveTimer.current = setTimeout(() => {
      if (Math.abs(v - tempPersisted.current) < 0.01) return;
      localClient
        .patchConfig({ model: { temperature: v } })
        .then((res) => {
          tempPersisted.current = res.model.temperature;
          setCfg((prev) => (prev ? { ...prev, model: res.model } : prev));
        })
        .catch((err) => setError(err instanceof Error ? err.message : String(err)));
    }, 450);
  };

  const addFallback = () => {
    const used = new Set([defaultKey, ...fallbacks]);
    const next = options.find((o) => !used.has(o.key));
    if (next && fallbacks.length < 3) setFallbacks((prev) => [...prev, next.key]);
  };

  const moveFallback = (i: number, dir: -1 | 1) => {
    setFallbacks((prev) => {
      const j = i + dir;
      if (j < 0 || j >= prev.length) return prev;
      const copy = [...prev];
      [copy[i], copy[j]] = [copy[j], copy[i]];
      return copy;
    });
  };

  const toggleSet = (setter: React.Dispatch<React.SetStateAction<Set<string>>>, key: string) => {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  if (loading && !cfg) return <p className="text-[14px] text-[var(--bone-60)]">Loading model settings…</p>;
  if (loadError && !cfg) {
    return (
      <div className="space-y-3">
        <p className="text-[14px] text-[#e0796f]">{loadError}</p>
        <SettingsButton onClick={() => void load()}>Retry</SettingsButton>
      </div>
    );
  }
  if (!cfg) return null;

  const optionByKey = (k: string) => options.find((o) => o.key === k);
  const fallbackSelectOptions = (slotIndex: number) => [
    { value: "", label: "Choose a model…" },
    ...options
      .filter((o) => o.key !== defaultKey && !fallbacks.some((f, i) => i !== slotIndex && f === o.key))
      .map((o) => ({ value: o.key, label: `${o.label} · ${o.providerLabel}` })),
  ];

  const stepBtn = cn(
    "flex h-8 w-8 items-center justify-center rounded-[9px] border border-[var(--bone-12)] bg-[var(--bone-5)] text-[var(--bone-90)]",
    TRANSITION,
    FOCUS_RING,
    "hover:border-[var(--bone-30)] hover:bg-[var(--bone-10)] disabled:pointer-events-none disabled:opacity-35",
  );

  return (
    <SettingsPage
      title="Models"
      lead="How Flowr talks to AI: your default model, a fallback chain when it fails, how creative it should be, and which models appear in the chat picker."
    >
      <SettingsSection label="Default model">
        {options.length === 0 ? (
          <div className="px-4 py-6 text-center">
            <div className="text-[14px] text-[var(--bone-90)]">No models available yet</div>
            <div className="mx-auto mt-1 max-w-[340px] text-[12.5px] leading-[1.5] text-[var(--bone-60)]">
              Connect a local server or add a cloud key in <span className="text-[var(--bone-90)]">Providers</span>, then come back here to pick your
              default.
            </div>
          </div>
        ) : (
          <div className="px-4 py-4">
            <div className="text-[12.5px] leading-[1.5] text-[var(--bone-60)]">
              Used for new chats unless you pick another model in the chat. Click the selected one again to clear it.
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Default model">
              {options.map((o) => (
                <BluePill
                  key={o.key}
                  selected={defaultKey === o.key}
                  disabled={busy !== null}
                  className="h-8 min-w-0 max-w-[320px] px-3 font-mono text-[12px]"
                  onClick={() => void saveDefault(defaultKey === o.key ? "" : o.key)}
                  title={`${o.label} · ${o.providerLabel}`}
                >
                  <span className="min-w-0 truncate">{o.label}</span>
                  <span className="shrink-0 whitespace-nowrap font-sans text-[10.5px] text-[var(--bone-60)]">{o.providerLabel}</span>
                </BluePill>
              ))}
            </div>
          </div>
        )}
      </SettingsSection>

      <SettingsSection
        label="Fallback chain"
        action={
          <span className="text-[11.5px] normal-case tracking-normal text-[var(--bone-35)]">
            {fallbacks.length}/3
          </span>
        }
      >
        {fallbacks.length === 0 ? (
          <div className="px-4 pt-3.5 text-[12.5px] leading-[1.5] text-[var(--bone-60)]">
            If the default model fails, Flowr tries the next one here. Add up to three fallback models.
          </div>
        ) : (
          fallbacks.map((fbKey, i) => (
            <SettingsRow
              key={`${fbKey}-${i}`}
              title={`Fallback ${i + 1}`}
              control={
                <div className="flex items-center gap-1.5">
                  <Select
                    ariaLabel={`Fallback ${i + 1} model`}
                    value={optionByKey(fbKey) ? fbKey : ""}
                    onChange={(v) => setFallbacks((prev) => prev.map((x, idx) => (idx === i ? v : x)))}
                    options={fallbackSelectOptions(i)}
                    className="w-[230px]"
                  />
                  <button type="button" aria-label={`Move fallback ${i + 1} up`} className={stepBtn} disabled={i === 0} onClick={() => moveFallback(i, -1)}>
                    <ArrowUp className="h-3.5 w-3.5" strokeWidth={2} />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move fallback ${i + 1} down`}
                    className={stepBtn}
                    disabled={i === fallbacks.length - 1}
                    onClick={() => moveFallback(i, 1)}
                  >
                    <ArrowDown className="h-3.5 w-3.5" strokeWidth={2} />
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove fallback ${i + 1}`}
                    className={stepBtn}
                    onClick={() => setFallbacks((prev) => prev.filter((_, idx) => idx !== i))}
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={2} />
                  </button>
                </div>
              }
            />
          ))
        )}
        <div className="px-4 py-3">
          <SettingsButton
            variant="secondary"
            className="h-8 px-3 text-[12.5px]"
            disabled={fallbacks.length >= 3 || options.filter((o) => o.key !== defaultKey && !fallbacks.includes(o.key)).length === 0}
            onClick={addFallback}
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2} />
            Add fallback model
          </SettingsButton>
        </div>
      </SettingsSection>

      <SettingsSection label="Creativity">
        <SettingsRow
          title="Temperature"
          description={`${temperatureWord(temp)} — ${temp <= 0.35 ? "sticks to the safest answer." : temp <= 0.85 ? "a good balance for everyday chat." : temp <= 1.35 ? "more varied and surprising wording." : "very varied — good for ideas, less for facts."}`}
          control={
            <div>
              <Slider
                ariaLabel="Temperature"
                value={temp}
                min={0}
                max={2}
                step={0.1}
                onChange={onTempChange}
                valueText={temp.toFixed(1)}
              />
              <div className="mt-2 flex justify-between gap-2 text-[11px] leading-none text-[var(--bone-35)]">
                {TEMP_LABELS.map((l) => (
                  <span key={l} className={cn(l === temperatureWord(temp) && "text-[var(--bone-70)]")}>
                    {l}
                  </span>
                ))}
              </div>
            </div>
          }
        />
      </SettingsSection>

      <SettingsSection label="Reliability">
        <SettingsRow
          title="Max retries"
          description="How many times to try a failed request before giving up or falling back."
          control={
            <div className="flex items-center gap-1.5">
              <button type="button" aria-label="Fewer retries" className={stepBtn} disabled={retries <= 1} onClick={() => setRetries((n) => Math.max(1, n - 1))}>
                <Minus className="h-3.5 w-3.5" strokeWidth={2} />
              </button>
              <span className="w-6 text-center text-[13px] tabular-nums text-[var(--bone-100)]" aria-live="polite">
                {retries}
              </span>
              <button type="button" aria-label="More retries" className={stepBtn} disabled={retries >= 5} onClick={() => setRetries((n) => Math.min(5, n + 1))}>
                <Plus className="h-3.5 w-3.5" strokeWidth={2} />
              </button>
            </div>
          }
        />
        <SettingsRow
          title="Wait before retrying"
          description="Pause between attempts so a busy or offline model can recover."
          control={
            <Select
              ariaLabel="Wait before retrying"
              value={retryDelay}
              onChange={setRetryDelay}
              options={[
                { value: "1", label: "1 second" },
                { value: "2", label: "2 seconds" },
                { value: "5", label: "5 seconds" },
                { value: "10", label: "10 seconds" },
              ]}
              className="w-[150px]"
            />
          }
        />
        <SettingsToggleRow
          title="Switch to the fallback model when retries fail"
          description="Keeps your chat going instead of showing an error."
          checked={switchOnFail}
          onChange={setSwitchOnFail}
        />
      </SettingsSection>

      <SettingsSection label="Model picker in chats">
        {options.length === 0 ? (
          <div className="px-4 py-4 text-[12.5px] text-[var(--bone-60)]">No models yet — connect a provider first.</div>
        ) : (
          options.map((o) => {
            const fav = favourites.has(o.key);
            const shown = !hidden.has(o.key);
            return (
              <div key={o.key} className="flex items-center justify-between gap-4 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-mono text-[13px] leading-snug text-[var(--bone-100)]">{o.label}</div>
                  <div className="mt-0.5 text-[12px] leading-none text-[var(--bone-60)]">{o.providerLabel}</div>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <button
                    type="button"
                    aria-label={fav ? `Remove ${o.label} from favourites` : `Favourite ${o.label}`}
                    aria-pressed={fav}
                    title={fav ? "Favourite" : "Add to favourites"}
                    onClick={() => toggleSet(setFavourites, o.key)}
                    className={cn("flex h-8 w-8 items-center justify-center rounded-[9px]", TRANSITION, FOCUS_RING, "hover:bg-[var(--bone-6)]")}
                  >
                    <Star className={cn("h-4 w-4", fav ? "fill-[#d39440] text-[#d39440]" : "text-[var(--bone-30)]")} strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={shown}
                    aria-label={`Show ${o.label} in the chat picker`}
                    onClick={() => toggleSet(setHidden, o.key)}
                    className={cn("rounded-full", FOCUS_RING)}
                  >
                    <Switch checked={shown} />
                  </button>
                </div>
              </div>
            );
          })
        )}
        <SettingsToggleRow
          title="Show favourites first"
          description="Favourites appear at the top of the picker inside chats."
          checked={favouritesFirst}
          onChange={setFavouritesFirst}
        />
      </SettingsSection>

      {error ? (
        <p role="alert" className="text-[13px] text-[#e0796f]">
          {error}
        </p>
      ) : null}
      <SettingsNote>
        Default model and temperature save to this vault right away. Fallback chain, retries and picker preferences are a preview — they are not
        saved yet.
      </SettingsNote>
    </SettingsPage>
  );
}