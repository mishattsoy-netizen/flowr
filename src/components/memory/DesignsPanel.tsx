'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Palette, Plus, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Skeleton } from '@/components/ui/Skeleton';
import { Popup, PopupButton } from '@/components/ui/popup';
import { Tooltip } from '@/components/layout/Tooltip';
import { readUiCache, writeUiCache } from '@/lib/ui/swrCache';
import {
  designFileUrl,
  vaultClient,
  type DesignAction,
  type DesignLibraryInfo,
  type DesignSystemInfo,
} from '@/data/vaultClient';

/**
 * Designs tab under Memory — the full design-system manager: installed systems
 * (live preview, set default, remove) plus addable systems from Flowr's library.
 */

/** Cache keys for the installed list and the library list (seeded for instant paint). */
export const DESIGNS_CACHE_KEYS = {
  installed: 'memory.designs',
  library: 'memory.designLibrary',
} as const;

/** Card grid for the design lists (2 equal columns so previews stay readable). */
export const DESIGN_CARD_GRID = 'grid grid-cols-2 gap-3';

/**
 * Logical viewport of the preview iframe. preview.html is a style tile capped at
 * 700px + page padding, so it is rendered at a desktop-ish 720px width and scaled
 * down to the card width — the tile always fills the card without clipping.
 */
const PREVIEW_WIDTH = 720;
const PREVIEW_HEIGHT = 176;

const ADD_BUTTON =
  'inline-flex h-8 items-center justify-center gap-1.5 rounded-[8px] bg-[var(--bone-10)] px-3.5 text-[12.5px] font-medium leading-none text-[var(--bone-100)] ' +
  'transition-[background-color,color,filter,box-shadow,opacity] duration-150 ease-out ' +
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)] ' +
  'hover:bg-[var(--bone-15)] disabled:pointer-events-none disabled:opacity-50';

const ICON_BUTTON =
  'inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--bone-35)] transition-colors duration-150 ease-out ' +
  'hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)] ' +
  'disabled:pointer-events-none disabled:opacity-50';

function Badge({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex h-[18px] shrink-0 items-center whitespace-nowrap rounded-[5px] bg-[var(--bone-6)] px-1.5 text-[10.5px] font-medium uppercase leading-none tracking-[0.04em] text-[var(--bone-60)]">
      {children}
    </span>
  );
}

function matchesQuery(q: string, ...parts: Array<string | null | undefined>): boolean {
  if (!q) return true;
  return parts.filter(Boolean).join(' ').toLowerCase().includes(q);
}

/**
 * Card preview: a fixed 720px-wide iframe scaled with a transform to exactly the
 * card's inner width (measured via ResizeObserver), inside an overflow-hidden
 * fixed-height tile. The tile renders fit edge to edge instead of being cropped
 * on the right like a fixed-scale iframe inside a narrower card.
 */
function DesignPreviewTile({ slug, hasPreview }: { slug: string; hasPreview: boolean }) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState<number | null>(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el || !hasPreview) return;
    const measure = () => {
      const w = el.clientWidth;
      if (w > 0) setScale(w / PREVIEW_WIDTH);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasPreview]);

  // Before the first measurement the iframe stays invisible (never half-clipped).
  const s = scale ?? 1;
  return (
    <div
      ref={boxRef}
      className="relative h-[176px] shrink-0 overflow-hidden border-b border-[var(--bone-10)] bg-[var(--bone-3)]"
    >
      {hasPreview ? (
        <iframe
          src={designFileUrl(slug)}
          title={`${slug} preview`}
          aria-hidden="true"
          tabIndex={-1}
          loading="lazy"
          sandbox="allow-same-origin"
          scrolling="no"
          className="pointer-events-none absolute left-0 top-0 origin-top-left border-0"
          style={{
            width: PREVIEW_WIDTH,
            height: Math.ceil(PREVIEW_HEIGHT / s),
            transform: `scale(${s})`,
            visibility: scale === null ? 'hidden' : 'visible',
          }}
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

/** Installed design system (vault design/<slug>/): preview, set default, remove. */
export function InstalledDesignCard({
  system,
  busy,
  pending,
  onSetDefault,
  onRemove,
}: {
  system: DesignSystemInfo;
  busy: boolean;
  /** Action currently running for this card, if any. */
  pending: DesignAction | null;
  onSetDefault: () => void;
  onRemove: () => void;
}) {
  return (
    <div className="flex flex-col overflow-hidden rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] transition-colors duration-150 ease-out hover:border-[var(--bone-15)]">
      <DesignPreviewTile slug={system.slug} hasPreview={system.files.includes('preview.html')} />
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-[14px] font-medium leading-snug text-[var(--bone-100)]">{system.name}</span>
              {system.isDefault ? <Badge>Default</Badge> : null}
              {system.source !== 'bundled' ? <Badge>Yours</Badge> : null}
            </div>
            <div className="mt-1 truncate font-mono text-[11px] leading-none text-[var(--bone-35)]">design/{system.slug}</div>
          </div>
          <Tooltip content="Remove design system">
            <button
              type="button"
              aria-label={`Remove design system ${system.name}`}
              disabled={busy}
              onClick={onRemove}
              className={cn(ICON_BUTTON, 'hover:bg-[rgba(229,72,77,0.15)] hover:text-[#CC3925]')}
            >
              <Trash2 className="h-[15px] w-[15px]" strokeWidth={1.75} />
            </button>
          </Tooltip>
        </div>
        <p className="mt-2.5 flex-1 text-[12.5px] leading-[1.55] text-[var(--bone-60)]">
          {system.description || 'No description.'}
        </p>
        <DesignTags tags={system.tags} />
        <div className="mt-3.5 flex min-h-7 items-center justify-end">
          {system.isDefault ? (
            <span className="inline-flex items-center gap-1.5 text-[11.5px] leading-none text-[var(--bone-60)]">
              <Check className="h-3.5 w-3.5" strokeWidth={2} />
              Default for new work
            </span>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={onSetDefault}
              className={cn(ADD_BUTTON, 'h-7 px-2.5 text-[11.5px]')}
            >
              {pending === 'set_default' ? 'Setting…' : 'Set default'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Design system shipped in Flowr's library that is not installed yet. */
export function LibraryDesignCard({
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
          <button type="button" disabled={busy} onClick={onAdd} className={cn(ADD_BUTTON, 'h-7 px-2.5 text-[11.5px]')}>
            <Plus className="h-3.5 w-3.5" strokeWidth={2} />
            {busy ? 'Adding…' : 'Add'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function DesignsPanel({ query = '', onCount }: { query?: string; onCount?: (n: number) => void }) {
  // Seed from the last render so the tab paints content immediately; the effect
  // below still refetches and quietly replaces it with fresh data.
  const [systems, setSystems] = useState<DesignSystemInfo[] | null>(() =>
    readUiCache<DesignSystemInfo[]>(DESIGNS_CACHE_KEYS.installed),
  );
  const [library, setLibrary] = useState<DesignLibraryInfo[] | null>(() =>
    readUiCache<DesignLibraryInfo[]>(DESIGNS_CACHE_KEYS.library),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<{ slug: string; action: DesignAction } | null>(null);
  const [removing, setRemoving] = useState<DesignSystemInfo | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await vaultClient.getDesignSystems();
        if (!alive) return;
        setSystems(res.systems);
        writeUiCache(DESIGNS_CACHE_KEYS.installed, res.systems);
        setLibrary(res.library);
        writeUiCache(DESIGNS_CACHE_KEYS.library, res.library);
        setError(null);
      } catch (e) {
        if (!alive) return;
        // Keep cached cards visible when the refresh fails.
        setSystems((prev) => prev ?? []);
        setLibrary((prev) => prev ?? []);
        setError(e instanceof Error ? e.message : "Couldn't load design systems.");
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const installedCount = systems?.length ?? 0;
  useEffect(() => {
    onCount?.(installedCount);
  }, [installedCount, onCount]);

  const runDesign = useCallback(async (slug: string, action: DesignAction) => {
    setBusy({ slug, action });
    setError(null);
    try {
      const res = await vaultClient.designAction({ action, slug });
      setSystems(res.systems);
      writeUiCache(DESIGNS_CACHE_KEYS.installed, res.systems);
      setLibrary(res.library);
      writeUiCache(DESIGNS_CACHE_KEYS.library, res.library);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
      return false;
    } finally {
      setBusy(null);
    }
  }, []);

  const confirmRemove = useCallback(async () => {
    if (!removing) return;
    const target = removing;
    const done = await runDesign(target.slug, 'remove');
    if (done) setRemoving(null);
  }, [removing, runDesign]);

  const q = query.trim().toLowerCase();
  const installedList = useMemo(() => systems ?? [], [systems]);
  const availableLibrary = useMemo(() => (library ?? []).filter((d) => !d.installed), [library]);
  const shownInstalled = useMemo(
    () => installedList.filter((d) => matchesQuery(q, d.name, d.slug, d.description, d.source, ...d.tags)),
    [installedList, q],
  );
  const shownLibrary = useMemo(
    () => availableLibrary.filter((d) => matchesQuery(q, d.name, d.slug, d.description, ...d.tags)),
    [availableLibrary, q],
  );

  const loading = systems === null;

  return (
    <section className="mt-6">
      <div className="mb-2 flex items-baseline justify-between gap-3 px-1">
        <h2 className="text-[15px] font-semibold text-[var(--bone-90)]">Design systems</h2>
        {loading ? (
          <Skeleton className="h-3 w-44 rounded-[6px]" />
        ) : (
          <span className="text-[12px] font-normal text-[var(--bone-35)]">
            {installedList.length} installed · {availableLibrary.length} available
          </span>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="mb-3 flex items-start gap-2 rounded-[12px] border border-[var(--tone-red-border)] bg-[var(--tone-red-soft)] px-3.5 py-2.5 text-[12.5px] leading-relaxed text-[#CC3925]"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className={DESIGN_CARD_GRID} aria-busy="true" aria-label="Loading design systems">
          {[0, 1].map((i) => (
            <div key={i} className="overflow-hidden rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)]">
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
      ) : (
        <>
          {shownInstalled.length === 0 ? (
            <div className="rounded-[16px] border border-dashed border-[var(--bone-12)] bg-[var(--bone-2)] px-5 py-5 text-[12.5px] leading-[1.55] text-[var(--bone-60)]">
              {q
                ? 'No design systems match this search.'
                : "No design systems installed yet — add one from Flowr's library below."}
            </div>
          ) : (
            <div className={DESIGN_CARD_GRID}>
              {shownInstalled.map((d) => (
                <InstalledDesignCard
                  key={d.slug}
                  system={d}
                  busy={busy !== null}
                  pending={busy?.slug === d.slug ? busy.action : null}
                  onSetDefault={() => void runDesign(d.slug, 'set_default')}
                  onRemove={() => setRemoving(d)}
                />
              ))}
            </div>
          )}

          {shownLibrary.length > 0 ? (
            <>
              <div className="mb-2 mt-6 flex items-baseline justify-between gap-3 px-1">
                <h3 className="text-[14px] font-semibold text-[var(--bone-90)]">Library</h3>
                <span className="text-[12px] font-normal text-[var(--bone-35)]">
                  {shownLibrary.length} ready to add
                </span>
              </div>
              <div className={DESIGN_CARD_GRID}>
                {shownLibrary.map((d) => (
                  <LibraryDesignCard
                    key={d.slug}
                    item={d}
                    busy={busy?.slug === d.slug && busy.action === 'add'}
                    onAdd={() => void runDesign(d.slug, 'add')}
                  />
                ))}
              </div>
            </>
          ) : null}
        </>
      )}

      {removing ? (
        <Popup
          tone="danger"
          icon={<Trash2 strokeWidth={1.75} />}
          title={`Remove “${removing.name}”?`}
          description={
            <>
              This deletes <span className="font-mono text-[12px]">design/{removing.slug}</span> from your vault.
              {removing.isDefault
                ? ' It is the default system — Flowr will fall back to another installed system.'
                : ''}{' '}
              You can add it back from the library later.
            </>
          }
          actions={
            <>
              <PopupButton onClick={() => setRemoving(null)} disabled={busy !== null}>
                Cancel
              </PopupButton>
              <PopupButton variant="danger" onClick={() => void confirmRemove()} disabled={busy !== null}>
                {busy?.action === 'remove' ? 'Removing…' : 'Remove'}
              </PopupButton>
            </>
          }
          onClose={() => setRemoving(null)}
          width={440}
        />
      ) : null}
    </section>
  );
}
