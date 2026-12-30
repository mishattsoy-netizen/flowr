"use client";

import { useStore } from '@/data/store';
import { Plus, X, ExternalLink, File, FileText, Layout, Edit2, Trash2, Link2, Check, ChevronDown, Folder, Frame, ChevronRight, Activity, RefreshCw, Archive, AlertTriangle, Copy, Image, MessageSquare, Clock } from 'lucide-react';
import { useState, useEffect, useRef, useCallback } from 'react';
import { vaultClient, type MaintenanceCategory, type MaintenanceCategoryId, type MaintenanceRun, type MaintenanceState } from '@/data/vaultClient';
import { useEscapeClose, usePopupLayer, usePresenceValue } from '@/components/ui/menu';
import { createPortal } from 'react-dom';
import { getEntityIcon } from '@/data/icons';
import { cn } from '@/lib/utils';
import type { WidgetProps } from './types';
import { Skeleton } from '@/components/ui/Skeleton';

interface Shortcut {
  id: string;
  type: 'url' | 'entity';
  label: string;
  value: string; // URL or Entity ID
  icon?: string;
}

const EMPTY_SHORTCUTS: Shortcut[] = [];

export function ShortcutsWidget({ contextId, isLoading }: { contextId: string; isLoading?: boolean }) {
  // Shortcut keys were historically scoped by space id; the single vault keeps the `vault:` prefix so saved shortcuts still resolve.
  const scopedKey = `vault:${contextId}`;
  const shortcuts = useStore(state => state.shortcuts[scopedKey] || EMPTY_SHORTCUTS);
  const entities = useStore(state => state.entities);
  const setActiveEntityId = useStore(state => state.setActiveEntityId);
  const setShortcuts = useStore(state => state.setShortcuts);
  const addShortcut = useStore(state => state.addShortcut);
  const removeShortcut = useStore(state => state.removeShortcut);

  // Grid layout adjusts cols dynamically. Each shortcut spans exactly 1 row
  // in a 3-row layout, occupying 1/3 of the widget height.
  const numCols = shortcuts.length > 9 ? 4 : shortcuts.length > 6 ? 3 : 2;
  const rowSpan = 1;

  const totalSlots = numCols * 3;
  const placeholdersCount = Math.max(0, totalSlots - shortcuts.length);
  const placeholders = Array.from({ length: placeholdersCount });

  const [tab, setTab] = useState<'shortcuts' | 'health'>('shortcuts');
  const [isAdding, setIsAdding] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newValue, setNewValue] = useState('');
  const [type, setType] = useState<'url' | 'entity'>('url');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showPageDropdown, setShowPageDropdown] = useState(false);
  const [entitySearch, setEntitySearch] = useState('');
  const [dropdownStyle, setDropdownStyle] = useState<React.CSSProperties>({});
  const pageDropPresence = usePresenceValue(showPageDropdown);
  const closePageDropdown = () => { setShowPageDropdown(false); setEntitySearch(''); };
  useEscapeClose(showPageDropdown, closePageDropdown);
  usePopupLayer(showPageDropdown, closePageDropdown);
  const selectBtnRef = useRef<HTMLButtonElement>(null);
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  // Position the portal dropdown below the trigger button when it opens
  useEffect(() => {
    if (showPageDropdown && selectBtnRef.current) {
      const rect = selectBtnRef.current.getBoundingClientRect();
      setDropdownStyle({
        position: 'fixed',
        left: `${rect.left}px`,
        top: `${rect.bottom + 4}px`,
        width: `${rect.width}px`,
      });
    } else {
      setDropdownStyle({});
    }
  }, [showPageDropdown]);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [justDropped, setJustDropped] = useState<{ id: string; nonce: number } | null>(null);

  const handleDragStart = (idx: number) => { setDragIdx(idx); };
  const handleDragEnter = (idx: number) => { setDragOverIdx(idx); };
  const handleDragEnd = () => { setDragIdx(null); setDragOverIdx(null); };
  const handleDrop = (targetIdx: number) => {
    if (dragIdx === null || dragIdx === targetIdx) { handleDragEnd(); return; }
    const reordered = [...shortcuts];
    [reordered[dragIdx], reordered[targetIdx]] = [reordered[targetIdx], reordered[dragIdx]];
    const droppedId = shortcuts[dragIdx].id;
    setShortcuts(scopedKey, reordered);
    setJustDropped({ id: droppedId, nonce: Date.now() });
    handleDragEnd();
    setTimeout(() => setJustDropped(null), 800);
  };

  const handleAdd = () => {
    if (!newValue.trim()) return;
    const label = newLabel.trim() || (type === 'entity' ? entities.find(e => e.id === newValue)?.title : 'Link') || 'Link';

    if (editingId) {
      const updated = shortcuts.map(s => s.id === editingId ? { ...s, type, label, value: newValue.trim() } : s);
      setShortcuts(scopedKey, updated);
    } else {
      addShortcut(scopedKey, label, newValue.trim(), type);
    }

    setNewLabel('');
    setNewValue('');
    setIsAdding(false);
    setEditingId(null);
    setShowPageDropdown(false);
  };

  const handleRemove = (id: string) => {
    removeShortcut(scopedKey, id);
  };

  return (
    <section className="bg-[var(--bone-2)] group/widget px-5 pb-5 pt-4 h-full flex flex-col relative">
      <div className="flex items-center justify-between mb-4 h-8 shrink-0 gap-2">
        <WidgetTabs
          value={tab}
          onChange={setTab}
          options={[
            { value: 'shortcuts', label: 'Shortcuts', icon: <Link2 className="h-3.5 w-3.5" strokeWidth={1.75} /> },
            { value: 'health', label: 'Vault health', icon: <Activity className="h-3.5 w-3.5" strokeWidth={1.75} /> },
          ]}
        />
        {tab === 'shortcuts' && shortcuts.length < 12 && (
          <button
            onClick={() => setIsAdding(true)}
            aria-label="Add shortcut"
            className="w-6 h-7 flex shrink-0 items-center justify-center rounded-[7px] text-[var(--bone-100)] opacity-30 hover:opacity-100 hover:bg-[var(--hover-bg)] transition-all duration-200 ease-in-out"
          >
            <Plus strokeWidth={2} className="w-[18px] h-[18px]" />
          </button>
        )}
      </div>

      <div className="flex-1 min-h-0 flex flex-col no-scrollbar relative">
        {tab === 'health' ? (
          <VaultHealthPanel />
        ) : isLoading ? (
          <div
            className="grid gap-2 flex-1 grid-flow-row pointer-events-none"
            style={{
              gridTemplateColumns: `repeat(${numCols}, minmax(0, 1fr))`,
              gridTemplateRows: 'repeat(3, minmax(0, 1fr))',
              gridAutoRows: 'minmax(0, 1fr)',
            }}
          >
            {[1, 2, 3].map((i) => (
              <div key={i} className="flex flex-col p-3 rounded-[16px] bg-[var(--bone-3)] border border-[var(--bone-6)] min-h-[76px] col-span-1">
                <Skeleton className="w-[18px] h-[18px] rounded-md bg-[var(--bone-10)] shrink-0 mb-3" />
                <div className="flex flex-col gap-1.5 flex-1 justify-end">
                  <Skeleton className="h-2.5 w-3/4 bg-[var(--bone-5)] rounded-sm" />
                  <Skeleton className="h-2 w-1/2 bg-[var(--bone-5)] rounded-sm" />
                </div>
              </div>
            ))}
          </div>
        ) : shortcuts.length > 0 ? (
          <div
            className={cn(
              "grid gap-2 flex-1 grid-flow-row transition-opacity duration-200",
              isAdding && "opacity-20 pointer-events-none"
            )}
            style={{
              gridTemplateColumns: `repeat(${numCols}, minmax(0, 1fr))`,
              gridTemplateRows: 'repeat(3, minmax(0, 1fr))',
              gridAutoRows: 'minmax(0, 1fr)',
            }}
          >
            {shortcuts.map((s, i) => (
              <ShortcutItem
                key={s.id}
                rowSpan={rowSpan}
                shortcut={s}
                entities={entities}
                onSelectEntity={setActiveEntityId}
                onRemove={handleRemove}
                onEdit={(shortcutToEdit) => {
                  setEditingId(shortcutToEdit.id);
                  setNewLabel(shortcutToEdit.label);
                  setNewValue(shortcutToEdit.value);
                  setType(shortcutToEdit.type);
                  setIsAdding(true);
                }}
                isDragging={dragIdx === i}
                isDragOver={dragOverIdx === i && dragIdx !== i}
                dropNonce={justDropped?.id === s.id ? justDropped.nonce : 0}
                dragProps={{
                  draggable: true,
                  onDragStart: () => handleDragStart(i),
                  onDragEnter: (e: any) => { e.preventDefault(); handleDragEnter(i); },
                  onDragOver: (e: any) => e.preventDefault(),
                  onDrop: () => handleDrop(i),
                  onDragEnd: handleDragEnd,
                }}
              />
            ))}
            {placeholders.map((_, idx) => (
              <button
                key={`placeholder-${idx}`}
                onClick={() => setIsAdding(true)}
                className="w-full h-full min-h-[76px] flex items-center justify-center p-3 rounded-[16px] border border-dashed border-[var(--bone-10)] bg-transparent opacity-[0.08] hover:opacity-25 hover:bg-[var(--bone-5)] hover:border-[var(--bone-20)] transition-all duration-200 cursor-pointer"
              >
                <Plus strokeWidth={1.5} className="w-[18px] h-[18px] text-[var(--bone-100)]" />
              </button>
            ))}
          </div>
        ) : (
          <div className={cn(
            "h-full flex flex-col items-center justify-center gap-3 p-4 bg-[var(--bone-3)] rounded-[9px] min-h-[140px] transition-opacity duration-200",
            isAdding && "opacity-20 pointer-events-none"
          )}>
            <div className="text-center max-w-[320px]">
              <p className="text-[17px] font-semibold text-bone-100 opacity-40">Get started with Shortcuts</p>
              <p className="text-[13px] text-bone-70 opacity-25 mt-1 leading-snug text-balance">Add quick links to your favorite apps, sites, and documents.</p>
            </div>
            <button
              onClick={() => setIsAdding(true)}
              className="mt-2 flex items-center gap-1 px-[15px] py-2 rounded-[9px] bg-[var(--bone-5)] text-[var(--bone-70)] hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)] text-[13px] font-medium cursor-pointer transition-all duration-200 ease-in-out"
            >
              <Plus strokeWidth={2} className="w-4 h-4" /> Add Shortcut
            </button>
          </div>
        )}

      </div>

      {isAdding && tab === 'shortcuts' && (
        <div className="absolute inset-0 bg-transparent flex items-center justify-center p-5 z-40 transition-all duration-200 ease-in-out">
          <div className="w-full max-w-[280px] space-y-2 p-2.5 bg-[var(--bone-5)] rounded-[9px] border border-[var(--bone-10)] relative shadow-2xl">
            <div className="flex p-[3px] rounded-[9px]" style={{ background: 'var(--slider-track)' }}>
              <button
                type="button"
                onClick={() => { setType('url'); setNewValue(''); }}
                className={cn(
                  "flex-1 px-[15px] py-1 text-[12px] font-semibold rounded-[6px] transition-all duration-200 outline-none focus:outline-none cursor-pointer",
                  type === 'url'
                    ? "bg-[var(--slider-pill)] text-[var(--bone-100)] shadow-[var(--slider-pill-shadow)]"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                URL
              </button>
              <button
                type="button"
                onClick={() => { setType('entity'); setNewValue(''); }}
                className={cn(
                  "flex-1 px-[15px] py-1 text-[12px] font-semibold rounded-[6px] transition-all duration-200 outline-none focus:outline-none cursor-pointer",
                  type === 'entity'
                    ? "bg-[var(--slider-pill)] text-[var(--bone-100)] shadow-[var(--slider-pill-shadow)]"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                Entity
              </button>
            </div>

            {type === 'entity' ? (
              <div className="relative">
                <button
                  type="button"
                  ref={selectBtnRef}
                  onClick={() => setShowPageDropdown(p => !p)}
                  className="w-full flex items-center justify-between bg-[var(--slider-track)] border border-[var(--bone-6)] rounded-[9px] px-[11px] py-2 text-[12px] text-left text-[var(--bone-100)] outline-none focus:outline-none focus:border-[var(--bone-30)] transition-all duration-200"
                >
                  <span className={cn(!newValue && "text-[var(--bone-30)]")}>
                    {newValue ? (entities.find(e => e.id === newValue)?.title || 'Select Page...') : 'Select Page...'}
                  </span>
                  <ChevronDown className="w-4 h-4 opacity-60 shrink-0" />
                </button>
                {pageDropPresence.mounted && (
                  <>
                    {showPageDropdown && <div className="fixed inset-0 z-[199]" onClick={closePageDropdown} />}
                    {createPortal(
                      <div data-popup-state={pageDropPresence.state} data-popup-motion="drop" className="z-[200] flowr-menu flex flex-col" style={dropdownStyle}>
                        <div className="p-1.5 border-b border-[var(--bone-6)]">
                          <input
                            autoFocus
                            placeholder="Search pages..."
                            value={entitySearch}
                            onChange={e => setEntitySearch(e.target.value)}
                            onClick={e => e.stopPropagation()}
                            className="w-full bg-[var(--bone-6)] border border-[var(--bone-10)] rounded-[9px] px-[11px] py-2 text-[12px] text-[var(--bone-100)] placeholder-[var(--bone-30)] outline-none focus:outline-none focus:border-[var(--bone-30)] transition-all duration-200"
                          />
                        </div>
                        <div className="max-h-[200px] overflow-y-auto p-1 flex flex-col gap-[2px]">
                          {entities
                            .filter(e => (e.type === 'note' || e.type === 'canvas') && e.title?.toLowerCase().includes(entitySearch.toLowerCase()))
                            .map(e => {
                              const Icon = e.icon ? getEntityIcon(e.icon) : (() => {
                                if (e.type === 'note') return FileText;
                                if (e.type === 'canvas') return Frame;
                                return Folder;
                              })();
                              return (
                                <button
                                  key={e.id}
                                  type="button"
                                  onClick={() => { setNewValue(e.id); setShowPageDropdown(false); setEntitySearch(''); }}
                                  className="popup-item flex items-center justify-between text-left w-full outline-none focus:outline-none"
                                >
                                  <div className="flex items-center gap-3 min-w-0">
                                    <Icon className="w-[18px] h-[18px] opacity-70 shrink-0 text-current" />
                                    <span className="truncate flex-1">{e.title}</span>
                                  </div>
                                  {newValue === e.id && (
                                    <Check className="w-4 h-4 shrink-0 opacity-70" />
                                  )}
                                </button>
                              );
                            })}
                          {entities.filter(e => (e.type === 'note' || e.type === 'canvas') && e.title?.toLowerCase().includes(entitySearch.toLowerCase())).length === 0 && (
                            <p className="text-[12px] text-[var(--bone-30)] text-center py-3">No pages found</p>
                          )}
                        </div>
                      </div>,
                      document.body
                    )}
                  </>
                )}
              </div>
            ) : (
              <input
                placeholder="https://..."
                value={newValue}
                onChange={e => setNewValue(e.target.value)}
                className="w-full bg-[var(--slider-track)] border border-[var(--bone-6)] rounded-[9px] px-[11px] py-2 text-[12px] text-[var(--bone-100)] placeholder-[var(--bone-30)] outline-none focus:outline-none focus:border-[var(--bone-30)] transition-all duration-200"
              />
            )}

            <input
              placeholder="Label (optional)"
              value={newLabel}
              onChange={e => setNewLabel(e.target.value)}
              className="w-full bg-[var(--slider-track)] border border-[var(--bone-6)] rounded-[9px] px-[11px] py-2 text-[12px] text-[var(--bone-100)] placeholder-[var(--bone-30)] outline-none focus:outline-none focus:border-[var(--bone-30)] transition-all duration-200"
            />

            <div className="flex gap-2 justify-end pt-0.5">
              <button
                type="button"
                onClick={() => {
                  setIsAdding(false);
                  setEditingId(null);
                  setNewLabel('');
                  setNewValue('');
                  setShowPageDropdown(false);
                }}
                className="btn-cancel h-7 rounded-[7px] px-3 text-[11px]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!newValue.trim()}
                onClick={handleAdd}
                className="h-7 text-[11px] px-4 font-semibold rounded-[7px] bg-[var(--bone-100)] text-[var(--app-background)] enabled:hover:bg-[var(--hover-bg)] enabled:hover:text-[var(--bone-100)] transition-colors duration-200 outline-none focus:outline-none disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center gap-1"
              >
                {!editingId && <Plus strokeWidth={2.5} className="w-3 h-3" />}
                {editingId ? 'Save' : 'Add'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

interface ShortcutItemProps {
  shortcut: Shortcut;
  entities: any[];
  rowSpan: number;
  onSelectEntity: (id: string) => void;
  onRemove: (id: string) => void;
  onEdit: (s: Shortcut) => void;
  isDragging: boolean;
  isDragOver: boolean;
  dropNonce: number;
  dragProps: any;
}

/** Pill slider matching the tasks widget tabs (same size, type and track). */
function WidgetTabs<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: Array<{ value: T; label: string; icon: React.ReactNode }>;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null);
  const idx = Math.max(0, options.findIndex((o) => o.value === value));
  const measure = useCallback(() => {
    const g = ref.current;
    const b = btnRefs.current[idx];
    if (!g || !b) return;
    const gr = g.getBoundingClientRect();
    const br = b.getBoundingClientRect();
    if (br.width > 0) setPill({ left: br.left - gr.left, width: br.width });
  }, [idx]);
  useEffect(() => {
    measure();
    const g = ref.current;
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (g && ro) ro.observe(g);
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [measure, options]);
  return (
    <div
      ref={ref}
      role="group"
      aria-label="Widget view"
      className="relative flex items-center p-[2px] rounded-[9px] no-drag overflow-hidden w-fit"
      style={{ background: 'var(--slider-track)' }}
    >
      {pill && (
        <div
          aria-hidden="true"
          className="absolute top-[2px] bottom-[2px] rounded-[6px] bg-[var(--slider-pill)] transition-[left,width] duration-300 ease-out"
          style={{ left: `${pill.left}px`, width: `${pill.width}px`, boxShadow: 'var(--slider-pill-shadow)' }}
        />
      )}
      {options.map((o, i) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            ref={(el) => {
              btnRefs.current[i] = el;
            }}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(o.value)}
            className={cn(
              'relative z-10 flex shrink-0 items-center justify-center gap-1.5 px-[15px] py-1 rounded-[6px] transition-colors duration-200 ease-in-out',
              active ? 'text-[var(--bone-100)]' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <span className="flex shrink-0 items-center">{o.icon}</span>
            <span className="whitespace-nowrap text-[12px] font-semibold">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

const MAINT_ICON: Record<MaintenanceCategoryId, typeof File> = {
  empty_notes: FileText,
  duplicate_notes: Copy,
  stale_notes: Clock,
  unused_assets: Image,
  old_chats: MessageSquare,
  old_tasks: Check,
};

function fmtBytes(n: number): string {
  if (!n) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function fmtWhen(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** Vault health tab: live audit, plain summary, review modal with per-category checkboxes. */
function VaultHealthPanel() {
  const [state, setState] = useState<MaintenanceState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState(false);
  const [selected, setSelected] = useState<Set<MaintenanceCategoryId>>(new Set());
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<MaintenanceRun | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const d = await vaultClient.getMaintenance();
      setState(d);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't check the vault.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!review) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) setReview(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [review, busy]);

  const audit = state?.audit;
  const categories = (audit?.categories ?? []).filter((c) => c.count > 0);
  const selectedCats = categories.filter((c) => selected.has(c.id));
  const selectedCount = selectedCats.reduce((n, c) => n + c.count, 0);
  const selectedBytes = selectedCats.reduce((n, c) => n + c.bytes, 0);

  const openReview = () => {
    if (!audit) return;
    setSelected(new Set(categories.map((c) => c.id)));
    setResult(null);
    setReview(true);
  };

  const toggle = (id: MaintenanceCategoryId) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const runTidy = async () => {
    if (!selected.size) return;
    setBusy(true);
    setError(null);
    try {
      const res = await vaultClient.runMaintenance([...selected]);
      setState({ audit: res.audit, lastRun: res.lastRun });
      setResult(res.run ?? null);
      setReview(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Tidy failed — nothing was changed.");
    } finally {
      setBusy(false);
    }
  };

  if (loading && !state) {
    return (
      <div className="flex flex-1 items-center justify-center gap-2 p-4 text-[13px] text-[var(--bone-60)]">
        <RefreshCw className="h-4 w-4 animate-spin" strokeWidth={1.75} />
        Checking the vault…
      </div>
    );
  }

  if (error && !state) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-4 text-center">
        <AlertTriangle className="h-5 w-5 text-amber-500" strokeWidth={1.75} />
        <p className="text-[12.5px] leading-snug text-[var(--bone-60)]">{error}</p>
        <button
          type="button"
          onClick={() => void load()}
          className="mt-1 inline-flex h-7 items-center gap-1.5 rounded-[8px] border border-[var(--bone-10)] px-2.5 text-[12px] font-medium text-[var(--bone-90)] hover:bg-[var(--hover-bg)]"
        >
          <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
          Try again
        </button>
      </div>
    );
  }

  if (!audit) return null;

  if (audit.healthy) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-4 bg-[var(--bone-3)] rounded-[9px] text-center min-h-[140px]">
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-500">
          <Check className="h-4.5 w-4.5" strokeWidth={2.25} />
        </span>
        <div>
          <p className="text-[15px] font-semibold text-[var(--bone-100)]">Vault is healthy</p>
          <p className="mt-1 text-[12.5px] leading-snug text-[var(--bone-60)]">
            Nothing to tidy{state?.lastRun ? ` · last tidy ${fmtWhen(state.lastRun.at)}` : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex h-7 items-center gap-1.5 rounded-[8px] border border-[var(--bone-10)] bg-[var(--bone-5)] px-2.5 text-[12px] font-medium text-[var(--bone-90)] hover:bg-[var(--bone-10)] disabled:opacity-50"
        >
          <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} strokeWidth={1.75} />
          Check now
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-1 min-h-0 flex-col gap-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[13.5px] font-semibold leading-snug text-[var(--bone-100)]">
            {audit.totalItems} item{audit.totalItems === 1 ? '' : 's'} to tidy
            {audit.totalBytes ? <span className="font-normal text-[var(--bone-60)]"> · {fmtBytes(audit.totalBytes)}</span> : null}
          </p>
          <p className="text-[11px] leading-snug text-[var(--bone-35)]">Archived, never deleted · checked {fmtWhen(audit.generatedAt)}</p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          aria-label="Check vault now"
          title="Check now"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-[var(--bone-100)] opacity-60 hover:bg-[var(--hover-bg)] hover:opacity-100 disabled:opacity-50"
        >
          <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} strokeWidth={1.75} />
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto no-scrollbar pr-0.5">
        {categories.map((c) => {
          const Icon = MAINT_ICON[c.id] ?? File;
          return (
            <div key={c.id} className="flex items-center gap-2 rounded-[8px] bg-[var(--bone-3)] px-2.5 py-1.5">
              <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--bone-60)]" strokeWidth={1.75} />
              <span className="min-w-0 flex-1 truncate text-[12.5px] text-[var(--bone-90)]">{c.label}</span>
              <span className="shrink-0 text-[12px] tabular-nums text-[var(--bone-60)]">
                {c.count}
                {c.bytes ? ` · ${fmtBytes(c.bytes)}` : ''}
              </span>
            </div>
          );
        })}
      </div>

      {result ? (
        <p className="text-[11.5px] leading-snug text-emerald-500">
          Archived {result.moved} item{result.moved === 1 ? '' : 's'} → {result.archivedTo}/
        </p>
      ) : state?.lastRun ? (
        <p className="text-[11px] leading-snug text-[var(--bone-35)]">
          Last tidy {fmtWhen(state.lastRun.at)} · {state.lastRun.moved} moved
        </p>
      ) : null}
      {error ? <p className="text-[11.5px] leading-snug text-red-500">{error}</p> : null}

      <button
        type="button"
        onClick={openReview}
        className="flex h-8 w-full shrink-0 items-center justify-center gap-1.5 rounded-[8px] bg-[var(--brand-blue)] text-[12.5px] font-medium text-white transition-[filter] hover:brightness-110"
      >
        <Archive className="h-3.5 w-3.5" strokeWidth={1.75} />
        Review &amp; tidy
      </button>

      {review
        ? createPortal(
            <div
              className="fixed inset-0 z-[600] flex items-center justify-center bg-black/45 p-4"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget && !busy) setReview(false);
              }}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Tidy vault"
                className="flex max-h-[82vh] w-full max-w-[560px] flex-col overflow-hidden rounded-[16px] border border-[var(--bone-10)] bg-[var(--color-panel)] text-[var(--bone-100)] shadow-2xl"
              >
                <div className="flex items-start justify-between gap-3 px-5 pb-3 pt-5">
                  <div>
                    <h3 className="text-[16px] font-semibold leading-tight">Tidy vault</h3>
                    <p className="mt-1 text-[12px] leading-snug text-[var(--bone-60)]">
                      Everything selected moves into{' '}
                      <span className="font-mono text-[11px]">.flowr/archive/&lt;timestamp&gt;/</span> — nothing is
                      deleted. Move the files back to undo.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReview(false)}
                    disabled={busy}
                    aria-label="Close"
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-[var(--bone-100)] opacity-60 hover:bg-[var(--hover-bg)] hover:opacity-100 disabled:opacity-50"
                  >
                    <X className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                </div>

                <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-5 pb-2">
                  {categories.map((c: MaintenanceCategory) => {
                    const Icon = MAINT_ICON[c.id] ?? File;
                    const on = selected.has(c.id);
                    return (
                      <label
                        key={c.id}
                        className={cn(
                          'block cursor-pointer rounded-[12px] border p-3 transition-colors',
                          on ? 'border-[var(--brand-blue)]/50 bg-[var(--bone-3)]' : 'border-[var(--bone-10)] hover:bg-[var(--hover-bg)]',
                        )}
                      >
                        <div className="flex items-start gap-2.5">
                          <input
                            type="checkbox"
                            checked={on}
                            onChange={() => toggle(c.id)}
                            disabled={busy}
                            className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--brand-blue)]"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--bone-60)]" strokeWidth={1.75} />
                              <span className="truncate text-[13px] font-medium">{c.label}</span>
                              <span className="ml-auto shrink-0 text-[12px] tabular-nums text-[var(--bone-60)]">
                                {c.count}
                                {c.bytes ? ` · ${fmtBytes(c.bytes)}` : ''}
                              </span>
                            </div>
                            <p className="mt-1 text-[11.5px] leading-snug text-[var(--bone-60)]">{c.description}</p>
                            {c.items.length > 0 ? (
                              <div className="mt-1.5 space-y-0.5">
                                {c.items.slice(0, 3).map((it) => (
                                  <div key={it.path} className="truncate font-mono text-[10.5px] text-[var(--bone-35)]">
                                    {it.path}
                                    {it.reason ? ` — ${it.reason}` : ''}
                                  </div>
                                ))}
                                {c.count > 3 ? (
                                  <div className="text-[10.5px] text-[var(--bone-35)]">… {c.count - 3} more</div>
                                ) : null}
                              </div>
                            ) : null}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                  {error ? <p className="text-[12px] text-red-500">{error}</p> : null}
                </div>

                <div className="flex items-center justify-between gap-3 border-t border-[var(--bone-10)] px-5 py-4">
                  <div className="flex items-center gap-2 text-[11.5px] text-[var(--bone-60)]">
                    <button
                      type="button"
                      onClick={() => setSelected(new Set(categories.map((c) => c.id)))}
                      disabled={busy}
                      className="underline-offset-2 hover:underline disabled:opacity-50"
                    >
                      Select all
                    </button>
                    <span className="text-[var(--bone-20)]">·</span>
                    <button
                      type="button"
                      onClick={() => setSelected(new Set())}
                      disabled={busy}
                      className="underline-offset-2 hover:underline disabled:opacity-50"
                    >
                      None
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setReview(false)}
                      disabled={busy}
                      className="inline-flex h-8 items-center rounded-[8px] border border-[var(--bone-10)] px-3.5 text-[12.5px] font-medium text-[var(--bone-90)] hover:bg-[var(--hover-bg)] disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => void runTidy()}
                      disabled={busy || selectedCount === 0}
                      className="inline-flex h-8 items-center gap-1.5 rounded-[8px] bg-[var(--brand-blue)] px-3.5 text-[12.5px] font-medium text-white hover:brightness-110 disabled:opacity-50"
                    >
                      <Archive className="h-3.5 w-3.5" strokeWidth={1.75} />
                      {busy ? 'Archiving…' : `Archive ${selectedCount} item${selectedCount === 1 ? '' : 's'}`}
                      {selectedBytes ? <span className="opacity-75">· {fmtBytes(selectedBytes)}</span> : null}
                    </button>
                  </div>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

function ShortcutItem({ shortcut, entities, rowSpan, onSelectEntity, onRemove, onEdit, isDragging, isDragOver, dropNonce, dragProps }: ShortcutItemProps) {
  const [showMenu, setShowMenu] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [menuPos, setMenuPos] = useState({ x: 0, y: 0 });
  const ctxPresence = usePresenceValue(showMenu ? menuPos : null);
  useEscapeClose(showMenu, () => setShowMenu(false));
  usePopupLayer(showMenu, () => setShowMenu(false));
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!showMenu) return;
    const close = () => setShowMenu(false);
    window.addEventListener('click', close);
    window.addEventListener('contextmenu', close);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('contextmenu', close);
    };
  }, [showMenu]);

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    let x = e.clientX;
    let y = e.clientY;
    if (x + 110 > window.innerWidth) {
      x = window.innerWidth - 120;
    }
    if (y + 80 > window.innerHeight) {
      y = window.innerHeight - 90;
    }
    setMenuPos({ x, y });
    setShowMenu(true);
  };

  const handleCopyLink = () => {
    navigator.clipboard.writeText(shortcut.value).then(() => {
      setCopied(true);
      setTimeout(() => {
        setCopied(false);
        setShowMenu(false);
      }, 800);
    });
  };

  let Icon = ExternalLink;
  let isInternal = shortcut.type === 'entity';
  let faviconUrl = '';
  let displaySubtitle = '';

  if (isInternal) {
    const ent = entities.find(e => e.id === shortcut.value);
    if (ent) {
      if (ent.icon) {
        Icon = getEntityIcon(ent.icon);
      } else if (ent.type === 'note') {
        Icon = File;
      } else if (ent.type === 'canvas') {
        Icon = Frame;
      } else {
        Icon = File;
      }
    } else {
      Icon = File;
    }
    displaySubtitle = 'Document';
  } else {
    try {
      const urlObj = new URL(shortcut.value);
      const hostname = urlObj.hostname;
      faviconUrl = `https://www.google.com/s2/favicons?sz=64&domain=${hostname}`;
      displaySubtitle = hostname.replace('www.', '');
    } catch (e) {
      displaySubtitle = shortcut.value;
    }
  }


  const handleDragStartWithImage = (e: React.DragEvent) => {
    const target = e.currentTarget as HTMLElement;
    const clone = target.cloneNode(true) as HTMLElement;
    const rect = target.getBoundingClientRect();
    clone.style.cssText = [
      `width:${rect.width}px`,
      `height:${rect.height}px`,
      'position:fixed',
      'top:-9999px',
      'left:-9999px',
      'border-radius:10px',
      'overflow:hidden',
      'pointer-events:none',
    ].join(';');
    document.body.appendChild(clone);
    e.dataTransfer.setDragImage(clone, rect.width / 2, rect.height / 2);
    requestAnimationFrame(() => document.body.removeChild(clone));
    dragProps.onDragStart?.(e);
  };

  return (
    <div
      className="relative group/shortcut h-full rounded-[16px] overflow-hidden cursor-grab"
      style={{ gridRow: `span ${rowSpan}` }}
      {...dragProps}
      onDragStart={handleDragStartWithImage}
    >
      {isDragging ? (
        <div className="w-full h-full rounded-[16px] border border-dashed border-[var(--bone-10)] bg-transparent opacity-[0.08]" />
      ) : (
        <button
          key={dropNonce > 0 ? `drop-${dropNonce}` : shortcut.id}
          onClick={() => {
            if (isInternal) {
              onSelectEntity(shortcut.value);
            } else {
              window.open(shortcut.value, '_blank');
            }
          }}
          onContextMenu={handleContextMenu}
          className={cn(
            "w-full h-full flex flex-col items-start p-3 rounded-[16px] border text-left cursor-[inherit] group/item transition-colors duration-200 ease-in-out relative",
            isDragOver
              ? "bg-[var(--app-dark)] border-[var(--bone-30)]"
              : "bg-[var(--bone-5)] border-[var(--bone-10)] hover:bg-[var(--hover-bg)] hover:border-[var(--bone-15)]",
            dropNonce > 0 && "shortcut-drop-settle"
          )}
        >
          <div className="absolute top-3 right-3 text-[var(--bone-30)] opacity-0 group-hover/item:opacity-100 transition-opacity duration-200 ease-in-out">
          {isInternal ? (
            <ChevronRight strokeWidth={2} className="w-4 h-4" />
          ) : (
            <ExternalLink strokeWidth={2} className="w-4 h-4" />
          )}
        </div>

        <div className="opacity-40 group-hover/item:opacity-100 transition-opacity duration-200 ease-in-out text-[var(--bone-100)]">
          {!isInternal && faviconUrl && !imgError ? (
            <img
              src={faviconUrl}
              alt=""
              className="w-5 h-6 object-contain rounded-sm"
              onError={() => setImgError(true)}
            />
          ) : (
            <Icon strokeWidth={2} className="w-5 h-6" />
          )}
        </div>

        <div className="min-w-0 w-full mt-2">
          <div className="text-[13.5px] font-semibold leading-tight truncate text-[var(--bone-100)]">
            {shortcut.label}
          </div>
          <div className="text-[11px] text-[var(--bone-30)] truncate mt-0.5">
            {displaySubtitle}
          </div>
        </div>
      </button>
    )}

      {ctxPresence.mounted && ctxPresence.value && createPortal(
        <div
          onClick={(e) => e.stopPropagation()}
          data-popup-state={ctxPresence.state}
          data-popup-motion="down-left"
          className="fixed z-[500] flowr-menu pointer-events-auto min-w-[100px]"
          style={{
            left: `${ctxPresence.value.x}px`,
            top: `${ctxPresence.value.y}px`
          }}
        >
          {!isInternal && (
            <button
              onClick={(e) => { e.stopPropagation(); handleCopyLink(); }}
              className="popup-item"
            >
              {copied ? <Check className="w-4 h-4" /> : <Link2 className="w-4 h-4" />}
              <span>{copied ? 'Copied' : 'Copy link'}</span>
            </button>
          )}
          <button
            onClick={() => { onEdit(shortcut); setShowMenu(false); }}
            className="popup-item"
          >
            <Edit2 className="w-4 h-4" />
            <span>Edit</span>
          </button>
          <button
            onClick={() => { onRemove(shortcut.id); setShowMenu(false); }}
            className="popup-item-danger"
          >
            <Trash2 className="w-4 h-4" />
            <span>Delete</span>
          </button>
        </div>,
        document.body
      )}
    </div>
  );
}