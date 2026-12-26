"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import { localClient, peekLocalConfigCache, fetchFullConfigShared, type ModelPricingState } from "@/data/localClient";
import { estimateUsageCost, summarizeUsage, type ProviderQuota, type UsageRange, type UsageRecord } from "@/lib/usage";
import { Segmented, SettingsButton, SettingsNote, SettingsPage, SettingsRow, SettingsSection, SettingsToggleRow, TextInput } from "./kit";
import { Tooltip } from "@/components/layout/Tooltip";

/**
 * Settings → Usage: real token ledger from `.flowr/state/usage.jsonl` plus live OpenRouter credit
 * quota. Local models are free; providers that omit usage frames fall back to an estimate.
 */

const RANGES: Array<{ value: UsageRange; label: string }> = [
  { value: "today", label: "Today" },
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "all", label: "All" },
];

interface UsageResponse {
  records?: UsageRecord[];
  quotas?: { openrouter?: ProviderQuota | null };
  error?: string;
}

function compact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 100_000 ? 0 : 1)}k`;
  return String(n);
}

function usd(n: number): string {
  if (!Number.isFinite(n)) return "—";
  if (n === 0) return "$0.00";
  if (n < 0.01) return `$${n.toFixed(4)}`;
  return `$${n.toFixed(2)}`;
}

function providerName(id: string): string {
  if (id === "lmstudio") return "LM Studio";
  if (id === "ollama") return "Ollama";
  if (id === "openrouter") return "OpenRouter";
  if (id === "gemini") return "Gemini";
  return id;
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-[16px] border border-[var(--bone-10)] bg-[var(--bone-2)] px-4 py-3.5">
      <div className="text-[12.5px] font-medium text-[var(--bone-60)]">{label}</div>
      <div className="mt-2 font-display text-[24px] leading-none tracking-[-0.01em] text-[var(--bone-100)]">{value}</div>
      {sub ? <div className="mt-1.5 text-[12px] leading-none text-[var(--bone-35)]">{sub}</div> : null}
    </div>
  );
}

export function UsagePage() {
  const [range, setRange] = useState<UsageRange>("7d");
  const [records, setRecords] = useState<UsageRecord[] | null>(null);
  const [quota, setQuota] = useState<ProviderQuota | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [pricingByKey, setPricingByKey] = useState<Record<string, ModelPricingState | null>>(() => {
    // Pricing comes from the model catalog — paint with whatever the session already loaded.
    const out: Record<string, ModelPricingState | null> = {};
    for (const [key, meta] of Object.entries(peekLocalConfigCache()?.modelMeta ?? {})) out[key] = meta.pricing ?? null;
    return out;
  });
  // Budget + warning live in flowr.yaml (`usage.budget`, `usage.warn_pct`, `usage.warn`).
  const cachedUsage = peekLocalConfigCache()?.usage;
  const [budget, setBudget] = useState(() => {
    const b = cachedUsage?.budget;
    return typeof b === "number" && b > 0 ? String(b) : "";
  });
  const [savedBudget, setSavedBudget] = useState<number | null>(cachedUsage?.budget ?? null);
  const [warn, setWarn] = useState(() => cachedUsage?.warn !== false);
  const [warnPct, setWarnPct] = useState(() => cachedUsage?.warn_pct ?? 80);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [resetConfirm, setResetConfirm] = useState(false);
  const [resetting, setResetting] = useState(false);
  const configLoaded = useRef(false);

  useEffect(() => {
    let alive = true;
    void localClient
      .getConfig({ base: true })
      .then((cfg) => {
        if (!alive) return;
        const u = cfg?.usage;
        if (u) {
          setWarnPct(u.warn_pct ?? 80);
          if (!configLoaded.current) {
            setWarn(u.warn !== false);
            setSavedBudget(u.budget);
            setBudget(typeof u.budget === "number" && u.budget > 0 ? String(u.budget) : "");
          }
        }
        configLoaded.current = true;
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const commitBudget = async (raw: string) => {
    const parsed = raw.trim() === "" ? null : Number(raw);
    const next = parsed !== null && Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) / 100 : null;
    if (next === savedBudget) return;
    const prev = savedBudget;
    setSavedBudget(next);
    setSaveError(null);
    try {
      await localClient.patchConfig({ usage: { budget: next } });
    } catch {
      setSavedBudget(prev);
      setSaveError("Could not save the spend budget — check that the vault is writable.");
    }
  };

  const toggleWarn = async (v: boolean) => {
    setWarn(v);
    setSaveError(null);
    try {
      await localClient.patchConfig({ usage: { warn: v } });
    } catch {
      setWarn(!v);
      setSaveError("Could not save the warning setting.");
    }
  };

  const resetUsage = async () => {
    if (resetting) return;
    setResetting(true);
    setSaveError(null);
    try {
      const res = await fetch("/api/vault/usage", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "reset" }),
      });
      const j = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) throw new Error(j?.error || `Reset failed (${res.status})`);
      setRecords([]);
      setResetConfirm(false);
      setReloadKey((k) => k + 1);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "Could not reset usage history.");
    } finally {
      setResetting(false);
    }
  };

  useEffect(() => {
    let live = true;
    setError(null);
    void (async () => {
      try {
        const res = await fetch("/api/vault/usage");
        const j = (await res.json()) as UsageResponse;
        if (!res.ok || j.error) throw new Error(j.error || `HTTP ${res.status}`);
        if (!live) return;
        setRecords(Array.isArray(j.records) ? j.records : []);
        setQuota(j.quotas?.openrouter ?? null);
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : "Could not load usage.");
      }
    })();
    return () => {
      live = false;
    };
  }, [reloadKey]);

  useEffect(() => {
    let live = true;
    // Model catalogs / pricing load in the background — usage itself never waits on provider probes.
    void fetchFullConfigShared()
      .then((c) => {
        if (!live) return;
        const out: Record<string, ModelPricingState | null> = {};
        for (const [key, meta] of Object.entries(c.modelMeta ?? {})) out[key] = meta.pricing ?? null;
        setPricingByKey(out);
      })
      .catch(() => {
        /* pricing is best-effort; usage still renders */
      });
    return () => {
      live = false;
    };
  }, [reloadKey]);

  const loading = records === null && !error;
  const summary = useMemo(() => summarizeUsage(records ?? [], range), [records, range]);
  const modelRows = useMemo(
    () =>
      summary.models.map((m) => {
        const pricing = pricingByKey[`${m.provider}:${m.model}`] ?? null;
        return { ...m, pricing, cost: estimateUsageCost(m, pricing) };
      }),
    [summary.models, pricingByKey],
  );
  const totalCost = useMemo(() => {
    let sum = 0;
    let known = 0;
    for (const m of modelRows) {
      if (m.cost !== null) {
        sum += m.cost;
        known += 1;
      }
    }
    return { sum, known, total: modelRows.length };
  }, [modelRows]);
  const data = summary.buckets;
  const totals = summary.totals;
  const maxDay = Math.max(1, ...data.map((d) => d.inTok + d.outTok));
  const dense = data.length > 12;
  const hasRangeUsage = totals.requests > 0 || totals.tokensIn > 0 || totals.tokensOut > 0;
  const budgetNum = savedBudget !== null ? savedBudget : Number(budget);
  // Spend budget is measured against Flowr's own local ledger (all history since the last Reset
  // usage), so resetting usage resets the budget progress and warning. OpenRouter account credits
  // are live account data and are shown separately.
  const allTime = useMemo(() => summarizeUsage(records ?? [], "all"), [records]);
  const spent = useMemo(() => {
    let sum = 0;
    let known = 0;
    for (const m of allTime.models) {
      const pricing = pricingByKey[`${m.provider}:${m.model}`] ?? null;
      const cost = estimateUsageCost(m, pricing);
      if (cost !== null) {
        sum += cost;
        known += 1;
      }
    }
    return known > 0 ? sum : null;
  }, [allTime.models, pricingByKey]);
  const budgetPct = spent !== null && Number.isFinite(budgetNum) && budgetNum > 0 ? Math.min(100, (spent / budgetNum) * 100) : null;
  const quotaTotal = quota?.ok ? (quota.totalCredits ?? 0) : 0;
  const quotaUsed = quota?.ok ? (quota.totalUsage ?? 0) : 0;
  const quotaPct = quotaTotal > 0 ? Math.min(100, (quotaUsed / quotaTotal) * 100) : 0;

  return (
    <SettingsPage
      title="Usage"
      lead="How much you use AI models. Local models are free; cloud token counts come from providers where reported. Cost is an estimate at current model prices."
      actions={
        resetConfirm ? (
          <div className="flex items-center gap-1.5">
            <SettingsButton variant="secondary" disabled={resetting} onClick={() => setResetConfirm(false)}>
              Cancel
            </SettingsButton>
            <SettingsButton variant="danger" disabled={resetting} onClick={() => void resetUsage()}>
              <RotateCcw className={cn("h-3.5 w-3.5", resetting && "animate-spin")} strokeWidth={2} />
              {resetting ? "Resetting…" : "Reset usage"}
            </SettingsButton>
          </div>
        ) : (
          <SettingsButton variant="secondary" onClick={() => setResetConfirm(true)}>
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={2} />
            Reset usage
          </SettingsButton>
        )
      }
    >
      {error ? (
        <div className="flex items-center gap-2 rounded-[12px] border border-[var(--tone-red-border)] bg-[var(--tone-red-soft)] px-3.5 py-2.5 text-[12.5px] leading-relaxed text-danger">
          <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={2} />
          <span className="flex-1">Could not load usage: {error}</span>
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="shrink-0 rounded-[6px] bg-[var(--bone-10)] px-2 py-1 text-[12px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)]"
          >
            Retry
          </button>
        </div>
      ) : null}

      <div>
        <Segmented<UsageRange> ariaLabel="Time range" value={range} onChange={setRange} options={RANGES} />
      </div>

      <div className="grid grid-cols-5 gap-3">
        <Tile label="Tokens in" value={loading ? "…" : compact(totals.tokensIn)} sub="Sent to the model" />
        <Tile label="Tokens out" value={loading ? "…" : compact(totals.tokensOut)} sub="Written by the model" />
        <Tile label="Requests" value={loading ? "…" : compact(totals.requests)} sub="Model calls in this range" />
        <Tile label="Models" value={loading ? "…" : compact(totals.models)} sub="Used in this range" />
        <Tile
          label="Est. cost"
          value={loading ? "…" : totalCost.total === 0 || totalCost.known === 0 ? "—" : usd(totalCost.sum)}
          sub={
            loading
              ? "At current model prices"
              : totalCost.total === 0
                ? "No model calls"
                : totalCost.known < totalCost.total
                  ? "Known prices only"
                  : "At current model prices"
          }
        />
      </div>

      <SettingsSection label="Tokens over time">
        <div className="px-4 pb-4 pt-4">
          <div className="flex items-center gap-4 pb-3 text-[11.5px] leading-none text-[var(--bone-60)]">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-[3px] bg-[var(--brand-blue)]" />
              Tokens in
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-[3px] bg-[var(--tone-blue-strong)]" />
              Tokens out
            </span>
            <span className="ml-auto tabular-nums text-[var(--bone-35)]">
              {hasRangeUsage ? `Peak ${compact(maxDay)} tokens` : null}
            </span>
          </div>
          {loading ? (
            <div className="flex h-[150px] items-center justify-center border-b border-[var(--bone-10)] text-[12.5px] text-[var(--bone-40)]">
              Loading usage…
            </div>
          ) : hasRangeUsage ? (
            <>
              <div
                className={cn("flex h-[150px] items-end border-b border-[var(--bone-10)]", dense ? "gap-[3px]" : "gap-2")}
                role="img"
                aria-label="Tokens per period"
              >
                {data.map((d, i) => {
                  const inH = (d.inTok / maxDay) * 100;
                  const outH = (d.outTok / maxDay) * 100;
                  return (
                    <Tooltip
                      key={`${d.label}-${i}`}
                      content={`${d.label} · in ${compact(d.inTok)} · out ${compact(d.outTok)}`}
                      delay={150}
                      position="top"
                      ignoreSuppression
                      className="w-max"
                    >
                      <div className="flex h-full min-w-0 flex-1 flex-col justify-end">
                        <div className="w-full rounded-t-[3px] bg-[var(--tone-blue-strong)]" style={{ height: `${outH}%` }} />
                        <div
                          className={cn("w-full bg-[var(--brand-blue)]", inH > 0 && outH === 0 && "rounded-t-[3px]")}
                          style={{ height: `${inH}%` }}
                        />
                      </div>
                    </Tooltip>
                  );
                })}
              </div>
              <div className="mt-2 flex justify-between text-[11px] leading-none text-[var(--bone-35)]">
                <span>{data[0]?.label}</span>
                {data.length > 2 ? <span>{data[Math.floor(data.length / 2)]?.label}</span> : null}
                <span>{data[data.length - 1]?.label}</span>
              </div>
            </>
          ) : (
            <div className="flex h-[150px] items-center justify-center border-b border-[var(--bone-10)] text-center text-[12.5px] leading-relaxed text-[var(--bone-45)]">
              {records && records.length > 0
                ? "No usage recorded in this range."
                : "No usage recorded yet. Send a message and token counts will appear here."}
            </div>
          )}
        </div>
      </SettingsSection>

      <SettingsSection label="By model">
        <div className="grid grid-cols-[1fr_64px_64px_86px] items-center gap-2 px-4 pb-1 pt-4 text-[12px] font-medium text-[var(--bone-35)]">
          <span>Model</span>
          <span className="text-right">Requests</span>
          <span className="text-right">Tokens</span>
          <span className="text-right">Cost</span>
        </div>
        {loading ? (
          <div className="px-4 py-5 text-[12.5px] text-[var(--bone-40)]">Loading usage…</div>
        ) : modelRows.length === 0 ? (
          <div className="px-4 py-5 text-[12.5px] text-[var(--bone-45)]">
            {records && records.length > 0 ? "No model usage in this range." : "No model usage yet."}
          </div>
        ) : (
          modelRows.map((m) => (
            <div key={`${m.provider}:${m.model}:${m.label}`} className="grid grid-cols-[1fr_64px_64px_86px] items-center gap-2 px-4 py-3">
              <div className="min-w-0">
                <Tooltip content={m.model || m.label} delay={250} ignoreSuppression>
                  <div className="truncate font-mono text-[12.5px] leading-snug text-[var(--bone-100)]">
                    {m.model || m.label}
                  </div>
                </Tooltip>
                <div className="mt-0.5 text-[11.5px] leading-none text-[var(--bone-60)]">{providerName(m.provider)}</div>
              </div>
              <span className="text-right text-[12.5px] tabular-nums text-[var(--bone-90)]">{compact(m.requests)}</span>
              <Tooltip content={`in ${m.promptTokens.toLocaleString()} · out ${m.completionTokens.toLocaleString()}`} delay={150} position="top" ignoreSuppression>
                <span className="text-right text-[12.5px] tabular-nums text-[var(--bone-90)]">
                  {compact(m.promptTokens + m.completionTokens)}
                </span>
              </Tooltip>
              {m.cost !== null && m.pricing ? (
                <Tooltip
                  content={`Estimated · input $${m.pricing.inputPerMillion.toFixed(2)} · output $${m.pricing.outputPerMillion.toFixed(2)} per 1M`}
                  delay={150}
                  position="top"
                  ignoreSuppression
                >
                  <span className="text-right text-[12.5px] tabular-nums text-[var(--bone-90)]">{usd(m.cost)}</span>
                </Tooltip>
              ) : (
                <Tooltip content="Pricing not provided by this provider" delay={150} position="top" ignoreSuppression>
                  <span className="text-right text-[12.5px] tabular-nums text-[var(--bone-35)]">—</span>
                </Tooltip>
              )}
            </div>
          ))
        )}
      </SettingsSection>

      <SettingsSection label="Provider quota">
        <div className="space-y-3 px-4 pb-4 pt-4">
          {quota?.ok ? (
            <div>
              <div className="flex items-center justify-between gap-3 text-[12.5px]">
                <span className="text-[var(--bone-70)]">OpenRouter credits</span>
                <span className={cn("font-medium tabular-nums", quotaPct >= 80 ? "text-danger" : "text-[var(--bone-100)]")}>
                  ${(quota.remaining ?? Math.max(0, quotaTotal - quotaUsed)).toFixed(2)} left
                </span>
              </div>
              <div className="mt-2 h-[5px] overflow-hidden rounded-full bg-[var(--bone-10)]">
                <span
                  className="block h-full rounded-full transition-[width]"
                  style={{ width: `${quotaPct}%`, background: quotaPct >= 80 ? "#CC3925" : "var(--brand-blue)" }}
                />
              </div>
              <div className="mt-1.5 flex justify-between text-[11.5px] leading-none text-[var(--bone-40)]">
                <span>${quotaUsed.toFixed(2)} used</span>
                <span>${quotaTotal.toFixed(2)} total credits</span>
              </div>
              <div className="mt-2 text-[11.5px] leading-[1.5] text-[var(--bone-35)]">
                Live from your OpenRouter account — Reset usage only clears Flowr&rsquo;s local history.
              </div>
            </div>
          ) : quota && quota.ok === false ? (
            <div className="flex items-center gap-2 text-[12.5px] leading-relaxed text-[var(--bone-55)]">
              <span className="flex-1">OpenRouter credits could not be checked{quota.error ? ` — ${quota.error}` : "."}</span>
              <button
                type="button"
                onClick={() => setReloadKey((k) => k + 1)}
                className="shrink-0 rounded-[6px] bg-[var(--bone-10)] px-2 py-1 text-[12px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)]"
              >
                Retry
              </button>
            </div>
          ) : loading ? (
            <div className="text-[12.5px] text-[var(--bone-40)]">Checking provider quota…</div>
          ) : (
            <div className="text-[12.5px] leading-relaxed text-[var(--bone-55)]">
              No OpenRouter key connected. Add one in Settings → Providers to see live credits here.
            </div>
          )}
          <div className="text-[12px] leading-relaxed text-[var(--bone-40)]">
            Local models (LM Studio, Ollama) run on your machine and use no credits. Cloud token counts come from
            provider usage where reported.
          </div>
        </div>
      </SettingsSection>

      <SettingsSection label="Budget">
        {warn && budgetPct !== null && budgetPct >= warnPct ? (
          <div className="mx-4 mb-3 mt-4 flex items-center gap-2 rounded-[10px] border border-[var(--tone-red-border)] bg-[var(--tone-red-soft)] px-3 py-2 text-[12.5px] text-danger">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
            {budgetPct >= 100 ? "Spend budget reached." : `You have used ${Math.round(budgetPct)}% of your spend budget.`}
          </div>
        ) : null}
        <SettingsRow
          title="Spend budget"
          description={
            !Number.isFinite(budgetNum) || budgetNum <= 0
              ? "Set a limit to get a quiet warning when estimated cloud spend approaches it."
              : spent === null
                ? "No priced cloud usage recorded since the last reset yet."
                : `$${spent.toFixed(2)} of $${budgetNum.toFixed(2)} estimated spend since the last reset is used (${Math.round(budgetPct ?? 0)}%).`
          }
          control={
            <div className="flex items-center gap-1.5">
              <span className="text-[13px] text-[var(--bone-60)]">$</span>
              <TextInput
                aria-label="Spend budget in dollars"
                inputMode="decimal"
                placeholder="None"
                value={budget}
                onChange={(e) => setBudget(e.target.value.replace(/[^0-9.]/g, ""))}
                onBlur={(e) => void commitBudget(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                }}
                className="w-[84px] text-right tabular-nums"
              />
            </div>
          }
        />
        <SettingsToggleRow
          title={`Warn me at ${warnPct}%`}
          description={`Show a quiet warning on this page when estimated spend since the last reset reaches ${warnPct}% of the budget.`}
          checked={warn}
          onChange={(v) => void toggleWarn(v)}
        />
        {saveError ? (
          <SettingsNote>
            <span className="text-[#CC3925]">{saveError}</span>
          </SettingsNote>
        ) : null}
      </SettingsSection>

      <SettingsNote>
        Counts are stored locally in your vault. Token totals cover replies from the agent loop; compression and
        background memory reviews are not included yet.
      </SettingsNote>
    </SettingsPage>
  );
}
