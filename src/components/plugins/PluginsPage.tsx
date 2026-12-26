"use client";
import { TelegramSetup } from '@/components/plugins/TelegramSetup'

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Check,
  ChevronRight,
  Code,
  Eye,
  Palette,
  Plug,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import { usePopupLayer, usePopupPresence } from '@/components/ui/menu'
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/Skeleton";
import { readUiCache, writeUiCache } from "@/lib/ui/swrCache";
import { Popup, PopupButton } from "@/components/ui/popup";
import { Segmented } from "@/components/settings/kit";
import { SearchField } from "@/components/ui/search-field";
import { Toggle } from "@/components/ui/Toggle";
import { Tooltip } from "@/components/layout/Tooltip";
import { BrandIcon } from "./BrandIcon";
import { PLUGIN_CATALOG, type PluginCatalogItem } from "./pluginCatalog";
import {
  designFileUrl,
  vaultClient,
  type DesignAction,
  type DesignLibraryInfo,
  type DesignSystemInfo,
  type LibraryBundleInfo,
  type LibrarySkillInfo,
  type LocalSkillInfo,
  type SkillAction,
  type SkillContentInfo,
} from "@/data/vaultClient";

/**
 * Plugins page — a full main view (sidebar stays visible).
 * Skills are real: installed skills live in the vault's skills/ folder (enable/disable,
 * add from the bundled library, remove); connectors are still a preview catalog.
 */

type Filter = "connector" | "skill" | "design";

const CACHE_KEYS = {
  skills: "plugins.skills",
  skillBundles: "plugins.skillBundles",
  designSystems: "plugins.designSystems",
  designLibrary: "plugins.designLibrary",
  connectors: "plugins.connectors",
} as const;

/** Card grid shared by the Connectors and Skills lists (3 equal columns). */
export const CARD_GRID = "grid grid-cols-3 gap-3";

/** Segmented tab label: icon on the left, name, count on the right. */
function FilterTab({ icon: Icon, label, count }: { icon: typeof Plug; label: string; count?: number }) {
  return (
    <span className="flex w-full items-center justify-center gap-1.5">
      <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
      <span className="truncate">{label}</span>
      {typeof count === "number" ? (
        <span className="shrink-0 text-[11px] leading-none tabular-nums text-[var(--bone-35)]">{count}</span>
      ) : null}
    </span>
  );
}

const CONNECTORS = PLUGIN_CATALOG.filter((it) => it.kind === "connector");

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

const BUNDLE_LABEL: Record<string, string> = { core: "Core skills", coding: "Flowr Coding bundle" };
const BUNDLE_BADGE: Record<string, string> = { core: "Core", coding: "Coding bundle" };
const BUNDLE_ICON: Record<string, typeof BookOpen> = { core: BookOpen, coding: Code };

interface SkillGroup {
  key: string;
  label: string;
  installed: LocalSkillInfo[];
  available: LibrarySkillInfo[];
}

function bundleLabel(bundle: string): string {
  const known = BUNDLE_LABEL[bundle];
  if (known) return known;
  const s = bundle.replace(/[-_]+/g, " ").trim();
  return s ? `${s.charAt(0).toUpperCase()}${s.slice(1)} skills` : "Skills";
}

/** Add-button recipe shared by connector, skill and bundle actions. */
const ADD_BUTTON =
  "inline-flex h-8 items-center justify-center gap-1.5 rounded-[8px] bg-[var(--bone-10)] px-3.5 text-[12.5px] font-medium leading-none text-[var(--bone-100)] " +
  "transition-[background-color,color,filter,box-shadow,opacity] duration-150 ease-out " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)] " +
  "hover:bg-[var(--bone-15)] disabled:pointer-events-none disabled:opacity-50";

function AddPluginMenu({ onAction }: { onAction: (a: { title: string; description: string }) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  const presence = usePopupPresence(open);
  usePopupLayer(open, () => setOpen(false));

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
        <ChevronRight className={cn("h-3.5 w-3.5 transition-transform duration-150", open && "rotate-90")} strokeWidth={2} />
      </button>
      {presence.mounted ? (
        <div role="menu" data-popup-state={presence.state} data-popup-motion="down-right" className="flowr-menu absolute right-0 top-[calc(100%+6px)] z-30 w-[210px]">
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
                className="flowr-menu-item"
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

function titleFromSlug(slug: string): string {
  if (slug.toLowerCase() === "tdd") return "TDD";
  const s = slug.replace(/[-_]+/g, " ").trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : slug;
}

function skillBadge(s: { source?: string; bundle?: string | null }): string {
  if (s.source === "agent") return "By Flowr";
  if (s.source === "user") return "Yours";
  if (s.bundle === "coding") return "Coding bundle";
  if (s.bundle === "core") return "Core";
  return "From library";
}

function Badge({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex h-[18px] shrink-0 items-center whitespace-nowrap rounded-[5px] bg-[var(--bone-6)] px-1.5 text-[10.5px] font-medium uppercase leading-none tracking-[0.04em] text-[var(--bone-60)]">
      {children}
    </span>
  );
}

function matchesQuery(q: string, ...parts: Array<string | null | undefined>): boolean {
  if (!q) return true;
  return parts.filter(Boolean).join(" ").toLowerCase().includes(q);
}

function ConnectorCard({ item, onAction, badge }: { item: PluginCatalogItem; onAction: (item: PluginCatalogItem) => void; badge?: string }) {
  return (
    <div className="flex flex-col rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] p-4 transition-colors duration-150 ease-out hover:border-[var(--bone-15)] hover:bg-[var(--hover-bg)]">
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] bg-[var(--bone-6)]">
          <BrandIcon id={item.icon} className="h-[22px] w-[22px]" />
        </span>
        <div className="min-w-0 flex-1 pt-0.5">
          <div className="flex items-center gap-1.5">
            <div className="truncate text-[14px] font-medium leading-snug text-[var(--bone-100)]">{item.name}</div>
            {badge ? (
              <span className="shrink-0 rounded-[5px] bg-[var(--bone-8)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--bone-70)]">{badge}</span>
            ) : null}
          </div>
          <div className="mt-0.5 truncate text-[11.5px] leading-none text-[var(--bone-35)]">
            Connector · by {item.author}
          </div>
        </div>
      </div>
      <p className="mt-3 flex-1 text-[12.5px] leading-[1.55] text-[var(--bone-60)]">{item.description}</p>
      <div className="mt-4 flex justify-end">
        <button type="button" onClick={() => onAction(item)} className={ADD_BUTTON}>
          <Plug className="h-3.5 w-3.5" strokeWidth={2} />
          {badge ? "Manage" : "Connect"}
        </button>
      </div>
    </div>
  );
}

function InstalledSkillCard({
  skill,
  busy,
  onToggle,
  onRemove,
  onOpen,
}: {
  skill: LocalSkillInfo;
  busy: boolean;
  onToggle: (skill: LocalSkillInfo, enabled: boolean) => void;
  onRemove: (skill: LocalSkillInfo) => void;
  onOpen: () => void;
}) {
  const vital = skill.vital === true;
  const enabled = vital || skill.enabled !== false;
  const Icon = BUNDLE_ICON[skill.bundle ?? ""] ?? BookOpen;
  return (
    <div className="flex flex-col rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] p-4 transition-colors duration-150 ease-out hover:border-[var(--bone-15)] hover:bg-[var(--hover-bg)]">
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className={cn(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] bg-[var(--bone-6)] transition-opacity duration-150",
            !enabled && "opacity-50",
          )}
        >
          <Icon className="h-[19px] w-[19px] text-[var(--bone-90)]" strokeWidth={1.75} />
        </span>
        <div className={cn("min-w-0 flex-1 pt-0.5 transition-opacity duration-150", !enabled && "opacity-55")}>
          <div className="truncate text-[14px] font-medium leading-snug text-[var(--bone-100)]">{titleFromSlug(skill.name)}</div>
          <div className="mt-1 flex min-w-0 items-center gap-1.5">
            <Badge>{skillBadge(skill)}</Badge>
            {vital ? <Badge>Vital</Badge> : null}
            <span className="truncate font-mono text-[11px] leading-none text-[var(--bone-35)]">{skill.name}</span>
            {!enabled ? <span className="shrink-0 text-[11px] leading-none text-[var(--bone-35)]">· hidden</span> : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Tooltip content={vital ? "Vital skill — always on, can't be hidden" : enabled ? "Shown to the agent — click to hide" : "Hidden from the agent — click to show"}>
            <span className="inline-flex">
              <Toggle size="sm" checked={enabled} disabled={busy || vital} onChange={(v) => onToggle(skill, v)} />
            </span>
          </Tooltip>
          {vital ? null : (
            <Tooltip content="Remove skill">
              <button
                type="button"
                aria-label={`Remove ${skill.name}`}
                disabled={busy}
                onClick={() => onRemove(skill)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--bone-35)] transition-colors duration-150 ease-out hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)] disabled:pointer-events-none disabled:opacity-50"
              >
                <Trash2 className="h-[15px] w-[15px]" strokeWidth={1.75} />
              </button>
            </Tooltip>
          )}
        </div>
      </div>
      <p className={cn("mt-3 flex-1 text-[12.5px] leading-[1.55] text-[var(--bone-60)] transition-opacity duration-150", !enabled && "opacity-60")}>
        {skill.description || "No description — the agent only sees the name."}
      </p>
      <div className="mt-3.5 flex items-center justify-between gap-2">
        <span className="text-[11px] leading-none text-[var(--bone-35)]">
          {vital ? "Always on" : enabled ? "Shown to the agent" : "Hidden from the agent"}
        </span>
        <button type="button" onClick={onOpen} className={SECONDARY_BUTTON}>
          <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
          View
        </button>
      </div>
    </div>
  );
}

function LibrarySkillCard({
  skill,
  busy,
  pending,
  onAdd,
  onOpen,
}: {
  skill: LibrarySkillInfo;
  busy: boolean;
  pending: boolean;
  onAdd: () => void;
  onOpen: () => void;
}) {
  const Icon = BUNDLE_ICON[skill.bundle] ?? BookOpen;
  return (
    <div className="flex flex-col rounded-[16px] border border-dashed border-[var(--bone-12)] bg-[var(--bone-2)] p-4 transition-colors duration-150 ease-out hover:border-[var(--bone-20)] hover:bg-[var(--hover-bg)]">
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] bg-[var(--bone-6)]">
          <Icon className="h-[19px] w-[19px] text-[var(--bone-90)]" strokeWidth={1.75} />
        </span>
        <div className="min-w-0 flex-1 pt-0.5">
          <div className="truncate text-[14px] font-medium leading-snug text-[var(--bone-100)]">{titleFromSlug(skill.name)}</div>
          <div className="mt-1 flex min-w-0 items-center gap-1.5">
            <Badge>{BUNDLE_BADGE[skill.bundle] ?? "From library"}</Badge>
            {skill.vital ? <Badge>Vital</Badge> : null}
            <span className="truncate font-mono text-[11px] leading-none text-[var(--bone-35)]">{skill.name}</span>
          </div>
        </div>
      </div>
      <p className="mt-3 flex-1 text-[12.5px] leading-[1.55] text-[var(--bone-60)]">{skill.description}</p>
      <div className="mt-4 flex items-center justify-end gap-1.5">
        <button type="button" onClick={onOpen} className={SECONDARY_BUTTON}>
          <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
          View
        </button>
        <button type="button" disabled={busy} onClick={onAdd} className={ADD_BUTTON}>
          <Plus className="h-3.5 w-3.5" strokeWidth={2} />
          {pending ? "Adding…" : "Add"}
        </button>
      </div>
    </div>
  );
}


const ICON_BUTTON =
  "inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--bone-35)] transition-colors duration-150 ease-out " +
  "hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)] " +
  "disabled:pointer-events-none disabled:opacity-50";

function DesignPreviewTile({ slug, hasPreview }: { slug: string; hasPreview: boolean }) {
  return (
    <div className="relative h-[176px] shrink-0 overflow-hidden border-b border-[var(--bone-10)] bg-[var(--bone-3)]">
      {hasPreview ? (
        <iframe
          src={designFileUrl(slug)}
          title={`${slug} preview`}
          aria-hidden="true"
          tabIndex={-1}
          loading="lazy"
          sandbox="allow-same-origin"
          className="pointer-events-none origin-top-left border-0"
          style={{ width: 720, height: 290, transform: "scale(0.61)" }}
        />
      ) : (
        <div className="flex h-full items-center justify-center text-[var(--bone-35)]">
          <Palette className="h-7 w-7" strokeWidth={1.5} />
        </div>
      )}
    </div>
  );
}

function DesignTags({ tags }: { tags: string[] }) {
  if (!tags.length) return null;
  return (
    <div className="mt-2.5 flex flex-wrap gap-1">
      {tags.slice(0, 4).map((t) => (
        <span key={t} className="rounded-[5px] bg-[var(--bone-6)] px-1.5 py-0.5 text-[10.5px] leading-none text-[var(--bone-60)]">
          {t}
        </span>
      ))}
    </div>
  );
}

function InstalledDesignCard({
  system,
  busy,
  onSetDefault,
  onRemove,
}: {
  system: DesignSystemInfo;
  busy: boolean;
  onSetDefault: () => void;
  onRemove: () => void;
}) {
  return (
    <div className="flex flex-col overflow-hidden rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] transition-colors duration-150 ease-out hover:border-[var(--bone-15)]">
      <DesignPreviewTile slug={system.slug} hasPreview={system.files.includes("preview.html")} />
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-[14px] font-medium leading-snug text-[var(--bone-100)]">{system.name}</span>
              {system.isDefault ? <Badge>Default</Badge> : null}
              {system.source !== "bundled" ? <Badge>Yours</Badge> : null}
            </div>
            <div className="mt-1 truncate font-mono text-[11px] leading-none text-[var(--bone-35)]">design/{system.slug}</div>
          </div>
          <Tooltip content="Remove design system">
            <button
              type="button"
              aria-label={`Remove design system ${system.name}`}
              disabled={busy}
              onClick={onRemove}
              className={ICON_BUTTON}
            >
              <Trash2 className="h-[15px] w-[15px]" strokeWidth={1.75} />
            </button>
          </Tooltip>
        </div>
        <p className="mt-2.5 flex-1 text-[12.5px] leading-[1.55] text-[var(--bone-60)]">
          {system.description || "No description."}
        </p>
        <DesignTags tags={system.tags} />
        <div className="mt-3.5 flex min-h-7 items-center justify-end">
          {system.isDefault ? (
            <span className="inline-flex items-center gap-1.5 text-[11.5px] leading-none text-[var(--bone-60)]">
              <Check className="h-3.5 w-3.5" strokeWidth={2} />
              Default for new work
            </span>
          ) : (
            <button type="button" disabled={busy} onClick={onSetDefault} className={cn(ADD_BUTTON, "h-7 px-2.5 text-[11.5px]")}>
              Set default
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function LibraryDesignCard({
  item,
  busy,
  onAdd,
}: {
  item: DesignLibraryInfo;
  busy: boolean;
  onAdd: () => void;
}) {
  return (
    <div className="flex flex-col overflow-hidden rounded-[16px] border border-dashed border-[var(--bone-12)] bg-[var(--bone-2)] transition-colors duration-150 ease-out hover:border-[var(--bone-20)]">
      <DesignPreviewTile slug={item.slug} hasPreview />
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-[14px] font-medium leading-snug text-[var(--bone-100)]">{item.name}</span>
              <Badge>From library</Badge>
              {item.default ? <Badge>Flowr default</Badge> : null}
            </div>
            <div className="mt-1 truncate font-mono text-[11px] leading-none text-[var(--bone-35)]">{item.slug}</div>
          </div>
        </div>
        <p className="mt-2.5 flex-1 text-[12.5px] leading-[1.55] text-[var(--bone-60)]">{item.description}</p>
        <DesignTags tags={item.tags} />
        <div className="mt-3.5 flex min-h-7 items-center justify-end">
          <button type="button" disabled={busy} onClick={onAdd} className={cn(ADD_BUTTON, "h-7 px-2.5 text-[11.5px]")}>
            <Plus className="h-3.5 w-3.5" strokeWidth={2} />
            {busy ? "Adding…" : "Add"}
          </button>
        </div>
      </div>
    </div>
  );
}

const SECONDARY_BUTTON =
  "inline-flex h-7 items-center justify-center gap-1.5 rounded-[8px] border border-[var(--bone-10)] bg-transparent px-2.5 text-[11.5px] font-medium leading-none text-[var(--bone-90)] " +
  "transition-colors duration-150 ease-out hover:bg-[var(--hover-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)] disabled:pointer-events-none disabled:opacity-50";

export function PluginsPage() {
  const [filter, setFilter] = useState<Filter>("connector");
  // Other pages (e.g. Memory → "New design system") can jump straight to a tab.
  useEffect(() => {
    const onTab = (e: Event) => {
      const d = (e as CustomEvent).detail;
      if (d === "connector" || d === "skill" || d === "design") setFilter(d);
    };
    window.addEventListener("flowr:plugins-tab", onTab);
    return () => window.removeEventListener("flowr:plugins-tab", onTab);
  }, []);
  const [query, setQuery] = useState("");
  const [actionPopup, setActionPopup] = useState<{ title: string; description: string } | null>(null);
  const [connectorDialog, setConnectorDialog] = useState<PluginCatalogItem | null>(null);
  const [tgConnected, setTgConnected] = useState(false);
  const refreshTg = useCallback(() => {
    fetch('/api/connectors')
      .then((r) => r.json())
      .then((j: { connectors?: Array<{ kind: string; enabled?: boolean }>; telegram?: { running?: boolean } }) => {
        setTgConnected(!!j.telegram?.running || !!j.connectors?.some((c) => c.kind === 'telegram' && c.enabled !== false))
      })
      .catch(() => undefined)
  }, [])
  useEffect(() => {
    refreshTg()
  }, [refreshTg]);
  // Connectors are a bundled preview catalog (no network call) — seed from cache and
  // refresh silently with the bundle so the list is instant on every launch.
  const [connectors, setConnectors] = useState<PluginCatalogItem[]>(
    () => readUiCache<PluginCatalogItem[]>(CACHE_KEYS.connectors) ?? CONNECTORS,
  );

  // Seed every list from the last render so tabs paint content immediately;
  // the effects below still fetch and quietly replace it with fresh data.
  const [installed, setInstalled] = useState<LocalSkillInfo[] | null>(
    () => readUiCache<LocalSkillInfo[]>(CACHE_KEYS.skills),
  );
  const [bundles, setBundles] = useState<LibraryBundleInfo[] | null>(
    () => readUiCache<LibraryBundleInfo[]>(CACHE_KEYS.skillBundles),
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [removing, setRemoving] = useState<LocalSkillInfo | null>(null);
  const [viewingSkill, setViewingSkill] = useState<SkillContentInfo | null>(null);
  const [skillViewBusy, setSkillViewBusy] = useState<string | null>(null);

  const [designSystems, setDesignSystems] = useState<DesignSystemInfo[] | null>(
    () => readUiCache<DesignSystemInfo[]>(CACHE_KEYS.designSystems),
  );
  const [designLibrary, setDesignLibrary] = useState<DesignLibraryInfo[] | null>(
    () => readUiCache<DesignLibraryInfo[]>(CACHE_KEYS.designLibrary),
  );
  const [designError, setDesignError] = useState<string | null>(null);
  const [designBusy, setDesignBusy] = useState<string | null>(null);
  const [removingDesign, setRemovingDesign] = useState<DesignSystemInfo | null>(null);

  useEffect(() => {
    setConnectors(CONNECTORS);
    writeUiCache(CACHE_KEYS.connectors, CONNECTORS);
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [a, b] = await Promise.all([vaultClient.listSkills(), vaultClient.skillLibrary()]);
        if (!alive) return;
        setInstalled(a.skills);
        writeUiCache(CACHE_KEYS.skills, a.skills);
        setBundles(b.bundles);
        writeUiCache(CACHE_KEYS.skillBundles, b.bundles);
        setLoadError(null);
      } catch (e) {
        if (!alive) return;
        setLoadError(e instanceof Error ? e.message : "Couldn't load skills.");
        setInstalled([]);
        setBundles([]);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const d = await vaultClient.getDesignSystems();
        if (!alive) return;
        setDesignSystems(d.systems);
        writeUiCache(CACHE_KEYS.designSystems, d.systems);
        setDesignLibrary(d.library);
        writeUiCache(CACHE_KEYS.designLibrary, d.library);
        setDesignError(null);
      } catch (e) {
        if (!alive) return;
        setDesignError(e instanceof Error ? e.message : "Couldn't load design systems.");
        setDesignSystems([]);
        setDesignLibrary([]);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const openSkill = useCallback(async (name: string) => {
    setSkillViewBusy(name);
    setActionError(null);
    try {
      const res = await vaultClient.skillContent(name);
      setViewingSkill(res);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Couldn't open the skill.");
    } finally {
      setSkillViewBusy(null);
    }
  }, []);

  const runDesign = useCallback(async (slug: string, action: DesignAction) => {
    setDesignBusy(slug);
    setDesignError(null);
    try {
      const res = await vaultClient.designAction({ action, slug });
      setDesignSystems(res.systems);
      writeUiCache(CACHE_KEYS.designSystems, res.systems);
      setDesignLibrary(res.library);
      writeUiCache(CACHE_KEYS.designLibrary, res.library);
      return true;
    } catch (e) {
      setDesignError(e instanceof Error ? e.message : "Something went wrong.");
      return false;
    } finally {
      setDesignBusy(null);
    }
  }, []);

  const run = useCallback(async (key: string, body: { action: SkillAction; name?: string; bundle?: string }) => {
    setBusy(key);
    setActionError(null);
    try {
      const res = await vaultClient.skillAction(body);
      setInstalled(res.skills);
      writeUiCache(CACHE_KEYS.skills, res.skills);
      return true;
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Something went wrong.");
      return false;
    } finally {
      setBusy(null);
    }
  }, []);

  const q = query.trim().toLowerCase();

  // Vital skills (flowr-guide, flowr-doctor, profile-keeper, design-workflow, design-curator) are
  // internal Flowr skills — always on and not user-managed, so this page shows only user-controlled skills.
  const visibleInstalled = useMemo(() => (installed ?? []).filter((s) => s.vital !== true), [installed]);

  const installedKeys = useMemo(
    () =>
      new Set(
        visibleInstalled.flatMap((s) => [s.name.toLowerCase(), (s.dir ?? "").toLowerCase()].filter((x) => x.length > 0)),
      ),
    [visibleInstalled],
  );

  /**
   * Skills grouped by bundle: every library bundle (installed cards first, then the
   * skills of that bundle that are not in the vault yet), plus a "Your skills" group
   * for installed skills that belong to no library bundle (user / agent-created).
   */
  const groups = useMemo<SkillGroup[]>(() => {
    const list = visibleInstalled;
    const lib = bundles ?? [];
    const used = new Set<string>();
    const out: SkillGroup[] = [];
    for (const b of lib) {
      const bInstalled = list.filter((s) => {
        const inBundle = (s.bundle ?? "") === b.bundle;
        const inLibrary = b.skills.some((x) => x.name.toLowerCase() === s.name.toLowerCase());
        if (!inBundle && !inLibrary) return false;
        used.add(s.dir || s.name);
        return matchesQuery(q, s.name, titleFromSlug(s.name), s.description, s.bundle, s.source);
      });
      const available = b.skills.filter(
        (s) =>
          s.vital !== true &&
          !installedKeys.has(s.name.toLowerCase()) &&
          matchesQuery(q, s.name, titleFromSlug(s.name), s.description),
      );
      if (bInstalled.length > 0 || available.length > 0) {
        out.push({ key: b.bundle, label: bundleLabel(b.bundle), installed: bInstalled, available });
      }
    }
    const rest = list.filter(
      (s) =>
        !used.has(s.dir || s.name) && matchesQuery(q, s.name, titleFromSlug(s.name), s.description, s.bundle, s.source),
    );
    if (rest.length > 0) out.push({ key: "other", label: "Your skills", installed: rest, available: [] });
    return out;
  }, [visibleInstalled, bundles, installedKeys, q]);

  const shownConnectors = useMemo(
    () => connectors.filter((it) => matchesQuery(q, it.name, it.description, it.author)),
    [connectors, q],
  );

  const shownDesignInstalled = useMemo(
    () => (designSystems ?? []).filter((d) => matchesQuery(q, d.name, d.slug, d.description, d.source, ...d.tags)),
    [designSystems, q],
  );
  const shownDesignLibrary = useMemo(
    () =>
      (designLibrary ?? []).filter(
        (d) => !d.installed && matchesQuery(q, d.name, d.slug, d.description, ...d.tags),
      ),
    [designLibrary, q],
  );

  const showSkills = filter === "skill";
  const showDesign = filter === "design";
  const showConnectors = filter === "connector";
  const skillsLoading = showSkills && installed === null;
  const designLoading = showDesign && designSystems === null;
  const emptySearch =
    q.length > 0 &&
    !(showConnectors && shownConnectors.length > 0) &&
    !(showSkills && (groups.length > 0 || skillsLoading)) &&
    !(showDesign && (designLoading || shownDesignInstalled.length > 0 || shownDesignLibrary.length > 0));

  const enabledCount = visibleInstalled.filter((s) => s.enabled !== false).length;

  const skillAvailableCount = useMemo(
    () =>
      (bundles ?? []).reduce(
        (n, b) => n + b.skills.filter((x) => x.vital !== true && !installedKeys.has(x.name.toLowerCase())).length,
        0,
      ),
    [bundles, installedKeys],
  );
  const skillTotal = installed === null ? undefined : visibleInstalled.length + skillAvailableCount;
  const designAvailableCount = (designLibrary ?? []).filter((d) => !d.installed).length;
  const designTotal =
    designSystems === null ? undefined : (designSystems?.length ?? 0) + designAvailableCount;

  const filterOptions = useMemo(
    () => [
      { value: "connector" as Filter, label: <FilterTab icon={Plug} label="Connectors" count={connectors.length} /> },
      { value: "skill" as Filter, label: <FilterTab icon={BookOpen} label="Skills" count={skillTotal} /> },
      { value: "design" as Filter, label: <FilterTab icon={Palette} label="Design" count={designTotal} /> },
    ],
    [connectors, skillTotal, designTotal],
  );

  const toggleSkill = useCallback(
    (skill: LocalSkillInfo, enabled: boolean) => {
      void run(`skill:${skill.name}`, { action: enabled ? "enable" : "disable", name: skill.name });
    },
    [run],
  );

  const confirmRemoveDesign = useCallback(async () => {
    if (!removingDesign) return;
    const target = removingDesign;
    const done = await runDesign(target.slug, "remove");
    if (done) setRemovingDesign(null);
  }, [removingDesign, runDesign]);

  const confirmRemove = useCallback(async () => {
    if (!removing) return;
    const target = removing;
    const done = await run(`skill:${target.name}`, { action: "remove", name: target.name });
    if (done) setRemoving(null);
  }, [removing, run]);

  return (
    <div className="flowr-settings-scroll h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-[1080px] px-10 py-8">
        {/* Header — same geometry as the Memory page header */}
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-display text-[30px] leading-[1.1] tracking-[-0.01em] text-[var(--bone-100)]">Plugins</h1>
            <p className="mt-1.5 text-[13.5px] leading-[1.5] text-[var(--bone-60)]">
              Skills that give Flowr new abilities, design systems for documents and UI, and connectors to your apps and accounts.
            </p>
          </div>
        </header>

        {/* Toolbar: search fills the row, tabs next, blue add menu on the right */}
        <div className="mt-4 flex items-center gap-2.5">
          <SearchField
            size="sm"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search skills, design and connectors…"
            aria-label="Search plugins"
            className="min-w-[150px] flex-1"
          />
          <Segmented<Filter> ariaLabel="Plugin type" value={filter} onChange={setFilter} options={filterOptions} fit className="shrink-0" />
          <AddPluginMenu onAction={setActionPopup} />
        </div>

        {actionError ? (
          <div role="alert" className="danger-soft mt-4 inline-flex items-center gap-2 rounded-[8px] px-3 py-1.5 text-[12px]">
            {actionError}
          </div>
        ) : null}

        {emptySearch ? (
          <div className="mt-8 rounded-[16px] border border-[var(--bone-10)] bg-[var(--bone-2)] px-5 py-10 text-center">
            <div className="text-[14px] text-[var(--bone-90)]">Nothing matches “{query.trim()}”</div>
            <div className="mt-1 text-[12.5px] text-[var(--bone-60)]">Try another word, or switch to another tab.</div>
          </div>
        ) : null}

        {/* Skills — one section per bundle: installed cards first, then addable library cards */}
        {showSkills ? (
          installed === null ? (
            <section className="mt-8" aria-busy="true" aria-label="Loading skills">
              <div className="mb-2 px-4 text-[17px] font-semibold text-[var(--bone-90)]">Skills</div>
              <div className={CARD_GRID}>
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] p-4"
                  >
                    <div className="flex items-start gap-3">
                      <Skeleton className="h-10 w-10 shrink-0 rounded-[8px]" />
                      <div className="min-w-0 flex-1">
                        <Skeleton className="h-4 w-2/3 rounded-[6px]" />
                        <Skeleton className="mt-2 h-3 w-1/2 rounded-[6px]" />
                      </div>
                    </div>
                    <Skeleton className="mt-3 h-3 w-full rounded-[6px]" />
                    <Skeleton className="mt-1.5 h-3 w-4/5 rounded-[6px]" />
                  </div>
                ))}
              </div>
            </section>
          ) : loadError ? (
            <section className="mt-8">
              <div className="rounded-[16px] border border-[var(--bone-10)] bg-[var(--bone-2)] px-5 py-4 text-[12.5px] text-[var(--bone-60)]">
                Couldn&apos;t load skills: {loadError}
              </div>
            </section>
          ) : groups.length > 0 ? (
            <>
              <div className="mb-3 mt-8 flex items-baseline justify-between px-4">
                <div className="text-[17px] font-semibold text-[var(--bone-90)]">Skills</div>
                <div className="text-[12px] text-[var(--bone-35)]">
                  {enabledCount} of {visibleInstalled.length} shown to the agent
                </div>
              </div>
              <div className="space-y-7">
                {groups.map((g) => {
                  const addKey = `bundle:${g.key}`;
                  const missing = g.available.length;
                  return (
                    <section key={g.key}>
                      <div className="mb-2 flex items-center justify-between px-4">
                        <div className="flex items-baseline gap-2">
                          <div className="text-[14px] font-semibold text-[var(--bone-90)]">{g.label}</div>
                          <div className="text-[12px] text-[var(--bone-35)]">
                            {g.installed.length} installed{missing > 0 ? ` · ${missing} available` : ""}
                          </div>
                        </div>
                        {missing > 0 ? (
                          <button
                            type="button"
                            disabled={busy !== null}
                            onClick={() => void run(addKey, { action: "add_bundle", bundle: g.key })}
                            className={cn(ADD_BUTTON, "h-7 px-2.5 text-[11.5px]")}
                          >
                            <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                            {busy === addKey ? "Adding…" : missing === 1 ? "Add remaining" : `Add all (${missing})`}
                          </button>
                        ) : null}
                      </div>
                      <div className={CARD_GRID}>
                        {g.installed.map((skill) => (
                          <InstalledSkillCard
                            key={skill.dir || skill.name}
                            skill={skill}
                            busy={busy !== null || skillViewBusy === skill.name}
                            onToggle={toggleSkill}
                            onRemove={setRemoving}
                            onOpen={() => void openSkill(skill.name)}
                          />
                        ))}
                        {g.available.map((skill) => (
                          <LibrarySkillCard
                            key={skill.dir}
                            skill={skill}
                            busy={busy !== null}
                            pending={busy === `skill:${skill.name}`}
                            onAdd={() => void run(`skill:${skill.name}`, { action: "add", name: skill.name })}
                            onOpen={() => void openSkill(skill.name)}
                          />
                        ))}
                      </div>
                    </section>
                  );
                })}
              </div>
            </>
          ) : !q ? (
            <section className="mt-8">
              <div className="mb-2 px-4 text-[17px] font-semibold text-[var(--bone-90)]">Skills</div>
              <div className="flex items-center gap-4 rounded-[16px] border border-dashed border-[var(--bone-12)] bg-[var(--bone-2)] px-5 py-5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] bg-[var(--bone-6)] text-[var(--bone-60)]">
                  <BookOpen className="h-[18px] w-[18px]" strokeWidth={1.75} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-medium leading-snug text-[var(--bone-100)]">No skills found</div>
                  <div className="mt-0.5 text-[12.5px] leading-[1.5] text-[var(--bone-60)]">
                    Drop a folder with a <span className="font-mono text-[11.5px]">SKILL.md</span> into your vault&apos;s{" "}
                    <span className="font-mono text-[11.5px]">skills</span> folder.
                  </div>
                </div>
              </div>
            </section>
          ) : null
        ) : null}

        {/* Design systems — installed cards with live preview, then addable library cards */}
        {showDesign ? (
          designSystems === null ? (
            <section className="mt-8" aria-busy="true" aria-label="Loading design systems">
              <div className="mb-2 px-4 text-[17px] font-semibold text-[var(--bone-90)]">Design systems</div>
              <div className="grid grid-cols-2 gap-3">
                {[0, 1].map((i) => (
                  <div
                    key={i}
                    className="overflow-hidden rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)]"
                  >
                    <Skeleton className="h-[176px] w-full rounded-none" />
                    <div className="p-4">
                      <Skeleton className="h-4 w-1/2 rounded-[6px]" />
                      <Skeleton className="mt-2 h-3 w-1/3 rounded-[6px]" />
                      <Skeleton className="mt-3 h-3 w-full rounded-[6px]" />
                      <Skeleton className="mt-1.5 h-3 w-4/5 rounded-[6px]" />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : (
            <section className="mt-8">
              <div className="mb-3 flex items-baseline justify-between px-4">
                <div className="text-[17px] font-semibold text-[var(--bone-90)]">Design systems</div>
                <div className="text-[12px] text-[var(--bone-35)]">
                  {(designSystems ?? []).length} installed
                  {shownDesignLibrary.length > 0 ? ` · ${shownDesignLibrary.length} available` : ""}
                </div>
              </div>
              {designError ? (
                <div role="alert" className="danger-soft mx-4 mb-3 inline-flex items-center gap-2 rounded-[8px] px-3 py-1.5 text-[12px]">
                  {designError}
                </div>
              ) : null}
              {shownDesignInstalled.length === 0 && shownDesignLibrary.length === 0 ? (
                <div className="mx-4 rounded-[16px] border border-dashed border-[var(--bone-12)] bg-[var(--bone-2)] px-5 py-5 text-[12.5px] text-[var(--bone-60)]">
                  {q ? "No design systems match this search." : "No design systems yet — add one from Flowr's library below."}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  {shownDesignInstalled.map((d) => (
                    <InstalledDesignCard
                      key={d.slug}
                      system={d}
                      busy={designBusy !== null}
                      onSetDefault={() => void runDesign(d.slug, "set_default")}
                      onRemove={() => setRemovingDesign(d)}
                    />
                  ))}
                  {shownDesignLibrary.map((d) => (
                    <LibraryDesignCard
                      key={d.slug}
                      item={d}
                      busy={designBusy === d.slug}
                      onAdd={() => void runDesign(d.slug, "add")}
                    />
                  ))}
                </div>
              )}
            </section>
          )
        ) : null}

        {/* Profiles live on the Memory page — see memory/ProfilesPanel */}
        {/* Connectors — catalog cards; clicking a card opens its setup popup */}
        {showConnectors && shownConnectors.length > 0 ? (
          <section className="mt-8">
            <div className="mb-2 flex items-baseline justify-between px-4">
              <div className="text-[17px] font-semibold text-[var(--bone-90)]">Popular connectors</div>
              <div className="text-[12px] text-[var(--bone-35)]">Messaging, email, code and calendars</div>
            </div>
            <div className={CARD_GRID}>
              {shownConnectors.map((item) => (
                <ConnectorCard
                  key={item.id}
                  item={item}
                  onAction={setConnectorDialog}
                  {...(item.id === "telegram" && tgConnected ? { badge: "Connected" } : {})}
                />
              ))}
            </div>
          </section>
        ) : null}

        <p className="mt-8 pb-2 text-[12px] leading-relaxed text-[var(--bone-35)]">
          Skills are grouped by bundle and live as plain files in your vault&apos;s{" "}
          <span className="font-mono text-[11px]">skills</span> folder — the agent reads them on demand. Flowr&apos;s
          internal vital skills (guide, doctor, profile keeper, design workflow, design curator) are always on and
          are not listed here. Design systems
          live in <span className="font-mono text-[11px]">design/</span> as DESIGN.md + tokens; the default one styles every
          document, PDF and page unless you ask for another. Solid cards are installed; dashed cards are in Flowr&apos;s
          library and can be added. Connectors are a bundled catalog — Telegram is live now; routines live on the Memory page (Routines tab).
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

      {connectorDialog ? (
        connectorDialog.id === "telegram" ? (
          <Popup
            icon={<BrandIcon id="telegram" className="h-5 w-5" />}
            title="Telegram connector"
            description="Chat with Flowr from your phone and capture notes through Telegram."
            actions={
              <PopupButton variant="secondary" onClick={() => setConnectorDialog(null)}>
                Close
              </PopupButton>
            }
            onClose={() => setConnectorDialog(null)}
            width={480}
          >
            <TelegramSetup onChanged={refreshTg} />
          </Popup>
        ) : (
          <Popup
            icon={<Plug strokeWidth={1.75} />}
            title="Connectors are coming soon"
            description={`${connectorDialog.name} is a preview of Flowr's connector library. Connecting accounts like ${connectorDialog.name} will arrive in a later update.`}
            actions={
              <PopupButton variant="primary" onClick={() => setConnectorDialog(null)}>
                Got it
              </PopupButton>
            }
            onClose={() => setConnectorDialog(null)}
            width={440}
          />
        )
      ) : null}

      {viewingSkill ? (
        <Popup
          icon={<BookOpen strokeWidth={1.75} />}
          title={titleFromSlug(viewingSkill.name)}
          description={
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-[11px] text-[var(--bone-35)]">{viewingSkill.path}</span>
                {viewingSkill.vital ? <Badge>Vital</Badge> : null}
                {viewingSkill.source === "library" ? <Badge>From library</Badge> : null}
              </div>
              {viewingSkill.description ? (
                <p className="text-[12.5px] leading-[1.55] text-[var(--bone-60)]">{viewingSkill.description}</p>
              ) : null}
              <div className="max-h-[48vh] overflow-y-auto whitespace-pre-wrap rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-nested)] p-3.5 text-[12.5px] leading-[1.6] text-[var(--bone-90)]">
                {viewingSkill.content || "This skill file is empty."}
              </div>
            </div>
          }
          actions={
            <PopupButton variant="primary" onClick={() => setViewingSkill(null)}>
              Close
            </PopupButton>
          }
          onClose={() => setViewingSkill(null)}
          width={680}
        />
      ) : null}

      {removingDesign ? (
        <Popup
          tone="danger"
          icon={<Trash2 strokeWidth={1.75} />}
          title={`Remove “${removingDesign.name}”?`}
          description={
            <>
              This deletes <span className="font-mono text-[12px]">design/{removingDesign.slug}</span> from your vault.
              {removingDesign.isDefault
                ? " It is the default system — Flowr will fall back to another installed system."
                : ""}{" "}
              You can add it back from the library later.
            </>
          }
          actions={
            <>
              <PopupButton onClick={() => setRemovingDesign(null)} disabled={designBusy !== null}>
                Cancel
              </PopupButton>
              <PopupButton variant="danger" onClick={() => void confirmRemoveDesign()} disabled={designBusy !== null}>
                {designBusy ? "Removing…" : "Remove"}
              </PopupButton>
            </>
          }
          onClose={() => setRemovingDesign(null)}
          width={440}
        />
      ) : null}

      {removing ? (
        <Popup
          tone="danger"
          icon={<Trash2 strokeWidth={1.75} />}
          title={`Remove “${titleFromSlug(removing.name)}”?`}
          description={
            <>
              This deletes <span className="font-mono text-[12px]">skills/{removing.dir || removing.name}</span> from your
              vault. You can add the skill back from the library later.
            </>
          }
          actions={
            <>
              <PopupButton onClick={() => setRemoving(null)} disabled={busy !== null}>
                Cancel
              </PopupButton>
              <PopupButton variant="danger" onClick={() => void confirmRemove()} disabled={busy !== null}>
                {busy ? "Removing…" : "Remove"}
              </PopupButton>
            </>
          }
          onClose={() => setRemoving(null)}
          width={440}
        />
      ) : null}
    </div>
  );
}
