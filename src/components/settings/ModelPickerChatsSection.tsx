"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePopupLayer, usePresenceValue } from "@/components/ui/menu";
import { createPortal } from "react-dom";
import { ArrowUpDown, Check, ChevronLeft, ChevronRight, SlidersHorizontal, Star } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AIProviderId, LocalConfigState } from "@/data/localClient";
import { ModelCapabilityIcons } from "@/components/models/ModelCapabilityIcons";
import { Tooltip } from "@/components/layout/Tooltip";
import { SearchField } from "@/components/ui/search-field";
import { ScrollFade } from "@/components/ui/ScrollFade";
import {
  FOCUS_RING,
  SettingsSection,
  Switch,
  TRANSITION,
} from "./kit";
import {
  MODEL_PICKER_PAGE_SIZE,
  MODEL_SORT_OPTIONS,
  PROVIDER_ORDER,
  activeFilterCount,
  defaultModelPickerFilters,
  filterModelEntries,
  formatPricing,
  formatPricePerMillion,
  pageNumbers,
  pricingFor,
  sortLabel,
  sortModelEntries,
  type ModelPickerEntry,
  type ModelPickerFilters,
  type ModelPickerSort,
  type ModelPriceFilter,
  type ModelVisibilityFilter,
} from "@/lib/modelPickerView";

export interface PickerChatOption {
  key: string;
  provider: AIProviderId;
  model: string;
  label: string;
  providerLabel: string;
}

type PickerRow = PickerChatOption & ModelPickerEntry;

type SavePrefs = (patch: Partial<LocalConfigState["model"]>) => Promise<void>;

const PROVIDER_LABELS: Record<AIProviderId, string> = {
  ollama: "Ollama",
  lmstudio: "LM Studio",
  openrouter: "OpenRouter",
  gemini: "Gemini API",
};

const INPUT_MODALITIES: Array<{ value: string; label: string }> = [
  { value: "text", label: "Text" },
  { value: "image", label: "Image" },
  { value: "audio", label: "Audio" },
  { value: "video", label: "Video" },
  { value: "pdf", label: "PDF" },
];

const OUTPUT_MODALITIES: Array<{ value: string; label: string }> = [
  { value: "text", label: "Text" },
  { value: "image", label: "Image" },
  { value: "audio", label: "Audio" },
  { value: "embedding", label: "Embedding" },
];

const PRICE_OPTIONS: Array<{ value: ModelPriceFilter; label: string }> = [
  { value: "any", label: "Any price" },
  { value: "free", label: "Free" },
  { value: "paid", label: "Paid" },
  { value: "under1", label: "Under $1 / 1M" },
  { value: "1to5", label: "$1 – $5 / 1M" },
  { value: "5to15", label: "$5 – $15 / 1M" },
  { value: "over15", label: "$15+ / 1M" },
];

const VISIBILITY_OPTIONS: Array<{ value: ModelVisibilityFilter; label: string }> = [
  { value: "all", label: "All models" },
  { value: "shown", label: "Shown in picker" },
  { value: "hidden", label: "Hidden from picker" },
];

type PopoverKind = "filter" | "sort";

function CheckMark() {
  return (
    <Check
      aria-hidden="true"
      style={{ width: 12, height: 12, opacity: 1, color: "var(--menu-check)" }}
      strokeWidth={3}
    />
  );
}

function FilterChoice({
  checked,
  multi,
  label,
  count,
  onClick,
}: {
  checked: boolean;
  multi?: boolean;
  label: string;
  count?: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role={multi ? "checkbox" : "radio"}
      aria-checked={checked}
      onClick={onClick}
      className="flowr-menu-item"
    >
      <span
        aria-hidden="true"
        className={cn(
          "flex h-4 w-4 shrink-0 items-center justify-center",
          multi ? "rounded-[4px]" : "rounded-full",
          checked
            ? "border border-[var(--brand-blue)] bg-[var(--brand-blue)] text-white"
            : "border border-[var(--bone-15)] bg-[var(--bone-6)] text-transparent",
        )}
      >
        {multi ? (
          <CheckMark />
        ) : (
          <span className={cn("h-1.5 w-1.5 rounded-full", checked ? "bg-white" : "bg-transparent")} />
        )}
      </span>
      <span className="min-w-0 flex-1 truncate text-[var(--bone-90)]">{label}</span>
      {typeof count === "number" ? (
        <span className="shrink-0 text-[11px] tabular-nums text-[var(--bone-35)]">{count}</span>
      ) : null}
    </button>
  );
}

function FilterHeading({ children }: { children: React.ReactNode }) {
  return (
    <div className="px-2.5 pb-1 pt-2 text-[11.5px] font-medium leading-none text-[var(--bone-35)]">
      {children}
    </div>
  );
}

function PopoverDivider() {
  return <div className="mx-1 my-1 h-px bg-[var(--bone-6)]" aria-hidden="true" />;
}

export function ModelPickerChatsSection({
  cfg,
  chatOptions,
  onSavePrefs,
  modelsLoading = false,
}: {
  cfg: LocalConfigState;
  chatOptions: PickerChatOption[];
  onSavePrefs: SavePrefs;
  /** Full model probe is still running in the background (cached lists may already be showing). */
  modelsLoading?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<ModelPickerFilters>(() => defaultModelPickerFilters());
  const [sort, setSort] = useState<ModelPickerSort>("provider");
  const [page, setPage] = useState(1);
  const [popover, setPopover] = useState<PopoverKind | null>(null);
  const [popPos, setPopPos] = useState<{ left: number; top: number; width: number; maxHeight: number; up: boolean } | null>(null);
  const popPresence = usePresenceValue(popover ? popPos : null);
  usePopupLayer(popover !== null, () => setPopover(null));

  const filterBtnRef = useRef<HTMLButtonElement | null>(null);
  const sortBtnRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);

  const hidden = useMemo(() => new Set(cfg.model.hidden_models ?? []), [cfg.model.hidden_models]);
  const favourites = useMemo(() => new Set(cfg.model.favourite_models ?? []), [cfg.model.favourite_models]);

  const rows = useMemo<PickerRow[]>(() => {
    const hiddenSet = new Set(cfg.model.hidden_models ?? []);
    const favSet = new Set(cfg.model.favourite_models ?? []);
    return chatOptions.map((o) => ({
      ...o,
      meta: cfg.modelMeta?.[o.key] ?? null,
      hidden: hiddenSet.has(o.key),
      favourite: favSet.has(o.key),
    }));
  }, [chatOptions, cfg.modelMeta, cfg.model.favourite_models, cfg.model.hidden_models]);

  const providersPresent = useMemo(() => {
    const set = new Set(chatOptions.map((o) => o.provider));
    return PROVIDER_ORDER.filter((id) => set.has(id));
  }, [chatOptions]);

  const providerCounts = useMemo(() => {
    const m = new Map<AIProviderId, number>();
    for (const o of rows) m.set(o.provider, (m.get(o.provider) ?? 0) + 1);
    return m;
  }, [rows]);

  const inputCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const o of rows) {
      for (const mod of new Set((o.meta?.input?.length ? o.meta.input : ["text"]).map((x) => x.toLowerCase()))) {
        m.set(mod, (m.get(mod) ?? 0) + 1);
      }
    }
    return m;
  }, [rows]);

  const outputCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const o of rows) {
      for (const mod of new Set((o.meta?.output?.length ? o.meta.output : ["text"]).map((x) => x.toLowerCase()))) {
        m.set(mod, (m.get(mod) ?? 0) + 1);
      }
    }
    return m;
  }, [rows]);

  const visibilityCounts = useMemo(() => {
    let shown = 0;
    for (const o of rows) if (!o.hidden) shown += 1;
    return { all: rows.length, shown, hidden: rows.length - shown };
  }, [rows]);

  const priceCounts = useMemo(() => {
    const out: Record<ModelPriceFilter, number> = {
      any: rows.length,
      free: 0,
      paid: 0,
      under1: 0,
      "1to5": 0,
      "5to15": 0,
      over15: 0,
    };
    for (const o of rows) {
      const p = pricingFor(o.meta);
      if (p) {
        if (p.inputPerMillion === 0 && p.outputPerMillion === 0) out.free += 1;
        else out.paid += 1;
        if (p.inputPerMillion < 1) out.under1 += 1;
        else if (p.inputPerMillion < 5) out["1to5"] += 1;
        else if (p.inputPerMillion < 15) out["5to15"] += 1;
        else out.over15 += 1;
      }
    }
    return out;
  }, [rows]);

  const inputModalities = useMemo(
    () => INPUT_MODALITIES.filter((m) => (inputCounts.get(m.value) ?? 0) > 0),
    [inputCounts],
  );
  const outputModalities = useMemo(
    () => OUTPUT_MODALITIES.filter((m) => (outputCounts.get(m.value) ?? 0) > 0),
    [outputCounts],
  );

  const visibleRows = useMemo(() => {
    const filtered = filterModelEntries(rows, filters, query);
    return sortModelEntries(filtered, sort);
  }, [rows, filters, query, sort]);

  const total = visibleRows.length;
  const totalPages = Math.max(1, Math.ceil(total / MODEL_PICKER_PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageRows = visibleRows.slice(
    (currentPage - 1) * MODEL_PICKER_PAGE_SIZE,
    currentPage * MODEL_PICKER_PAGE_SIZE,
  );
  const start = total === 0 ? 0 : (currentPage - 1) * MODEL_PICKER_PAGE_SIZE + 1;
  const end = Math.min(total, currentPage * MODEL_PICKER_PAGE_SIZE);

  useEffect(() => {
    if (currentPage !== page) setPage(currentPage);
  }, [currentPage, page]);

  const searchActive = query.trim().length > 0;
  const activeCount = activeFilterCount(filters, providersPresent);
  const filtered = activeCount > 0 || searchActive;

  const closePopover = useCallback(() => {
    setPopover(null);
    setPopPos(null);
  }, []);

  const openPopover = (kind: PopoverKind) => {
    if (popover === kind) {
      closePopover();
      return;
    }
    const btn = (kind === "filter" ? filterBtnRef : sortBtnRef).current;
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    const width = kind === "filter" ? 304 : 248;
    const estHeight = kind === "filter" ? 460 : 322;
    const left = Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8));
    const spaceBelow = window.innerHeight - r.bottom - 12;
    const up = spaceBelow < Math.min(estHeight, 300) && r.top > spaceBelow;
    const top = Math.max(8, up ? r.top - estHeight - 6 : r.bottom + 6);
    const maxHeight = Math.max(160, Math.min(estHeight, window.innerHeight - top - 8));
    setPopPos({ left, top, width, maxHeight, up });
    setPopover(kind);
  };

  useEffect(() => {
    if (!popover) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (
        filterBtnRef.current?.contains(t) ||
        sortBtnRef.current?.contains(t) ||
        popRef.current?.contains(t)
      ) {
        return;
      }
      closePopover();
    };
    const onScroll = (e: Event) => {
      const t = e.target as Node | null;
      if (t && popRef.current && popRef.current.contains(t)) return;
      closePopover();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        closePopover();
      }
    };
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", closePopover);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", closePopover);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [popover, closePopover]);

  const updateFilters = (next: ModelPickerFilters) => {
    setFilters(next);
    setPage(1);
  };

  const toggleProvider = (id: AIProviderId) => {
    const current = filters.providers ?? providersPresent;
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
    const normalized =
      next.length === providersPresent.length ? null : next.length === 0 ? [] : next;
    updateFilters({ ...filters, providers: normalized });
  };

  const toggleModality = (field: "inputs" | "outputs", value: string) => {
    const cur = filters[field];
    const next = cur.includes(value) ? cur.filter((x) => x !== value) : [...cur, value];
    updateFilters({ ...filters, [field]: next });
  };

  const resetFilters = () => updateFilters(defaultModelPickerFilters());

  const allShown = rows.length > 0 && rows.every((o) => !o.hidden);
  const allHidden = rows.length > 0 && rows.every((o) => o.hidden);

  const turnAllOff = () => {
    if (!rows.length) return;
    const next = new Set(cfg.model.hidden_models ?? []);
    for (const o of rows) next.add(o.key);
    void onSavePrefs({ hidden_models: [...next] });
  };

  const turnAllOn = () => {
    if (!rows.length) return;
    void onSavePrefs({ hidden_models: [] });
  };

  const togglePickerPref = (field: "favourite_models" | "hidden_models", key: string) => {
    const cur = cfg.model[field] ?? [];
    const next = cur.includes(key) ? cur.filter((x) => x !== key) : [...cur, key];
    void onSavePrefs({ [field]: next });
  };

  const clearAll = () => {
    setQuery("");
    setFilters(defaultModelPickerFilters());
    setPage(1);
  };

  const rowArticle = (o: PickerRow, showProviderLabel: boolean) => {
    const fav = favourites.has(o.key);
    const shown = !hidden.has(o.key);
    const meta = o.meta;
    const pricing = pricingFor(meta);
    const priceLabel = formatPricing(pricing);
    const priceTip = pricing
      ? pricing.inputPerMillion === 0 && pricing.outputPerMillion === 0
        ? "Free — no per-token price"
        : `Input ${formatPricePerMillion(pricing.inputPerMillion)} · Output ${formatPricePerMillion(pricing.outputPerMillion)} per 1M tokens`
      : "Pricing not provided by this provider";
    return (
      <div key={o.key} className="flex items-start justify-between gap-4 px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="truncate font-mono text-[13px] font-medium leading-snug text-[var(--bone-100)]">
            {o.label}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
            {meta ? <ModelCapabilityIcons meta={meta} size="md" /> : null}
            {showProviderLabel ? (
              <span className="text-[11px] font-medium leading-none text-[var(--bone-35)]">
                {PROVIDER_LABELS[o.provider]}
              </span>
            ) : null}
          </div>
        </div>
        <Tooltip content={priceTip} delay={250} ignoreSuppression>
          <div
            className={cn(
              "flex h-8 w-[132px] shrink-0 items-center justify-end text-right text-[12px] font-medium leading-none tabular-nums",
              pricing ? "text-[var(--bone-70)]" : "text-[var(--bone-35)]",
            )}
          >
            {priceLabel}
          </div>
        </Tooltip>
        <div className="flex h-8 w-[82px] shrink-0 items-center justify-end gap-3">
          <Tooltip content={fav ? "Favourite" : "Add to favourites"} delay={200} ignoreSuppression>
            <button
              type="button"
              aria-label={fav ? `Remove ${o.label} from favourites` : `Favourite ${o.label}`}
              aria-pressed={fav}
              onClick={() => togglePickerPref("favourite_models", o.key)}
              className={cn(
                "flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px]",
                TRANSITION,
                FOCUS_RING,
                "hover:bg-[var(--bone-10)]",
              )}
            >
              <Star
                className={cn("h-4 w-4", fav ? "fill-[#D9A441] text-[#D9A441]" : "text-[var(--bone-35)]")}
                strokeWidth={1.75}
              />
            </button>
          </Tooltip>
          <button
            type="button"
            role="switch"
            aria-checked={shown}
            aria-label={`Show ${o.label} in the chat picker`}
            onClick={() => togglePickerPref("hidden_models", o.key)}
            className={cn("flex h-8 shrink-0 items-center rounded-full", FOCUS_RING)}
          >
            <Switch checked={shown} />
          </button>
        </div>
      </div>
    );
  };

  const toolbarButton =
    "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[8px] bg-[var(--bone-6)] px-2.5 text-[12.5px] font-medium text-[var(--bone-70)] outline-none transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)] focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)]";

  const pagedGrouped = useMemo(() => {
    if (sort !== "provider") return [];
    const groups: Array<{ provider: AIProviderId; items: PickerRow[] }> = [];
    for (const id of PROVIDER_ORDER) {
      const items = pageRows.filter((o) => o.provider === id);
      if (items.length) groups.push({ provider: id, items });
    }
    return groups;
  }, [pageRows, sort]);

  return (
    <SettingsSection
      label="Model picker in chats"
      action={
        chatOptions.length > 0 ? (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={turnAllOff}
              disabled={allHidden}
              className={cn(
                "h-6 rounded-[6px] bg-[var(--bone-6)] px-2 text-[11.5px] font-medium leading-none text-[var(--bone-70)] hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)] disabled:pointer-events-none disabled:opacity-35",
                TRANSITION,
                FOCUS_RING,
              )}
            >
              Hide all
            </button>
            <button
              type="button"
              onClick={turnAllOn}
              disabled={allShown}
              className={cn(
                "h-6 rounded-[6px] bg-[var(--bone-6)] px-2 text-[11.5px] font-medium leading-none text-[var(--bone-70)] hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)] disabled:pointer-events-none disabled:opacity-35",
                TRANSITION,
                FOCUS_RING,
              )}
            >
              Show all
            </button>
          </div>
        ) : undefined
      }
    >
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
          onClick={() => void onSavePrefs({ picker_icons: cfg.model.picker_icons === false })}
          className={cn("shrink-0 rounded-full", FOCUS_RING)}
        >
          <Switch checked={cfg.model.picker_icons !== false} />
        </button>
      </div>

      {chatOptions.length === 0 ? (
        <div className="px-4 py-4 text-[12.5px] text-[var(--bone-60)]">
          {modelsLoading ? (
            <span className="inline-flex items-center gap-2">
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[var(--bone-15)] border-t-[var(--brand-blue)]" aria-hidden="true" />
              Loading models in the background…
            </span>
          ) : (
            "No text chat models yet — connect a provider first."
          )}
        </div>
      ) : (
        <>
          <div className="flex items-center gap-2 px-4 py-3">
            <SearchField
              size="sm"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search models"
              aria-label="Search models"
              className="min-w-0 flex-1"
            />
            <button
              ref={filterBtnRef}
              type="button"
              aria-haspopup="dialog"
              aria-expanded={popover === "filter"}
              aria-label="Filter models"
              onClick={() => openPopover("filter")}
              className={cn(toolbarButton, popover === "filter" && "bg-[var(--bone-10)] text-[var(--bone-100)]")}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={2} />
              Filters
              {activeCount > 0 ? (
                <span className="inline-flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-[var(--brand-blue)] px-1 text-[10.5px] font-semibold leading-none text-white">
                  {activeCount}
                </span>
              ) : null}
            </button>
            <button
              ref={sortBtnRef}
              type="button"
              aria-haspopup="menu"
              aria-expanded={popover === "sort"}
              aria-label={`Sort models (current: ${sortLabel(sort)})`}
              onClick={() => openPopover("sort")}
              className={cn(toolbarButton, popover === "sort" && "bg-[var(--bone-10)] text-[var(--bone-100)]")}
            >
              <ArrowUpDown className="h-3.5 w-3.5" strokeWidth={2} />
              Sort
              {sort !== "provider" ? (
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[var(--brand-blue)]" />
              ) : null}
            </button>
          </div>

          {total > 0 ? (
            <div className="flex items-center justify-between gap-3 border-b border-[var(--bone-6)] px-4 pb-1.5 pt-1 text-[11.5px] font-medium leading-none text-[var(--bone-35)]">
              <span>Model</span>
              <div className="flex shrink-0 items-center gap-4">
                <Tooltip content="Input / output price per 1M tokens" delay={300} ignoreSuppression>
                  <span className="w-[132px] text-right">Price / 1M</span>
                </Tooltip>
                <span className="w-[82px]" aria-hidden="true" />
              </div>
            </div>
          ) : null}

          {total === 0 ? (
            <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
              <div className="text-[13px] font-medium text-[var(--bone-70)]">No models match these filters.</div>
              <div className="text-[12px] leading-relaxed text-[var(--bone-45)]">
                Try a different search or clear the active filters.
              </div>
              {filtered ? (
                <button
                  type="button"
                  onClick={clearAll}
                  className={cn(
                    "mt-1 rounded-[8px] bg-[var(--bone-10)] px-3 py-1.5 text-[12px] font-medium text-[var(--bone-100)] hover:bg-[var(--bone-15)]",
                    TRANSITION,
                    FOCUS_RING,
                  )}
                >
                  Clear search & filters
                </button>
              ) : null}
            </div>
          ) : sort === "provider" ? (
            pagedGrouped.map((group) => (
              <div key={group.provider}>
                <div className="px-4 pb-1 pt-3 text-[11px] font-medium leading-none text-[var(--bone-60)]">
                  {PROVIDER_LABELS[group.provider]}
                </div>
                {group.items.map((o) => rowArticle(o, false))}
              </div>
            ))
          ) : (
            <div>
              {pageRows.map((o) => rowArticle(o, true))}
            </div>
          )}

          {total > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--bone-6)] px-4 py-3">
              <span className="text-[11.5px] tabular-nums leading-none text-[var(--bone-60)]">
                Showing {start}–{end} of {total}
              </span>
              <nav className="flex items-center gap-1" aria-label="Model pages">
                <button
                  type="button"
                  aria-label="Previous page"
                  disabled={currentPage <= 1}
                  onClick={() => setPage((p) => Math.max(1, Math.min(p, totalPages) - 1))}
                  className={cn(
                    "flex h-7 w-7 items-center justify-center rounded-[6px] bg-[var(--bone-6)] text-[var(--bone-100)] opacity-70 hover:bg-[var(--bone-10)] hover:opacity-100 disabled:pointer-events-none disabled:opacity-35",
                    TRANSITION,
                    FOCUS_RING,
                  )}
                >
                  <ChevronLeft className="h-3.5 w-3.5" strokeWidth={2} />
                </button>
                {pageNumbers(currentPage, totalPages).map((p, i) =>
                  p === "ellipsis" ? (
                    <span key={`e-${i}`} className="px-1 text-[12px] leading-none text-[var(--bone-35)]" aria-hidden="true">
                      …
                    </span>
                  ) : (
                    <button
                      key={p}
                      type="button"
                      aria-label={`Page ${p}`}
                      aria-current={p === currentPage ? "page" : undefined}
                      onClick={() => setPage(p)}
                      className={cn(
                        "flex h-7 min-w-7 items-center justify-center rounded-[6px] px-1.5 text-[12px] font-medium tabular-nums",
                        TRANSITION,
                        FOCUS_RING,
                        p === currentPage
                          ? "bg-[var(--brand-blue)] text-white"
                          : "bg-[var(--bone-6)] text-[var(--bone-70)] hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)]",
                      )}
                    >
                      {p}
                    </button>
                  ),
                )}
                <button
                  type="button"
                  aria-label="Next page"
                  disabled={currentPage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, Math.min(p, totalPages) + 1))}
                  className={cn(
                    "flex h-7 w-7 items-center justify-center rounded-[6px] bg-[var(--bone-6)] text-[var(--bone-100)] opacity-70 hover:bg-[var(--bone-10)] hover:opacity-100 disabled:pointer-events-none disabled:opacity-35",
                    TRANSITION,
                    FOCUS_RING,
                  )}
                >
                  <ChevronRight className="h-3.5 w-3.5" strokeWidth={2} />
                </button>
              </nav>
            </div>
          ) : null}
        </>
      )}

      {popover === "filter" && popPresence.mounted && popPresence.value
        ? createPortal(
            <div
              ref={popRef}
              className="flowr-menu fixed z-[520] overflow-hidden"
              data-popup-state={popPresence.state}
              data-popup-motion={popPresence.value.up ? "up-right" : "down-right"}
              style={{ left: popPresence.value.left, top: popPresence.value.top, width: popPresence.value.width, maxHeight: popPresence.value.maxHeight }}
              role="dialog"
              aria-label="Filter models"
            >
              <ScrollFade className="flowr-menu-scroll min-h-0 overflow-y-auto" style={{ maxHeight: Math.max(120, popPresence.value.maxHeight - 2) }}>
                <FilterHeading>Providers</FilterHeading>
                {providersPresent.map((id) => (
                  <FilterChoice
                    key={id}
                    multi
                    checked={filters.providers === null || filters.providers.includes(id)}
                    label={PROVIDER_LABELS[id]}
                    count={providerCounts.get(id) ?? 0}
                    onClick={() => toggleProvider(id)}
                  />
                ))}
                {inputModalities.length ? (
                  <>
                    <PopoverDivider />
                    <FilterHeading>Input</FilterHeading>
                    {inputModalities.map((m) => (
                      <FilterChoice
                        key={m.value}
                        multi
                        checked={filters.inputs.includes(m.value)}
                        label={m.label}
                        count={inputCounts.get(m.value) ?? 0}
                        onClick={() => toggleModality("inputs", m.value)}
                      />
                    ))}
                  </>
                ) : null}
                {outputModalities.length ? (
                  <>
                    <PopoverDivider />
                    <FilterHeading>Output</FilterHeading>
                    {outputModalities.map((m) => (
                      <FilterChoice
                        key={m.value}
                        multi
                        checked={filters.outputs.includes(m.value)}
                        label={m.label}
                        count={outputCounts.get(m.value) ?? 0}
                        onClick={() => toggleModality("outputs", m.value)}
                      />
                    ))}
                  </>
                ) : null}
                <PopoverDivider />
                <FilterHeading>Price / 1M input tokens</FilterHeading>
                {PRICE_OPTIONS.map((opt) => (
                  <FilterChoice
                    key={opt.value}
                    checked={filters.price === opt.value}
                    label={opt.label}
                    count={priceCounts[opt.value]}
                    onClick={() => updateFilters({ ...filters, price: opt.value })}
                  />
                ))}
                <PopoverDivider />
                <FilterHeading>Visibility</FilterHeading>
                {VISIBILITY_OPTIONS.map((opt) => (
                  <FilterChoice
                    key={opt.value}
                    checked={filters.visibility === opt.value}
                    label={opt.label}
                    count={visibilityCounts[opt.value]}
                    onClick={() => updateFilters({ ...filters, visibility: opt.value })}
                  />
                ))}
                <PopoverDivider />
                <div className="flex items-center justify-between gap-3 px-2.5 pb-1 pt-1.5">
                  <span className="text-[11.5px] tabular-nums leading-none text-[var(--bone-35)]">
                    {total} model{total === 1 ? "" : "s"}
                  </span>
                  <button
                    type="button"
                    onClick={resetFilters}
                    disabled={activeCount === 0}
                    className={cn(
                      "rounded-[6px] px-2 py-1 text-[12px] font-medium leading-none text-[var(--bone-70)] hover:bg-[var(--bone-6)] hover:text-[var(--bone-100)] disabled:pointer-events-none disabled:opacity-35",
                      TRANSITION,
                      FOCUS_RING,
                    )}
                  >
                    Reset filters
                  </button>
                </div>
              </ScrollFade>
            </div>,
            document.body,
          )
        : null}

      {popover === "sort" && popPresence.mounted && popPresence.value
        ? createPortal(
            <div
              ref={popRef}
              data-popup-state={popPresence.state}
              data-popup-motion={popPresence.value.up ? "up-right" : "down-right"}
              className="flowr-menu fixed z-[520] overflow-hidden"
              style={{ left: popPresence.value.left, top: popPresence.value.top, width: popPresence.value.width, maxHeight: popPresence.value.maxHeight }}
              role="menu"
              aria-label="Sort models"
            >
              <ScrollFade className="flowr-menu-scroll min-h-0 overflow-y-auto">
                {MODEL_SORT_OPTIONS.map((opt, i) => (
                  <Fragment key={opt.value}>
                    {i > 0 && MODEL_SORT_OPTIONS[i - 1].group !== opt.group ? <PopoverDivider /> : null}
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={sort === opt.value}
                      onClick={() => {
                        setSort(opt.value);
                        setPage(1);
                        closePopover();
                      }}
                      className="flowr-menu-item"
                    >
                      <span className="min-w-0 flex-1 truncate text-[var(--bone-90)]">{opt.label}</span>
                      {sort === opt.value ? (
                        <span className="inline-flex text-[var(--menu-check)]">
                          <Check
                            aria-hidden="true"
                            style={{ width: 15, height: 15, opacity: 1, color: "var(--menu-check)" }}
                            strokeWidth={2.4}
                          />
                        </span>
                      ) : null}
                    </button>
                  </Fragment>
                ))}
              </ScrollFade>
            </div>,
            document.body,
          )
        : null}
    </SettingsSection>
  );
}
