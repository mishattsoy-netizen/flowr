"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { Segmented, SettingsNote, SettingsPage, SettingsRow, SettingsSection, SettingsToggleRow, TextInput } from "./kit";

/**
 * Settings → Usage: spending and model usage. No tracking exists yet, so the
 * page shows a clearly labelled Preview built from fixed sample data — the
 * chart and table are the real components, they just receive mock numbers.
 */

type Range = "today" | "7d" | "30d" | "all";

const RANGES: Array<{ value: Range; label: string }> = [
  { value: "today", label: "Today" },
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "all", label: "All" },
];

interface Day {
  label: string;
  inTok: number;
  outTok: number;
}

/** Deterministic sample series so the preview never jumps between renders. */
function sampleSeries(range: Range): Day[] {
  const noise = (i: number, salt: number) => ((Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453) % 1 + 1) % 1;
  if (range === "today") {
    return Array.from({ length: 12 }, (_, i) => ({
      label: `${String(8 + i).padStart(2, "0")}:00`,
      inTok: Math.round(1800 + noise(i, 1) * 5200),
      outTok: Math.round(600 + noise(i, 2) * 2100),
    }));
  }
  if (range === "7d") {
    const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    return names.map((label, i) => ({
      label,
      inTok: Math.round(14000 + noise(i, 3) * 26000),
      outTok: Math.round(4200 + noise(i, 4) * 9800),
    }));
  }
  if (range === "30d") {
    return Array.from({ length: 30 }, (_, i) => ({
      label: String(i + 1),
      inTok: Math.round(6000 + noise(i, 5) * 32000),
      outTok: Math.round(1800 + noise(i, 6) * 11000),
    }));
  }
  return ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].map((label, i) => ({
    label,
    inTok: Math.round(180000 + noise(i, 7) * 520000),
    outTok: Math.round(56000 + noise(i, 8) * 150000),
  }));
}

const SAMPLE_MODELS = [
  { share: 0.55, model: "qwen/qwen3.5-9b", provider: "LM Studio", inPrice: 0, outPrice: 0 },
  { share: 0.3, model: "anthropic/claude-3.5-haiku", provider: "OpenRouter", inPrice: 0.8, outPrice: 4 },
  { share: 0.15, model: "gemini-2.0-flash", provider: "Gemini API", inPrice: 0.1, outPrice: 0.4 },
];

function PreviewTag() {
  return (
    <span className="rounded-full border border-[var(--bone-12)] px-2 py-[3px] text-[10.5px] font-medium uppercase tracking-[0.08em] text-[var(--bone-35)]">
      Preview
    </span>
  );
}

function compact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 100_000 ? 0 : 1)}k`;
  return String(n);
}

function usd(n: number): string {
  return n === 0 ? "$0.00" : n < 0.01 ? "<$0.01" : `$${n.toFixed(2)}`;
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-[16px] border border-[var(--bone-10)] bg-[var(--bone-2)] px-4 py-3.5">
      <div className="text-[11px] font-medium uppercase tracking-[0.09em] text-[var(--bone-60)]">{label}</div>
      <div className="mt-2 font-display text-[24px] leading-none tracking-[-0.01em] text-[var(--bone-100)]">{value}</div>
      {sub ? <div className="mt-1.5 text-[12px] leading-none text-[var(--bone-35)]">{sub}</div> : null}
    </div>
  );
}

export function UsagePage() {
  const [range, setRange] = useState<Range>("7d");
  const [budget, setBudget] = useState("10");
  const [warn, setWarn] = useState(true);

  const data = useMemo(() => sampleSeries(range), [range]);
  const totals = useMemo(() => {
    const tokensIn = data.reduce((a, d) => a + d.inTok, 0);
    const tokensOut = data.reduce((a, d) => a + d.outTok, 0);
    const requests = Math.round((tokensIn + tokensOut) / 1400);
    const cost = SAMPLE_MODELS.reduce((a, m) => {
      const share = m.share;
      return a + (tokensIn * share * m.inPrice + tokensOut * share * m.outPrice) / 1_000_000;
    }, 0);
    return { tokensIn, tokensOut, requests, cost };
  }, [data]);

  const maxDay = Math.max(1, ...data.map((d) => d.inTok + d.outTok));
  const dense = data.length > 12;
  const budgetNum = Number(budget);
  const budgetPct = Number.isFinite(budgetNum) && budgetNum > 0 ? Math.min(100, (totals.cost / budgetNum) * 100) : 0;

  return (
    <SettingsPage title="Usage" lead="How much you use AI models and what it costs. Local models are free; cloud usage is estimated from token counts.">
      <div>
        <Segmented<Range> ariaLabel="Time range" value={range} onChange={setRange} options={RANGES} />
      </div>

      <div className="grid grid-cols-4 gap-3">
        <Tile label="Tokens in" value={compact(totals.tokensIn)} sub="Sent to the model" />
        <Tile label="Tokens out" value={compact(totals.tokensOut)} sub="Written by the model" />
        <Tile label="Requests" value={compact(totals.requests)} sub="Across all chats" />
        <Tile label="Estimated cost" value={usd(totals.cost)} sub="Cloud models only" />
      </div>

      <SettingsSection label="Tokens over time" action={<PreviewTag />}>
        <div className="px-4 pb-4 pt-4">
          <div className="flex items-center gap-4 pb-3 text-[11.5px] leading-none text-[var(--bone-60)]">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-[3px] bg-[var(--brand-blue)]" />
              Tokens in
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-[3px] bg-[color-mix(in_srgb,var(--brand-blue)_42%,transparent)]" />
              Tokens out
            </span>
            <span className="ml-auto tabular-nums text-[var(--bone-35)]">Peak {compact(maxDay)} tokens</span>
          </div>
          <div className={cn("flex h-[150px] items-end border-b border-[var(--bone-10)]", dense ? "gap-[3px]" : "gap-2")} role="img" aria-label="Tokens per period, preview chart">
            {data.map((d, i) => {
              const inH = (d.inTok / maxDay) * 100;
              const outH = (d.outTok / maxDay) * 100;
              return (
                <div key={`${d.label}-${i}`} className="flex h-full min-w-0 flex-1 flex-col justify-end" title={`${d.label} · in ${compact(d.inTok)} · out ${compact(d.outTok)}`}>
                  <div className="w-full rounded-t-[3px] bg-[color-mix(in_srgb,var(--brand-blue)_42%,transparent)]" style={{ height: `${outH}%` }} />
                  <div className={cn("w-full bg-[var(--brand-blue)]", inH > 0 && outH === 0 && "rounded-t-[3px]")} style={{ height: `${inH}%` }} />
                </div>
              );
            })}
          </div>
          <div className="mt-2 flex justify-between text-[11px] leading-none text-[var(--bone-35)]">
            <span>{data[0]?.label}</span>
            {data.length > 2 ? <span>{data[Math.floor(data.length / 2)]?.label}</span> : null}
            <span>{data[data.length - 1]?.label}</span>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection label="By model" action={<PreviewTag />}>
        <div className="grid grid-cols-[1fr_72px_72px_72px] items-center gap-2 border-b border-[var(--bone-6)] px-4 py-2.5 text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--bone-35)]">
          <span>Model</span>
          <span className="text-right">Requests</span>
          <span className="text-right">Tokens</span>
          <span className="text-right">Cost</span>
        </div>
        {SAMPLE_MODELS.map((m) => {
          const tok = Math.round((totals.tokensIn + totals.tokensOut) * m.share);
          const req = Math.round(totals.requests * m.share);
          const cost = ((totals.tokensIn * m.share * m.inPrice + totals.tokensOut * m.share * m.outPrice) / 1_000_000) * 1;
          return (
            <div key={m.model} className="grid grid-cols-[1fr_72px_72px_72px] items-center gap-2 px-4 py-3">
              <div className="min-w-0">
                <div className="truncate font-mono text-[12.5px] leading-snug text-[var(--bone-100)]">{m.model}</div>
                <div className="mt-0.5 text-[11.5px] leading-none text-[var(--bone-60)]">{m.provider}</div>
              </div>
              <span className="text-right text-[12.5px] tabular-nums text-[var(--bone-90)]">{compact(req)}</span>
              <span className="text-right text-[12.5px] tabular-nums text-[var(--bone-90)]">{compact(tok)}</span>
              <span className="text-right text-[12.5px] tabular-nums text-[var(--bone-90)]">{usd(cost)}</span>
            </div>
          );
        })}
      </SettingsSection>

      <SettingsSection label="Budget">
        <SettingsRow
          title="Monthly budget"
          description={
            Number.isFinite(budgetNum) && budgetNum > 0
              ? `${Math.round(budgetPct)}% of this month's budget is used in the preview above.`
              : "Set a monthly limit to see how close you are."
          }
          control={
            <div className="flex items-center gap-1.5">
              <span className="text-[13px] text-[var(--bone-60)]">$</span>
              <TextInput
                aria-label="Monthly budget in dollars"
                inputMode="decimal"
                value={budget}
                onChange={(e) => setBudget(e.target.value.replace(/[^0-9.]/g, ""))}
                className="w-[84px] text-right tabular-nums"
              />
            </div>
          }
        />
        <SettingsToggleRow
          title="Warn me at 80%"
          description="Show a quiet reminder in the app when you reach 80% of your budget."
          checked={warn}
          onChange={setWarn}
        />
      </SettingsSection>

      <SettingsNote>Usage tracking arrives together with the agent loop. Everything on this page is sample data for now.</SettingsNote>
    </SettingsPage>
  );
}
