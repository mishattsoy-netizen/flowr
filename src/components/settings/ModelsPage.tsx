"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ChevronRight, Minus, Plus, Star, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { localClient, type AIProviderId, type LocalConfigState } from "@/data/localClient";
import { PRESETS, PRESET_IDS, PRESET_META, type AgentPresetId } from "@/lib/agent/presets";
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
  TextInput,
  TRANSITION,
} from "./kit";
import { clearModelCapabilitiesCache, getModelCapabilitiesClient } from "@/data/attachmentsClient";
import { Tooltip } from "@/components/layout/Tooltip";
import { ModelCapabilityIcons } from "@/components/models/ModelCapabilityIcons";
import { ModelPickerSelect } from "./ModelPickerMenu";
import { normalizeLanguageInput } from "@/lib/media/language";
import type { ModelCapabilities } from "@/lib/attachments/types";
import { MEDIA_TOOL_DOWNLOAD_MB, WHISPER_MODEL_BYTES, WHISPER_MODEL_LABELS } from "@/lib/media/modelSizes";

/**
 * Settings → Models: default model picker, fallback chain, creativity
 * (temperature), retry behaviour and which models show up in the chat picker.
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
    if (!configured) continue;
    for (const m of cfg.cloud?.[id] ?? []) {
      const key = `${id}:${m}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ key, provider: id, model: m, label: m, providerLabel: PROVIDER_LABELS[id] });
    }
    // Keep the current default selectable even when the provider list is empty or stale.
    if (cfg.model.provider === id && cfg.model.model) {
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

type MediaToolsStatus = {
  tools: Record<'ytDlp' | 'ffmpeg' | 'ffprobe' | 'whisper', { available: boolean; source: string; version?: string; sizeBytes?: number }>
  whisperModel: { name: string; ready: boolean; bytes: number; cloud?: boolean }
  whisperModels?: Array<{ name: string; bytes: number; downloaded: boolean; downloadedBytes: number }>
  storage?: { toolsBytes: number; modelsBytes: number; totalBytes: number }
  recommendation?: { model: string; memoryGB: number; cores: number; reason: string }
  downloads?: Array<{ id: string; model: string; status: 'running' | 'done' | 'error' | 'cancelled'; received: number; totalBytes: number; pct: number; startedAt: number; finishedAt?: number; error?: string }>
}

function friendlyMB(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
  if (bytes >= 1024 * 1024) return `${Math.round(bytes / (1024 * 1024))} MB`
  return `${Math.round(bytes / 1024)} KB`
}

const MODEL_PROVIDER_ORDER: AIProviderId[] = ["ollama", "lmstudio", "openrouter", "gemini"];

/** Build Select options separated by small provider headers (no provider suffix on rows). */
function groupModelOptions<T extends { key: string; provider: AIProviderId; label: string }>(
  list: T[],
  first: Array<{ value: string; label: string }> = [],
): Array<{ value: string; label: string; header?: boolean }> {
  const out: Array<{ value: string; label: string; header?: boolean }> = [...first];
  for (const id of MODEL_PROVIDER_ORDER) {
    const items = list.filter((o) => o.provider === id);
    if (!items.length) continue;
    out.push({ value: `__header_${id}`, label: PROVIDER_LABELS[id], header: true });
    for (const o of items) out.push({ value: o.key, label: o.label });
  }
  return out;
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

  const [autoCompress, setAutoCompress] = useState(0.9);
  const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoPersisted = useRef(0.9);

  const [capModel, setCapModel] = useState<string>("");
  const [langError, setLangError] = useState<string | null>(null);
  const [detectedCaps, setDetectedCaps] = useState<ModelCapabilities | null>(null);
  const [capsLoading, setCapsLoading] = useState(false);
  const [mediaStatus, setMediaStatus] = useState<MediaToolsStatus | null>(null);
  const [mediaBusy, setMediaBusy] = useState(false);
  const [mediaNotice, setMediaNotice] = useState<string | null>(null);
  const [modelBusy, setModelBusy] = useState<string | null>(null);
  const [mediaAdvancedOpen, setMediaAdvancedOpen] = useState(false);
  const handledDownloadsRef = useRef<Set<string>>(new Set());
  const modelWriteChain = useRef<Promise<unknown>>(Promise.resolve());

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const c = await localClient.getConfig();
      setCfg(c);
      setTemp(c.model.temperature);
      tempPersisted.current = c.model.temperature;
      const ac = typeof c.agent?.auto_compress_at === "number" ? c.agent.auto_compress_at : 0.9;
      setAutoCompress(ac);
      autoPersisted.current = ac;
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
      if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    };
  }, []);

  const options = useMemo(() => (cfg ? availableModels(cfg) : []), [cfg]);
  const chatOptions = useMemo(() => {
    if (!cfg) return [];
    return options.filter((o) => {
      const meta = cfg.modelMeta?.[o.key];
      if (meta) return meta.chat && meta.input.includes("text") && meta.output.includes("text");
      const id = o.model.toLowerCase();
      if (o.provider === "gemini" && /transcribe|lyria|banana|embedding|robots|robotics|computer-use|deep-research/.test(id)) return false;
      if (/embedding|nomic-embed/.test(id)) return false;
      return true;
    });
  }, [cfg, options]);
  const cloudVoiceModels = useMemo(() => {
    if (!cfg) return [] as string[];
    const list = [...(cfg.cloud?.gemini ?? [])];
    return [...new Set(list.filter((m) => /transcribe|whisper|voice|speech|tts|audio/i.test(m)))].sort((a, b) => a.localeCompare(b));
  }, [cfg]);
  const defaultKey = cfg?.model.model ? `${cfg.model.provider}:${cfg.model.model}` : "";
  const fallbacks = cfg?.model.fallbacks ?? [];
  const retries = cfg ? (cfg.model.retries ?? PRESETS[cfg.agent.preset]?.retries ?? 2) : 2;
  const retryDelay = String(cfg?.model.retry_delay_s ?? 2);
  const switchOnFail = cfg?.model.switch_on_fail ?? true;

  const localModelOptions = useMemo(() => {
    if (!cfg) return [] as Array<{ key: string; provider: AIProviderId; label: string }>;
    const out: Array<{ key: string; provider: AIProviderId; label: string }> = [];
    const seen = new Set<string>();
    for (const id of ["ollama", "lmstudio"] as const) {
      for (const m of cfg.local[id].models ?? []) {
        const key = `${id}:${m}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ key, provider: id, label: m });
      }
    }
    if ((cfg.model.provider === "ollama" || cfg.model.provider === "lmstudio") && cfg.model.model) {
      const key = `${cfg.model.provider}:${cfg.model.model}`;
      if (!seen.has(key)) out.push({ key, provider: cfg.model.provider, label: cfg.model.model });
    }
    return out;
  }, [cfg]);

  const refreshMediaStatus = async () => {
    try {
      const res = await fetch('/api/media/tools', { cache: 'no-store' })
      if (res.ok) setMediaStatus((await res.json()) as MediaToolsStatus)
    } catch {
      /* non-blocking */
    }
  };

  useEffect(() => {
    void refreshMediaStatus()
  }, []);

  const hasRunningDownload = !!mediaStatus?.downloads?.some((d) => d.status === "running");
  useEffect(() => {
    if (!hasRunningDownload) return;
    const timer = setInterval(() => {
      void refreshMediaStatus();
    }, 600);
    return () => clearInterval(timer);
  }, [hasRunningDownload]);

  useEffect(() => {
    for (const job of mediaStatus?.downloads ?? []) {
      if (job.status === "running" || handledDownloadsRef.current.has(job.id)) continue;
      handledDownloadsRef.current.add(job.id);
      if (job.status === "done") setMediaNotice(`${job.model} model installed.`);
      else if (job.status === "error") setError(job.error || "Download failed.");
      else if (job.status === "cancelled") setMediaNotice(`${job.model} download cancelled.`);
    }
  }, [mediaStatus]);

  useEffect(() => {
    if (capModel || localModelOptions.length === 0) return;
    setCapModel(localModelOptions[0].key);
  }, [capModel, localModelOptions]);

  useEffect(() => {
    if (!capModel) {
      setDetectedCaps(null);
      return;
    }
    const idx = capModel.indexOf(":");
    const provider = idx >= 0 ? capModel.slice(0, idx) : "";
    const model = idx >= 0 ? capModel.slice(idx + 1) : "";
    if (!provider || !model) return;
    let live = true;
    setCapsLoading(true);
    void getModelCapabilitiesClient(provider, model)
      .then((caps) => {
        if (live) setDetectedCaps(caps);
      })
      .catch(() => {
        if (live) setDetectedCaps(null);
      })
      .finally(() => {
        if (live) setCapsLoading(false);
      });
    return () => {
      live = false;
    };
  }, [capModel, cfg?.modelCapabilities]);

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

  const saveAgentPreset = async (preset: AgentPresetId) => {
    if (!cfg || cfg.agent.preset === preset) return;
    setBusy("agent");
    setError(null);
    const prevAgent = cfg.agent;
    setCfg((prev) => (prev ? { ...prev, agent: { ...prev.agent, preset } } : prev));
    try {
      const res = await localClient.patchConfig({ agent: { preset } });
      setCfg((prev) => (prev ? { ...prev, agent: res.agent } : prev));
      if (typeof res.agent?.auto_compress_at === "number") {
        autoPersisted.current = res.agent.auto_compress_at;
        setAutoCompress(res.agent.auto_compress_at);
      }
    } catch (err) {
      setCfg((prev) => (prev ? { ...prev, agent: prevAgent } : prev));
      setError(err instanceof Error ? err.message : String(err));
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

  const onAutoCompressChange = (pct: number) => {
    const v = Math.min(0.95, Math.max(0.7, pct / 100));
    setAutoCompress(v);
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    autoSaveTimer.current = setTimeout(() => {
      if (Math.abs(v - autoPersisted.current) < 0.001) return;
      localClient
        .patchConfig({ agent: { auto_compress_at: v } })
        .then((res) => {
          const saved = typeof res.agent?.auto_compress_at === "number" ? res.agent.auto_compress_at : v;
          autoPersisted.current = saved;
          setAutoCompress(saved);
          setCfg((prev) => (prev ? { ...prev, agent: { ...prev.agent, auto_compress_at: saved } } : prev));
        })
        .catch((err) => setError(err instanceof Error ? err.message : String(err)));
    }, 450);
  };

  const saveModelPrefs = (patch: Partial<LocalConfigState["model"]>) => {
    if (!cfg) return Promise.resolve();
    setError(null);
    const prev = cfg.model;
    setCfg((p) => (p ? { ...p, model: { ...p.model, ...patch } } : p));
    // Serialize PATCHes so rapid toggles (star + hide + retries) can't overwrite each other on disk.
    const write = modelWriteChain.current.then(async () => {
      try {
        const res = await localClient.patchConfig({ model: patch });
        setCfg((p) => (p ? { ...p, model: res.model } : p));
      } catch (err) {
        setCfg((p) => (p ? { ...p, model: prev } : p));
        setError(err instanceof Error ? err.message : String(err));
      }
    });
    modelWriteChain.current = write;
    return write;
  };

  const addFallback = () => {
    const used = new Set([defaultKey, ...fallbacks]);
    const next = chatOptions.find((o) => !used.has(o.key));
    if (next && fallbacks.length < 3) void saveModelPrefs({ fallbacks: [...fallbacks, next.key] });
  };

  const moveFallback = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (!cfg || j < 0 || j >= fallbacks.length) return;
    const copy = [...fallbacks];
    [copy[i], copy[j]] = [copy[j], copy[i]];
    void saveModelPrefs({ fallbacks: copy });
  };

  const setFallbackAt = (i: number, key: string) => {
    if (!cfg) return;
    const copy = fallbacks.map((x, idx) => (idx === i ? key : x));
    void saveModelPrefs({ fallbacks: copy });
  };

  const removeFallbackAt = (i: number) => {
    if (!cfg) return;
    void saveModelPrefs({ fallbacks: fallbacks.filter((_, idx) => idx !== i) });
  };

  const togglePickerPref = (field: "favourite_models" | "hidden_models", key: string) => {
    if (!cfg) return;
    const cur = cfg.model[field] ?? [];
    const next = cur.includes(key) ? cur.filter((x) => x !== key) : [...cur, key];
    void saveModelPrefs({ [field]: next });
  };

  if (loading && !cfg) return <p className="text-[14px] text-[var(--bone-60)]">Loading model settings…</p>;
  if (loadError && !cfg) {
    return (
      <div className="space-y-3">
        <p className="text-[14px] text-[#CC3925]">{loadError}</p>
        <SettingsButton onClick={() => void load()}>Retry</SettingsButton>
      </div>
    );
  }
  if (!cfg) return null;

  const favourites = new Set(cfg.model.favourite_models ?? []);
  const hidden = new Set(cfg.model.hidden_models ?? []);
  const optionByKey = (k: string) => options.find((o) => o.key === k);
  const capOverrides = cfg.modelCapabilities ?? {};
  const capOverrideCount = Object.keys(capOverrides).length;
  const capOverride = capModel ? capOverrides[capModel] : undefined;
  const capOn = (flag: "vision" | "video" | "pdf" | "audio" | "tools"): boolean => {
    if (capOverride && typeof capOverride[flag] === "boolean") return capOverride[flag] as boolean;
    return !!detectedCaps?.[flag];
  };
  const persistCapabilities = async (
    next: Record<string, { vision?: boolean; video?: boolean; pdf?: boolean; audio?: boolean; tools?: boolean; context_window?: number }>,
    prev: Record<string, { vision?: boolean; video?: boolean; pdf?: boolean; audio?: boolean; tools?: boolean; context_window?: number }>,
  ) => {
    setCfg((p) => (p ? { ...p, modelCapabilities: next } : p));
    setError(null);
    try {
      const res = await localClient.patchConfig({ model_capabilities: next });
      setCfg((p) => (p ? { ...p, modelCapabilities: res.modelCapabilities ?? next } : p));
      clearModelCapabilitiesCache();
      if (capModel) {
        const idx = capModel.indexOf(":");
        const caps = await getModelCapabilitiesClient(capModel.slice(0, idx), capModel.slice(idx + 1));
        setDetectedCaps(caps);
      }
      void load();
    } catch (err) {
      setCfg((p) => (p ? { ...p, modelCapabilities: prev } : p));
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  const setCapFlag = (flag: "vision" | "video" | "pdf" | "audio" | "tools", value: boolean) => {
    if (!capModel) return;
    const prev = capOverrides;
    const next = { ...prev, [capModel]: { ...(prev[capModel] ?? {}), [flag]: value } };
    void persistCapabilities(next, prev);
  };
  const clearCapOverride = () => {
    if (!capModel) return;
    const prev = capOverrides;
    const next = { ...prev };
    delete next[capModel];
    void persistCapabilities(next, prev);
  };
  const saveMedia = async (patch: Partial<NonNullable<typeof cfg.media>>) => {
    if (!cfg) return
    const prev = cfg.media
    const next = { whisper_model: 'base', language: '', max_duration_min: 120, cookies_file: '', ...(prev ?? {}), ...patch }
    setCfg((p) => (p ? { ...p, media: next } : p))
    setError(null)
    setMediaNotice(null)
    try {
      const res = await localClient.patchConfig({ media: patch })
      setCfg((p) => (p ? { ...p, media: res.media ?? next } : p))
      void refreshMediaStatus()
    } catch (err) {
      setCfg((p) => (p ? { ...p, media: prev } : p))
      setError(err instanceof Error ? err.message : String(err))
    }
  };
  const prepareMediaTools = async () => {
    setMediaBusy(true)
    setMediaNotice(null)
    setError(null)
    try {
      const res = await fetch('/api/media/tools', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'prepare' }) })
      const j = (await res.json()) as { error?: string; done?: string[] }
      if (!res.ok) throw new Error(j.error || 'Could not prepare tools.')
      setMediaNotice(j.done?.length ? `Shared tools ready: ${j.done.join(', ')}.` : 'Shared tools already ready — no Whisper model was downloaded.')
      await refreshMediaStatus()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setMediaBusy(false)
    }
  };
  const installModel = async (model: string) => {
    if (modelBusy || hasRunningDownload) return
    setError(null)
    setMediaNotice(null)
    try {
      const res = await fetch('/api/media/tools', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'download-model', model }),
      })
      const j = (await res.json().catch(() => ({}))) as { error?: string; job?: { status?: string; error?: string } }
      if (!res.ok) throw new Error(j.error || 'Download failed.')
      if (j.job?.status === 'error') throw new Error(j.job.error || 'Download failed.')
      await refreshMediaStatus()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      void refreshMediaStatus()
    }
  }
  const cancelModel = async (model: string) => {
    if (modelBusy) return
    setError(null)
    setMediaNotice(null)
    setModelBusy(model)
    try {
      const res = await fetch('/api/media/tools', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'cancel-download', model }),
      })
      const j = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) throw new Error(j.error || 'Could not cancel download.')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setModelBusy(null)
      await refreshMediaStatus()
    }
  }
  const removeModel = async (model: string) => {
    if (modelBusy || hasRunningDownload) return
    setError(null)
    setMediaNotice(null)
    setModelBusy(model)
    try {
      const res = await fetch(`/api/media/tools?model=${encodeURIComponent(model)}`, { method: 'DELETE' })
      const j = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) throw new Error(j.error || 'Could not remove model.')
      setMediaNotice(`${model} model removed.`)
      await refreshMediaStatus()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setModelBusy(null)
    }
  }
  const saveCapContextWindow = (raw: string) => {
    if (!capModel) return;
    const prev = capOverrides;
    const entry = { ...(prev[capModel] ?? {}) };
    const trimmed = raw.trim();
    if (!trimmed) {
      if (entry.context_window === undefined) return;
      delete entry.context_window;
    } else {
      const n = Number(trimmed);
      if (!Number.isFinite(n)) {
        setError("Context window must be a number of tokens (1024–4,000,000).");
        return;
      }
      const clamped = Math.min(4_000_000, Math.max(1024, Math.round(n)));
      if (entry.context_window === clamped) return;
      entry.context_window = clamped;
    }
    const next = { ...prev };
    if (Object.keys(entry).length > 0) next[capModel] = entry;
    else delete next[capModel];
    void persistCapabilities(next, prev);
  };
  const canAddFallback =
    fallbacks.length < 3 && chatOptions.some((o) => o.key !== defaultKey && !fallbacks.includes(o.key));

  const ICON_BTN = cn(
    "flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-[var(--bone-60)]",
    TRANSITION,
    FOCUS_RING,
    "hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)] disabled:pointer-events-none disabled:opacity-30",
  );
  const STEP_BTN = cn(
    "flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--bone-10)] text-[var(--bone-100)]",
    TRANSITION,
    FOCUS_RING,
    "hover:bg-[var(--bone-15)] disabled:pointer-events-none disabled:opacity-35",
  );
  const ADD_BTN = cn(
    "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 self-end whitespace-nowrap rounded-[8px] bg-[var(--bone-10)] px-3 text-[12.5px] font-medium leading-none text-[var(--bone-100)]",
    TRANSITION,
    FOCUS_RING,
    "hover:bg-[var(--bone-15)] disabled:pointer-events-none disabled:opacity-40",
  );

  const sharedToolsReady =
    !!mediaStatus && mediaStatus.tools.ytDlp.available && mediaStatus.tools.ffmpeg.available && mediaStatus.tools.whisper.available;

  return (
    <SettingsPage
      title="Models"
      lead="How Flowr talks to AI: your default model, a fallback chain when it fails, how creative it should be, and which models appear in the chat picker."
    >
      <SettingsSection
        label="Agent"
        description="How much Flowr's agent is allowed to do. Presets bundle limits and tools — Light stays in the vault and web, Default adds shell approvals and MCP, Max removes the limits."
      >
        <div className="grid grid-cols-1 gap-2 p-2 sm:grid-cols-3">
          {PRESET_IDS.map((id) => {
            const meta = PRESET_META[id];
            const vaultPreset = cfg?.agent.preset ?? "default";
            const active = vaultPreset === id;
            const customised = active && Object.keys(cfg?.agent.overrides ?? {}).length > 0;
            return (
              <button
                key={id}
                type="button"
                disabled={busy !== null}
                onClick={() => void saveAgentPreset(id)}
                className={cn(
                  "flex flex-col items-start gap-1.5 rounded-[12px] border p-3 text-left transition-colors disabled:pointer-events-none disabled:opacity-60",
                  active
                    ? "border-[var(--brand-blue)] bg-[var(--tone-blue-soft)]"
                    : "border-transparent bg-[var(--bone-6)] hover:bg-[var(--bone-10)]",
                )}
              >
                <span className="flex w-full items-center justify-between gap-2">
                  <span className="text-[13.5px] font-medium leading-none text-[var(--bone-100)]">{meta.label}</span>
                  {customised ? (
                    <span className="text-[11.5px] font-normal text-[var(--bone-60)]">Customised</span>
                  ) : null}
                </span>
                <span className="text-[12.5px] font-normal leading-snug text-[var(--bone-70)]">{meta.description}</span>
                <span className="text-[12px] font-normal leading-snug text-[var(--bone-60)]">{meta.goodFor}</span>
              </button>
            );
          })}
        </div>
      </SettingsSection>

      <SettingsSection label="Default model">
        <SettingsRow
          title={options.length === 0 ? "No models available yet" : "Default model"}
          description={
            options.length === 0
              ? "Connect a local server or add a cloud key in Providers, then come back to pick your default."
              : "Used for new chats unless you pick another model in the chat."
          }
          control={
            options.length > 0 ? (
              <ModelPickerSelect
                cfg={cfg}
                ariaLabel="Default model"
                value={defaultKey}
                onChange={(v) => void saveDefault(v)}
                disabled={busy !== null}
                allowNone
                noneLabel="No default model"
                onRefresh={() => void load()}
                refreshing={loading}
                className="w-[300px]"
              />
            ) : undefined
          }
        />
      </SettingsSection>

      <SettingsSection
        label="Fallback chain"
        description="If the default model fails, Flowr tries the next one in order."
        action={<span>{fallbacks.length} of 3</span>}
      >
        <div className="flex flex-col gap-2 p-2">
          {fallbacks.map((fbKey, i) => (
            <div key={`${fbKey}-${i}`} className="flex items-center gap-1 rounded-[12px] bg-[var(--bone-6)] p-1 pl-3">
              <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium leading-none text-[var(--bone-100)]">Fallback {i + 1}</span>
              <ModelPickerSelect
                cfg={cfg}
                ariaLabel={`Fallback ${i + 1} model`}
                value={optionByKey(fbKey) ? fbKey : ""}
                onChange={(v) => setFallbackAt(i, v)}
                allowNone
                noneLabel="Choose a model…"
                placeholder="Choose a model…"
                className="w-[236px]"
              />
              <button type="button" aria-label={`Move fallback ${i + 1} up`} className={ICON_BTN} disabled={i === 0} onClick={() => moveFallback(i, -1)}>
                <ArrowUp className="h-3.5 w-3.5" strokeWidth={2} />
              </button>
              <button
                type="button"
                aria-label={`Move fallback ${i + 1} down`}
                className={ICON_BTN}
                disabled={i === fallbacks.length - 1}
                onClick={() => moveFallback(i, 1)}
              >
                <ArrowDown className="h-3.5 w-3.5" strokeWidth={2} />
              </button>
              <button
                type="button"
                aria-label={`Remove fallback ${i + 1}`}
                className={ICON_BTN}
                onClick={() => removeFallbackAt(i)}
              >
                <X className="h-3.5 w-3.5" strokeWidth={2} />
              </button>
            </div>
          ))}
          <button type="button" className={cn(ADD_BTN, fallbacks.length > 0 && "bg-[var(--bone-6)] hover:bg-[var(--bone-10)]")} disabled={!canAddFallback} onClick={addFallback}>
            <Plus className="h-3.5 w-3.5" strokeWidth={2} />
            Add fallback model
          </button>
        </div>
      </SettingsSection>

      <SettingsSection
        label="Model capabilities override"
        collapsible
        defaultOpen={false}
        summary={capOverrideCount > 0 ? `${capOverrideCount} override${capOverrideCount === 1 ? "" : "s"}` : "Detected"}
        description="Flowr detects these from the provider. Override them for local models when the guess is wrong — for example a VLM reported as text-only, or a custom context window."
      >
        {localModelOptions.length === 0 ? (
          <SettingsRow
            title="No local models connected"
            description="Connect Ollama or LM Studio in Providers, or pick a cloud model — cloud capabilities are detected automatically."
          />
        ) : (
          <>
            <SettingsRow
              title="Local model"
              description="Choose a local model to inspect or override. Cloud models (Gemini/OpenRouter) are detected from their provider metadata."
              control={
                <Select
                  ariaLabel="Local model for capability overrides"
                  value={capModel}
                  onChange={(v) => setCapModel(v)}
                  options={groupModelOptions(localModelOptions)}
                  className="w-[300px]"
                />
              }
            />
            <SettingsToggleRow
              title="Vision (images)"
              description={
                capsLoading
                  ? "Checking detected capability…"
                  : "Model can see image attachments. Turn on for local VLMs that Flowr didn't recognize."
              }
              checked={capOn("vision")}
              onChange={(v) => setCapFlag("vision", v)}
            />
            <SettingsToggleRow
              title="PDF / files"
              description="Send PDFs natively as files instead of extracted text."
              checked={capOn("pdf")}
              onChange={(v) => setCapFlag("pdf", v)}
            />
            <SettingsToggleRow
              title="Video"
              description="Model accepts video attachments."
              checked={capOn("video")}
              onChange={(v) => setCapFlag("video", v)}
            />
            <SettingsToggleRow
              title="Audio"
              description="Saved for audio-capable models. Uploaded audio/video is transcribed through Media transcription instead of being played natively."
              checked={capOn("audio")}
              onChange={(v) => setCapFlag("audio", v)}
            />
            <SettingsToggleRow
              title="Tools"
              description="Hint that this local model supports tool calling."
              checked={capOn("tools")}
              onChange={(v) => setCapFlag("tools", v)}
            />
            <SettingsRow
              title="Context window"
              description="Manual token window override. Leave empty to use the detected window."
              control={
                <div className="flex items-center gap-2">
                  <TextInput
                    key={`${capModel}-${capOverride?.context_window ?? "auto"}`}
                    type="number"
                    min={1024}
                    max={4_000_000}
                    step={1024}
                    aria-label="Context window override"
                    placeholder={detectedCaps?.contextWindow ? String(detectedCaps.contextWindow) : "Automatic"}
                    defaultValue={capOverride?.context_window ? String(capOverride.context_window) : ""}
                    onBlur={(e) => saveCapContextWindow(e.currentTarget.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                    }}
                    className="w-[140px]"
                  />
                  <span className="text-[12px] text-[var(--bone-60)]">tokens</span>
                </div>
              }
            />
            <SettingsRow
              title="Overrides"
              description={capOverride ? "Using manual capability overrides for this model." : "Using automatically detected capabilities."}
              control={
                <SettingsButton disabled={!capOverride} onClick={clearCapOverride}>
                  Use detected
                </SettingsButton>
              }
            />
          </>
        )}
      </SettingsSection>

      <SettingsSection
        label="Media transcription"
        description="Transcribe YouTube and other public links (captions first, local Whisper fallback) or uploaded audio/video files. Free and local-first — no cloud speech API."
      >
        <SettingsRow
          title="Whisper model"
          description={
            (() => {
              const current = cfg.media?.whisper_model ?? "base"
              const localInstalled = (mediaStatus?.whisperModels ?? []).filter((m) => m.downloaded)
              const cloudAvailable = cloudVoiceModels.map((m) => `gemini:${m}`)
              if (!mediaStatus) return "Checking installed models…"
              if (current.startsWith("gemini:")) {
                if (cloudAvailable.includes(current)) {
                  return `Cloud transcription via ${current.slice(7)} (Gemini API). Captions are still tried first for links; uploaded audio is sent to Gemini for transcription using your connected key.`
                }
                return `Current choice “${current}” isn’t available — reconnect Gemini in Providers or pick another model.`
              }
              const sel = current as keyof typeof WHISPER_MODEL_BYTES
              if (!localInstalled.some((m) => m.name === sel)) {
                return `Current choice “${current}” (${friendlyMB(WHISPER_MODEL_BYTES[sel] ?? 0)}) isn’t installed. Install it below or pick an available voice model.`
              }
              const cloudNote = cloudAvailable.length ? " Cloud voice models from connected providers are listed too." : ""
              return `Local transcriptions use the selected installed model (${friendlyMB(WHISPER_MODEL_BYTES[sel])}).${cloudNote}`
            })()
          }
          control={
            <Select
              ariaLabel="Whisper model"
              value={(() => {
                const current = cfg.media?.whisper_model ?? "base"
                const localOk = (mediaStatus?.whisperModels ?? []).some((m) => m.downloaded && m.name === current)
                const cloudOk = current.startsWith("gemini:") && cloudVoiceModels.includes(current.slice(7))
                return localOk || cloudOk ? current : ""
              })()}
              onChange={(v) => void saveMedia({ whisper_model: v })}
              options={[
                ...((mediaStatus?.whisperModels ?? []).some((m) => m.downloaded)
                  ? [
                      { value: "__h_local_whisper", label: "Local Whisper", header: true },
                      ...(mediaStatus?.whisperModels ?? [])
                        .filter((m) => m.downloaded)
                        .map((m) => ({
                          value: m.name,
                          label: `${WHISPER_MODEL_LABELS[m.name as keyof typeof WHISPER_MODEL_LABELS]} · ${friendlyMB(m.downloadedBytes || m.bytes)}`,
                        })),
                    ]
                  : []),
                ...(cloudVoiceModels.length
                  ? [
                      { value: "__h_gemini_voice", label: "Gemini API", header: true },
                      ...cloudVoiceModels.map((m) => ({ value: `gemini:${m}`, label: m })),
                    ]
                  : []),
              ]}
              placeholder={!mediaStatus ? "Checking…" : "Pick a voice model"}
              disabled={!mediaStatus || ((mediaStatus.whisperModels ?? []).every((m) => !m.downloaded) && cloudVoiceModels.length === 0)}
              className="w-[330px]"
            />
          }
        />
        <div className="mx-4 mb-4 rounded-[12px] bg-[var(--bone-6)] p-1">
          {(Object.keys(WHISPER_MODEL_BYTES) as Array<keyof typeof WHISPER_MODEL_BYTES>).map((m) => {
            const info = mediaStatus?.whisperModels?.find((x) => x.name === m)
            const installed = !!info?.downloaded
            const installedCount = (mediaStatus?.whisperModels ?? []).filter((x) => x.downloaded).length
            const progress = (mediaStatus?.downloads ?? []).find((d) => d.model === m && d.status === "running") ?? null
            const busy = modelBusy === m
            const [namePart, descPart] = WHISPER_MODEL_LABELS[m].split(" — ")
            const anyBusy = hasRunningDownload || !!modelBusy
            return (
              <div key={m} className="flex items-center justify-between gap-3 rounded-[8px] px-3 py-2">
                <div className="min-w-0">
                  <div className="text-[13px] font-medium leading-snug text-[var(--bone-90)]">
                    {namePart}
                    <span className="font-normal text-[var(--bone-60)]"> · {descPart} · {friendlyMB(WHISPER_MODEL_BYTES[m])}</span>
                    {mediaStatus?.recommendation?.model === m ? (
                      <Tooltip content={mediaStatus.recommendation.reason} delay={200} position="top" ignoreSuppression>
                        <span className="ml-2 inline-flex h-[20px] max-w-full items-center rounded-full bg-[var(--tone-blue-soft)] px-2 align-middle text-[11px] font-medium leading-none text-[var(--bone-90)]">
                          Recommended for your machine
                        </span>
                      </Tooltip>
                    ) : null}
                  </div>
                  <div className="mt-0.5 text-[12px] leading-snug text-[var(--bone-60)]">
                    {installed
                      ? `Installed${info?.downloadedBytes ? ` · ${friendlyMB(info.downloadedBytes)} on disk` : ""}`
                      : "Not installed"}
                  </div>
                  {progress ? (
                    <div className="mt-1.5 w-[240px] max-w-full">
                      <div className="h-[3px] overflow-hidden rounded-full bg-[var(--bone-10)]">
                        <div
                          className="h-full rounded-full bg-[var(--brand-blue)] transition-[width] duration-200"
                          style={{ width: `${Math.max(2, Math.min(100, progress.pct))}%` }}
                        />
                      </div>
                      <div className="mt-1 text-[11.5px] tabular-nums text-[var(--bone-60)]">
                        {friendlyMB(progress.received)} / {friendlyMB(progress.totalBytes)} · {progress.pct.toFixed(1)}%
                      </div>
                    </div>
                  ) : null}
                </div>
                <div className="shrink-0">
                  {installed ? (
                    installedCount > 1 ? (
                      <SettingsButton variant="danger" className="h-8" disabled={anyBusy} onClick={() => void removeModel(m)}>
                        {busy ? "Removing…" : "Remove"}
                      </SettingsButton>
                    ) : (
                      <span className="text-[11.5px] text-[var(--bone-35)]">Only installed</span>
                    )
                  ) : progress ? (
                    <SettingsButton variant="secondary" className="h-8" disabled={busy} onClick={() => void cancelModel(m)}>
                      {busy ? "Cancelling…" : "Cancel"}
                    </SettingsButton>
                  ) : (
                    <SettingsButton variant="primary" className="h-8" disabled={anyBusy} onClick={() => void installModel(m)}>
                      Install
                    </SettingsButton>
                  )}
                </div>
              </div>
            )
          })}
        </div>
        {mediaNotice ? <div className="px-4 pb-3 text-[12.5px] text-[var(--bone-60)]">{mediaNotice}</div> : null}
        <button
          type="button"
          aria-expanded={mediaAdvancedOpen}
          onClick={() => setMediaAdvancedOpen((v) => !v)}
          className={cn(
            "flex w-full items-center gap-1.5 px-4 py-3 text-left text-[13px] font-medium leading-[18px] text-[var(--bone-90)] hover:text-[var(--bone-100)]",
            FOCUS_RING,
          )}
        >
          <span>Advanced</span>
          <ChevronRight
            className={cn("h-4 w-4 shrink-0 text-[var(--bone-35)] transition-transform duration-200 ease-out", mediaAdvancedOpen && "rotate-90")}
            strokeWidth={2}
          />
          {!mediaAdvancedOpen ? (
            <span className="ml-auto truncate pl-3 text-[12px] font-normal text-[var(--bone-60)]">
              Language · duration · shared tools · disk use
            </span>
          ) : null}
        </button>
        <div
          className={cn(
            "grid transition-[grid-template-rows,opacity] duration-200 ease-out",
            mediaAdvancedOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
          )}
        >
          <div className="overflow-hidden">
        <SettingsRow
          title="Spoken language"
          description={
            langError ? (
              <span className="text-red-400">{langError}</span>
            ) : (
              "Optional language hint for transcription (en, cs, ru… or a language name). Leave empty to auto-detect; captions still use the original-language track. Typing on a Russian keyboard layout is understood too."
            )
          }
          control={
            <TextInput
              key={`media-lang-${cfg.media?.language ?? ""}`}
              aria-label="Spoken language"
              placeholder="Auto"
              defaultValue={cfg.media?.language ?? ""}
              onChange={() => {
                if (langError) setLangError(null)
              }}
              onBlur={(e) => {
                const normalized = normalizeLanguageInput(e.currentTarget.value)
                if (normalized === null) {
                  setLangError("Not a language code — use e.g. en, cs, ru or a name like “czech”.")
                  return
                }
                e.currentTarget.value = normalized
                if (normalized !== (cfg.media?.language ?? "")) void saveMedia({ language: normalized })
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur()
              }}
              className={cn("w-[120px]", langError && "ring-1 ring-red-500/70")}
            />
          }
        />
        <SettingsRow
          title="Max media duration"
          description="Longer files are rejected before download/transcription. Minutes (1–360)."
          control={
            <div className="flex items-center gap-2">
              <TextInput
                key={`media-dur-${cfg.media?.max_duration_min ?? 120}`}
                type="number"
                min={1}
                max={360}
                aria-label="Max media duration minutes"
                defaultValue={String(cfg.media?.max_duration_min ?? 120)}
                onBlur={(e) => {
                  const n = Math.round(Number(e.currentTarget.value))
                  if (Number.isFinite(n) && n !== (cfg.media?.max_duration_min ?? 120)) void saveMedia({ max_duration_min: n })
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur()
                }}
                className="w-[92px]"
              />
              <span className="text-[12px] text-[var(--bone-60)]">minutes</span>
            </div>
          }
        />
        <SettingsRow
          title="Shared tools"
          description={
            mediaStatus
              ? [
                  `yt-dlp ${mediaStatus.tools.ytDlp.available ? (mediaStatus.tools.ytDlp.sizeBytes ? `ready (${friendlyMB(mediaStatus.tools.ytDlp.sizeBytes)})` : "ready (system install)") : `downloads on demand (~${MEDIA_TOOL_DOWNLOAD_MB.ytDlp} MB)`}`,
                  `ffmpeg ${mediaStatus.tools.ffmpeg.available ? (mediaStatus.tools.ffmpeg.sizeBytes ? `ready (${friendlyMB(mediaStatus.tools.ffmpeg.sizeBytes)})` : "ready (system install)") : `downloads on demand (~${MEDIA_TOOL_DOWNLOAD_MB.ffmpegWin} MB on Windows)`}`,
                  `whisper.cpp ${mediaStatus.tools.whisper.available ? (mediaStatus.tools.whisper.sizeBytes ? `ready (${friendlyMB(mediaStatus.tools.whisper.sizeBytes)} exe + DLLs)` : "ready") : `downloads on demand (~${MEDIA_TOOL_DOWNLOAD_MB.whisper} MB archive)`}`,
                  mediaStatus.whisperModel.cloud
                    ? `transcription model ${mediaStatus.whisperModel.name} (cloud, provider key)`
                    : `${mediaStatus.whisperModel.name} model ${mediaStatus.whisperModel.ready ? `ready (${friendlyMB(mediaStatus.whisperModel.bytes)})` : `downloads on demand (${friendlyMB(WHISPER_MODEL_BYTES[(mediaStatus.whisperModel.name as keyof typeof WHISPER_MODEL_BYTES) ?? "base"])})`}`,
                ].join(" · ")
              : "Checking installed tools…"
          }
          control={
            <SettingsButton disabled={mediaBusy || sharedToolsReady} onClick={() => void prepareMediaTools()}>
              {sharedToolsReady ? "Installed" : mediaBusy ? "Installing…" : "Install shared tools"}
            </SettingsButton>
          }
        />
        <div className="px-4 pb-3 text-[12px] leading-relaxed text-[var(--bone-60)]">
          Shared engines are downloaded automatically on first transcription; this button just pre-installs them. It never downloads a Whisper model — use Install on the model rows above.{" "}
          {mediaStatus?.recommendation
            ? `Recommended for this machine: ${mediaStatus.recommendation.model} (${mediaStatus.recommendation.reason})`
            : ""}
        </div>
        {mediaStatus?.storage ? (
          <SettingsRow
            title="Disk used in this vault"
            description={`Managed tools ${friendlyMB(mediaStatus.storage.toolsBytes)} · Whisper models ${friendlyMB(mediaStatus.storage.modelsBytes)} · total ${friendlyMB(mediaStatus.storage.totalBytes)} in .flowr/tools + .flowr/cache/media. System-wide tools (PATH) and settings JSON aren’t counted here.`}
          />
        ) : null}
        {mediaStatus && mediaStatus.tools.ytDlp.source === "path" ? (
          <div className="px-4 pb-3 text-[12px] text-[var(--bone-60)]">
            Using system tools where already installed; Flowr stores managed downloads in this vault’s .flowr/tools folder.
          </div>
        ) : null}
          </div>
        </div>
      </SettingsSection>

      <SettingsSection label="Creativity">
        <SettingsRow
          title="Temperature"
          description={`${temperatureWord(temp)} — ${temp <= 0.35 ? "sticks to the safest answer." : temp <= 0.85 ? "a good balance for everyday chat." : temp <= 1.35 ? "more varied and surprising wording." : "very varied — good for ideas, less for facts."}`}
          control={
            <div>
              <Slider ariaLabel="Temperature" value={temp} min={0} max={2} step={0.1} onChange={onTempChange} valueText={temp.toFixed(1)} />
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

      <SettingsSection label="Context">
        <SettingsRow
          title="Auto-compress at"
          description={`When a conversation fills ${Math.round(autoCompress * 100)}% of the model's context window, older rounds are summarised automatically so the chat keeps going. Higher keeps more detail, but runs longer prompts.`}
          control={
            <div>
              <Slider
                ariaLabel="Auto-compress threshold"
                value={Math.round(autoCompress * 100)}
                min={70}
                max={95}
                step={1}
                onChange={onAutoCompressChange}
                valueText={`${Math.round(autoCompress * 100)}%`}
              />
              <div className="mt-2 flex justify-between gap-2 text-[11px] leading-none text-[var(--bone-35)]">
                <span>70% · earlier</span>
                <span>95% · later</span>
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
              <button type="button" aria-label="Fewer retries" className={STEP_BTN} disabled={retries <= 1 || busy !== null} onClick={() => void saveModelPrefs({ retries: Math.max(1, retries - 1) })}>
                <Minus className="h-3.5 w-3.5" strokeWidth={2} />
              </button>
              <span className="w-6 text-center text-[13px] tabular-nums text-[var(--bone-100)]" aria-live="polite">
                {retries}
              </span>
              <button type="button" aria-label="More retries" className={STEP_BTN} disabled={retries >= 5 || busy !== null} onClick={() => void saveModelPrefs({ retries: Math.min(5, retries + 1) })}>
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
              onChange={(v) => void saveModelPrefs({ retry_delay_s: Number(v) })}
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
          onChange={(v) => void saveModelPrefs({ switch_on_fail: v })}
        />
      </SettingsSection>

      <SettingsSection label="Model picker in chats">
        <div className="flex items-center justify-between gap-4 border-b border-[var(--bone-10)] px-4 py-3">
          <div className="min-w-0">
            <div className="text-[13px] font-medium leading-snug text-[var(--bone-90)]">Show capability icons in the chat picker</div>
            <div className="mt-0.5 text-[11.5px] leading-snug text-[var(--bone-60)]">
              Shows input → output, tools and reasoning icons on each row. The chat picker is wider while shown and narrower when hidden.
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={cfg.model.picker_icons !== false}
            aria-label="Show capability icons in the chat picker"
            onClick={() => void saveModelPrefs({ picker_icons: cfg.model.picker_icons === false })}
            className={cn("shrink-0 rounded-full", FOCUS_RING)}
          >
            <Switch checked={cfg.model.picker_icons !== false} />
          </button>
        </div>
        {chatOptions.length === 0 ? (
          <div className="px-4 py-4 text-[12.5px] text-[var(--bone-60)]">No text chat models yet — connect a provider first.</div>
        ) : (
          MODEL_PROVIDER_ORDER.map((provider) => {
            const items = chatOptions.filter((o) => o.provider === provider);
            if (!items.length) return null;
            return (
              <div key={provider}>
                <div className="px-4 pb-1 pt-3 text-[11px] font-medium leading-none text-[var(--bone-60)]">{PROVIDER_LABELS[provider]}</div>
                {items.map((o) => {
                  const fav = favourites.has(o.key);
                  const shown = !hidden.has(o.key);
                  const meta = cfg.modelMeta?.[o.key];
                  return (
                    <div key={o.key} className="flex items-start justify-between gap-4 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-mono text-[13px] font-medium leading-snug text-[var(--bone-100)]">{o.label}</div>
                        {meta ? (
                          <div className="mt-1.5">
                            <ModelCapabilityIcons meta={meta} size="md" />
                          </div>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-3 pt-0.5">
                        <Tooltip content={fav ? "Favourite" : "Add to favourites"} delay={200} ignoreSuppression>
                          <button
                            type="button"
                            aria-label={fav ? `Remove ${o.label} from favourites` : `Favourite ${o.label}`}
                            aria-pressed={fav}
                            onClick={() => togglePickerPref("favourite_models", o.key)}
                            className={cn("flex h-8 w-8 items-center justify-center rounded-[8px]", TRANSITION, FOCUS_RING, "hover:bg-[var(--bone-10)]")}
                          >
                            <Star className={cn("h-4 w-4", fav ? "fill-[#D9A441] text-[#D9A441]" : "text-[var(--bone-35)]")} strokeWidth={1.75} />
                          </button>
                        </Tooltip>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={shown}
                          aria-label={`Show ${o.label} in the chat picker`}
                          onClick={() => togglePickerPref("hidden_models", o.key)}
                          className={cn("rounded-full", FOCUS_RING)}
                        >
                          <Switch checked={shown} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })
        )}
      </SettingsSection>

      {error ? (
        <p role="alert" className="text-[13px] text-[#CC3925]">
          {error}
        </p>
      ) : null}
      <SettingsNote>
        Every setting on this page saves to this vault immediately and is restored after reloading the app.
      </SettingsNote>
    </SettingsPage>
  );
}