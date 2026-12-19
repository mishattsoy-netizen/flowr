"use client";

import { useMemo, useState } from "react";
import { FileText, Globe, Link2, Plug, Search, Sun } from "lucide-react";
import { cn } from "@/lib/utils";
import { Popup, PopupButton } from "@/components/ui/popup";
import { Segmented } from "@/components/settings/kit";
import { BrandIcon } from "./BrandIcon";
import { PLUGIN_CATALOG, type PluginCatalogItem, type PluginKind } from "./pluginCatalog";

/**
 * Plugins page — a full main view (sidebar stays visible). Browse connectors
 * like GitHub, Gmail or Telegram (official brand marks) and skills (line icons)
 * that add abilities to Flowr. Catalog data is static preview for now.
 */

type Filter = "all" | PluginKind;

const FILTERS: Array<{ value: Filter; label: string }> = [
  { value: "all", label: "All" },
  { value: "connector", label: "Connectors" },
  { value: "skill", label: "Skills" },
];

const KIND_LABEL: Record<PluginKind, string> = { connector: "Connector", skill: "Skill" };

const SKILL_ICONS: Record<string, typeof Globe> = {
  globe: Globe,
  sun: Sun,
  notes: FileText,
  link: Link2,
};

function PluginIcon({ item }: { item: PluginCatalogItem }) {
  return (
    <span
      aria-hidden="true"
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-[var(--bone-6)]"
    >
      {item.kind === "connector" ? (
        <BrandIcon id={item.icon} className="h-[22px] w-[22px]" />
      ) : (
        (() => {
          const Icon = SKILL_ICONS[item.icon] ?? Plug;
          return <Icon className="h-[19px] w-[19px] text-[var(--brand-blue)]" strokeWidth={1.75} />;
        })()
      )}
    </span>
  );
}

function PluginCard({ item, onAction }: { item: PluginCatalogItem; onAction: (item: PluginCatalogItem) => void }) {
  return (
    <div className="flex flex-col rounded-[16px] border border-[var(--bone-10)] bg-[var(--bone-2)] p-4 transition-colors duration-150 ease-out hover:border-[var(--bone-15)]">
      <div className="flex items-start gap-3">
        <PluginIcon item={item} />
        <div className="min-w-0 flex-1 pt-0.5">
          <div className="truncate text-[14px] font-medium leading-snug text-[var(--bone-100)]">{item.name}</div>
          <div className="mt-0.5 truncate text-[11.5px] leading-none text-[var(--bone-35)]">
            {KIND_LABEL[item.kind]} · by {item.author}
          </div>
        </div>
      </div>
      <p className="mt-3 flex-1 text-[12.5px] leading-[1.55] text-[var(--bone-60)]">{item.description}</p>
      <div className="mt-4">
        <button
          type="button"
          onClick={() => onAction(item)}
          className={cn(
            "inline-flex h-8 items-center justify-center rounded-[9px] px-3.5 text-[12.5px] font-semibold leading-none",
            "transition-[background-color,color,filter,box-shadow,opacity] duration-150 ease-out",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)]",
            item.kind === "connector"
              ? "bg-[var(--brand-blue)] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] hover:brightness-110"
              : "bg-[var(--bone-10)] text-[var(--bone-100)] hover:bg-[var(--bone-15)]",
          )}
        >
          {item.kind === "connector" ? "Connect" : "Add"}
        </button>
      </div>
    </div>
  );
}

export function PluginsPage() {
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [soon, setSoon] = useState<PluginCatalogItem | null>(null);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    return PLUGIN_CATALOG.filter((it) => {
      if (filter !== "all" && it.kind !== filter) return false;
      if (!q) return true;
      return `${it.name} ${it.description} ${it.author}`.toLowerCase().includes(q);
    });
  }, [filter, query]);

  const connectors = items.filter((i) => i.kind === "connector");
  const skills = items.filter((i) => i.kind === "skill");

  return (
    <div className="flowr-settings-scroll h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-[980px] px-10 py-9">
        {/* Header */}
        <header className="flex flex-wrap items-start justify-between gap-5">
          <div className="min-w-0">
            <h1 className="font-display text-[30px] leading-[1.1] tracking-[-0.01em] text-[var(--bone-100)]">Plugins</h1>
            <p className="mt-2 max-w-[520px] text-[14px] leading-[1.55] text-[var(--bone-60)]">
              Connectors, skills and add-ons that give Flowr new abilities — your accounts, your apps, your workflows.
            </p>
          </div>
          <label className="relative block w-[260px] shrink-0">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--bone-35)]" strokeWidth={2} />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search plugins…"
              aria-label="Search plugins"
              className="h-10 w-full rounded-[12px] bg-[var(--bone-6)] pl-9 pr-3 text-[13.5px] text-[var(--bone-100)] outline-none transition-colors duration-150 placeholder:text-[var(--bone-35)] hover:bg-[var(--bone-10)] focus:ring-1 focus:ring-[var(--brand-blue)]"
            />
          </label>
        </header>

        {/* Filters */}
        <div className="mt-6 flex items-center justify-between gap-4">
          <Segmented<Filter> ariaLabel="Plugin type" value={filter} onChange={setFilter} options={FILTERS} />
          <span className="text-[12px] tabular-nums text-[var(--bone-35)]">
            {items.length} of {PLUGIN_CATALOG.length}
          </span>
        </div>

        {/* Your plugins */}
        <section className="mt-8">
          <div className="mb-2 px-1 text-[11.5px] font-medium uppercase tracking-[0.09em] text-[var(--bone-60)]">Your plugins</div>
          <div className="flex items-center gap-4 rounded-[16px] border border-dashed border-[var(--bone-12)] bg-[var(--bone-2)] px-5 py-5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--bone-6)] text-[var(--bone-60)]">
              <Plug className="h-4 w-4" strokeWidth={2} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[14px] leading-snug text-[var(--bone-100)]">Nothing installed yet</div>
              <div className="mt-0.5 text-[12.5px] leading-[1.5] text-[var(--bone-60)]">
                Connectors and skills you add will be listed here. Installed skills and plugins already live in your vault&apos;s{" "}
                <span className="font-mono text-[11.5px]">skills</span> and <span className="font-mono text-[11.5px]">plugins</span> folders.
              </div>
            </div>
          </div>
        </section>

        {/* Connectors */}
        {connectors.length > 0 ? (
          <section className="mt-8">
            <div className="mb-2 flex items-baseline justify-between px-1">
              <div className="text-[11.5px] font-medium uppercase tracking-[0.09em] text-[var(--bone-60)]">Popular connectors</div>
              <div className="text-[12px] text-[var(--bone-35)]">Messaging, email, code and calendars</div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {connectors.map((item) => (
                <PluginCard key={item.id} item={item} onAction={setSoon} />
              ))}
            </div>
          </section>
        ) : null}

        {/* Skills */}
        {skills.length > 0 ? (
          <section className="mt-8">
            <div className="mb-2 flex items-baseline justify-between px-1">
              <div className="text-[11.5px] font-medium uppercase tracking-[0.09em] text-[var(--bone-60)]">Popular skills</div>
              <div className="text-[12px] text-[var(--bone-35)]">Ready-made ways the AI can help</div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {skills.map((item) => (
                <PluginCard key={item.id} item={item} onAction={setSoon} />
              ))}
            </div>
          </section>
        ) : null}

        {items.length === 0 ? (
          <div className="mt-8 rounded-[16px] border border-[var(--bone-10)] bg-[var(--bone-2)] px-5 py-10 text-center">
            <div className="text-[14px] text-[var(--bone-90)]">No plugins match “{query.trim()}”</div>
            <div className="mt-1 text-[12.5px] text-[var(--bone-60)]">Try another word, or switch the filter back to All.</div>
          </div>
        ) : null}

        <p className="mt-8 pb-2 text-[12px] leading-relaxed text-[var(--bone-35)]">
          This is a preview of Flowr&apos;s plugin library — connectors and skills arrive in a later build.
        </p>
      </div>

      {soon ? (
        <Popup
          icon={<Plug strokeWidth={1.75} />}
          title={soon.kind === "connector" ? "Connectors are coming soon" : "Skills are coming soon"}
          description={
            soon.kind === "connector"
              ? `${soon.name} is a preview of Flowr's plugin library. Connecting accounts like ${soon.name} will arrive in a later update.`
              : `${soon.name} is a preview of Flowr's skill library. One-click skills will arrive in a later update.`
          }
          actions={
            <PopupButton variant="primary" onClick={() => setSoon(null)}>
              Got it
            </PopupButton>
          }
          onClose={() => setSoon(null)}
          width={440}
        />
      ) : null}
    </div>
  );
}
