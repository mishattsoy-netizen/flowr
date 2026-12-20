"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, FileText, Globe, Link2, Plug, Plus, Sun, Upload } from "lucide-react";
import { cn } from "@/lib/utils";
import { Popup, PopupButton } from "@/components/ui/popup";
import { Segmented } from "@/components/settings/kit";
import { SearchField } from "@/components/ui/search-field";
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

/** Items of the blue "+" menu in the Plugins toolbar. */
const ACTION_ICONS: Record<string, typeof Plus> = { create: Plus, upload: Upload, connector: Plug };

const ADD_ACTIONS: Array<{ id: string; label: string; title: string; description: string }> = [
  {
    id: "create",
    label: "Create plugin",
    title: "Create a plugin",
    description: "Building plugins inside Flowr arrives in a later update. Plugins will live as plain files in your vault's plugins folder.",
  },
  {
    id: "upload",
    label: "Upload plugin",
    title: "Upload a plugin",
    description: "Installing a plugin from a folder or archive arrives in a later update.",
  },
  {
    id: "connector",
    label: "Add custom connector",
    title: "Add a custom connector",
    description: "Custom connectors — your own APIs and MCP servers — arrive in a later update.",
  },
];

function AddPluginMenu({ onAction }: { onAction: (a: { title: string; description: string }) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        aria-label="Add plugin"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-8 items-center justify-center gap-0.5 btn-pop rounded-[8px] bg-[var(--brand-blue)] px-2.5 text-white transition-[background-color,filter] duration-150 ease-out hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)]"
      >
        <Plus className="h-4 w-4" strokeWidth={2} />
        <ChevronDown className={cn("h-3.5 w-3.5 transition-transform duration-150", open && "rotate-180")} strokeWidth={2} />
      </button>
      {open ? (
        <div
          role="menu"
          className="absolute right-0 top-[calc(100%+6px)] z-30 w-[210px] rounded-[12px] border border-[var(--bone-12)] bg-[#242423] p-1 shadow-[0_4px_12px_rgba(0,0,0,0.32)]"
        >
          {ADD_ACTIONS.map((a) => {
            const Icon = ACTION_ICONS[a.id] ?? Plus;
            return (
              <button
                key={a.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  onAction({ title: a.title, description: a.description });
                }}
                className="flex h-8 w-full items-center gap-2 rounded-[8px] px-2.5 text-left text-[13px] text-[var(--bone-90)] transition-colors duration-75 hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
              >
                <Icon className="h-4 w-4 shrink-0 text-[var(--bone-60)]" strokeWidth={2} />
                {a.label}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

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
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] bg-[var(--bone-6)]"
    >
      {item.kind === "connector" ? (
        <BrandIcon id={item.icon} className="h-[22px] w-[22px]" />
      ) : (
        (() => {
          const Icon = SKILL_ICONS[item.icon] ?? Plug;
          return <Icon className="h-[19px] w-[19px] text-[var(--bone-90)]" strokeWidth={1.75} />;
        })()
      )}
    </span>
  );
}

function PluginCard({ item, onAction }: { item: PluginCatalogItem; onAction: (item: PluginCatalogItem) => void }) {
  return (
    <div className="flex flex-col rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] p-4 transition-colors duration-150 ease-out hover:border-[var(--bone-15)] hover:bg-[var(--hover-bg)]">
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
      <div className="mt-4 flex justify-end">
        <button
          type="button"
          onClick={() => onAction(item)}
          className={cn(
            "inline-flex h-8 items-center justify-center gap-1.5 rounded-[8px] bg-[var(--bone-10)] px-3.5 text-[12.5px] font-medium leading-none text-[var(--bone-100)]",
            "transition-[background-color,color,filter,box-shadow,opacity] duration-150 ease-out",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)]",
            "hover:bg-[var(--bone-15)]",
          )}
        >
          {item.kind === "connector" ? <Plug className="h-3.5 w-3.5" strokeWidth={2} /> : <Plus className="h-3.5 w-3.5" strokeWidth={2} />}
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
  const [actionPopup, setActionPopup] = useState<{ title: string; description: string } | null>(null);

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
        <header>
          <h1 className="font-display text-[30px] leading-[1.1] tracking-[-0.01em] text-[var(--bone-100)]">Plugins</h1>
          <p className="mt-1.5 text-[13.5px] leading-[1.5] text-[var(--bone-60)]">
            Connect your apps and accounts, or add skills that give Flowr new abilities.
          </p>
        </header>

        {/* Toolbar: search fills the row, tabs next, blue add menu on the right */}
        <div className="mt-4 flex items-center gap-2.5">
          <SearchField
            size="sm"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search plugins…"
            aria-label="Search plugins"
            className="min-w-0 flex-1"
          />
          <Segmented<Filter> ariaLabel="Plugin type" value={filter} onChange={setFilter} options={FILTERS} />
          <AddPluginMenu onAction={setActionPopup} />
        </div>

        {/* Your plugins */}
        <section className="mt-8">
          <div className="mb-2 px-4 text-[17px] font-semibold text-[var(--bone-90)]">Your plugins</div>
          <div className="flex items-center gap-4 rounded-[16px] border border-dashed border-[var(--bone-12)] bg-[var(--bone-2)] px-5 py-5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] bg-[var(--bone-6)] text-[var(--bone-60)]">
              <Plug className="h-4 w-4" strokeWidth={2} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[14px] font-medium leading-snug text-[var(--bone-100)]">Nothing installed yet</div>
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
            <div className="mb-2 flex items-baseline justify-between px-4">
              <div className="text-[17px] font-semibold text-[var(--bone-90)]">Popular connectors</div>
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
            <div className="mb-2 flex items-baseline justify-between px-4">
              <div className="text-[17px] font-semibold text-[var(--bone-90)]">Popular skills</div>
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

      {actionPopup ? (
        <Popup
          icon={<Plug strokeWidth={1.75} />}
          title={actionPopup.title}
          description={actionPopup.description}
          actions={
            <PopupButton variant="primary" onClick={() => setActionPopup(null)}>
              Got it
            </PopupButton>
          }
          onClose={() => setActionPopup(null)}
          width={440}
        />
      ) : null}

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