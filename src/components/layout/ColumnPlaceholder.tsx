"use client";

import { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Search, FileText, Frame, Globe, Terminal, MousePointerClick, ArrowUp, CornerLeftDown } from 'lucide-react';
import { useStore, generateId } from '@/data/store';
import { useChatStore } from '@/data/chatStore';
import { getEntityIcon } from '@/data/icons';
import { stripHtml, cn } from '@/lib/utils';
import { createEmptyInteractivePage } from '@/data/interactivePages';
import { Tooltip } from './Tooltip';
import { ScrollFade } from '@/components/ui/ScrollFade';
import { useAnchoredPopup } from '@/lib/ui/useAnchoredPopup';

interface ColumnPlaceholderProps {
  column: 'left' | 'right';
  onOpenEntity: (entityId: string) => void;
}

/** Per-action accent colours for the launcher icon chips. */
const COLOR = {
  note: '#7ea6ff',
  canvas: '#b18cff',
  interactive: '#ffc46b',
  browser: '#64c9f5',
  terminal: '#6fe3a8',
} as const;

function ActionButton({
  icon: Icon,
  label,
  color,
  onClick,
  disabled,
  span,
}: {
  icon: typeof FileText;
  label: string;
  color: string;
  onClick?: () => void;
  disabled?: boolean;
  span?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      title={disabled ? 'Soon' : undefined}
      className={cn(
        'flex h-11 items-center gap-2 rounded-[10px] border border-[var(--bone-10)] bg-[var(--bone-3)] p-2 text-left text-[13px] font-medium tracking-wide transition-colors',
        disabled
          ? 'cursor-default opacity-45'
          : 'text-[var(--bone-90)] hover:border-[var(--bone-30)] hover:bg-[var(--bone-6)]',
        span && 'col-span-2',
      )}
    >
      <span
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px]"
        style={{ backgroundColor: `color-mix(in srgb, ${color} 18%, transparent)`, color }}
      >
        <Icon strokeWidth={2} className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {disabled ? (
        <span className="pr-1 text-[11px] text-[var(--bone-35)]">Soon</span>
      ) : null}
    </button>
  );
}

export function ColumnPlaceholder({ onOpenEntity }: ColumnPlaceholderProps) {
  const entities = useStore((s) => s.entities);
  const recentEntityIds = useStore((s) => s.recentEntityIds);
  const addEntity = useStore((s) => s.addEntity);
  const [query, setQuery] = useState('');
  const [askMode, setAskMode] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const rowsRef = useRef<HTMLDivElement>(null);

  const pages = entities.filter((e) => e.type === 'note' || e.type === 'canvas' || e.type === 'page');
  const q = query.trim();
  const matches = q
    ? pages
        .filter((e) => stripHtml(e.title || '').toLowerCase().includes(q.toLowerCase()))
        .sort((a, b) => (b.lastModified || 0) - (a.lastModified || 0))
        .slice(0, 6)
    : [];

  // Keep the highlight on the top match for every new query.
  useEffect(() => {
    setActiveIdx(0);
  }, [q]);

  // Scroll the highlighted row into view when arrowing through a long list.
  useEffect(() => {
    const el = rowsRef.current?.querySelector<HTMLElement>(`[data-match-idx="${activeIdx}"]`);
    if (el) el.scrollIntoView({ block: 'nearest' });
  }, [activeIdx, q]);

  // Ask mode: toggled by the Ask chip, or auto-engaged when the query matches no page.
  const askActive = askMode || (q.length > 0 && matches.length === 0);
  // With a non-empty query and ask active the control becomes the blue send button.
  const showSend = askActive && q.length > 0;
  // Match popup under the input only while searching normally (ask off).
  const showPopup = !askActive && q.length > 0 && matches.length > 0;
  // The page-match dropdown is portaled to document.body (the launcher scrolls, and the split
  // column clips overflow), so it floats over the column and flips above the input near the bottom.
  const inputWrapRef = useRef<HTMLDivElement>(null);
  const matchesPopup = useAnchoredPopup({
    open: showPopup,
    anchor: inputWrapRef,
    matchAnchorWidth: true,
    height: 320,
    prefer: 'below',
    align: 'start',
    gap: 6,
  });

  const recentEntities = recentEntityIds
    .map((id) => entities.find((e) => e.id === id))
    .filter((e): e is NonNullable<typeof e> => !!e && (e.type === 'note' || e.type === 'canvas' || e.type === 'page'))
    .slice(0, 4);

  const handleNewInteractive = async () => {
    const id = await createEmptyInteractivePage();
    if (id) onOpenEntity(id);
  };

  const handleNewEntity = (type: 'note' | 'canvas') => {
    const newId = generateId();
    addEntity({
      id: newId,
      title: `Untitled ${type === 'note' ? 'Note' : 'Design page'}`,
      type,
      parentId: null,
      lastModified: Date.now(),
    });
    onOpenEntity(newId);
  };

  const askAI = (text: string) => {
    const st = useStore.getState();
    useChatStore.getState().newChat();
    if (st.splitViewActive) st.exitSplitView();
    useStore.getState().setActiveEntityId('chat');
    void useChatStore.getState().send(text);
  };

  const submit = () => {
    if (!q) return;
    if (showSend) {
      askAI(q);
      return;
    }
    const target = matches[Math.min(activeIdx, matches.length - 1)] ?? matches[0];
    if (target) {
      onOpenEntity(target.id);
      setQuery('');
    }
  };

  const iconFor = (entity: (typeof entities)[number]) =>
    entity.icon ? getEntityIcon(entity.icon) : entity.type === 'canvas' ? Frame : FileText;

  const rowCls =
    'group flex w-full items-center gap-2.5 rounded-[8px] px-2 py-2 text-left text-[13px] text-[var(--bone-60)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-90)]';
  const labelCls = 'px-2 pb-1 pt-1 text-[11.5px] font-medium text-[var(--bone-35)]';

  return (
    <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto bg-[var(--app-background)] p-8">
      <div className="flex w-full max-w-[420px] flex-col gap-5">
        {/* Command input: search pages, or ask (morphing Ask chip → blue send) */}
        <div className="flex flex-col gap-1.5">
          <div ref={inputWrapRef} className="relative">
            <div className="flex h-11 items-center gap-2.5 rounded-[12px] border border-[var(--bone-10)] bg-[var(--bone-3)] pl-3.5 pr-1.5 transition-colors focus-within:border-[var(--bone-30)]">
              <Search strokeWidth={2} className="h-4 w-4 shrink-0 text-[var(--bone-35)]" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') submit();
                  if (e.key === 'ArrowDown' && showPopup) {
                    e.preventDefault();
                    setActiveIdx((i) => Math.min(matches.length - 1, i + 1));
                  }
                  if (e.key === 'ArrowUp' && showPopup) {
                    e.preventDefault();
                    setActiveIdx((i) => Math.max(0, i - 1));
                  }
                  if (e.key === 'Escape') {
                    setQuery('');
                    setAskMode(false);
                    inputRef.current?.blur();
                  }
                }}
                placeholder={askMode ? 'Ask Flowr anything…' : 'Search pages or ask Flowr…'}
                aria-label="Search pages or ask Flowr"
                className="min-w-0 flex-1 bg-transparent pt-[1.5px] text-[13.5px] text-[var(--bone-100)] outline-none placeholder:text-[var(--bone-35)]"
              />
              {showSend ? (
                <Tooltip content="Send" delay={400}>
                  <button
                    type="button"
                    aria-label="Send message"
                    onClick={() => askAI(q)}
                    className="btn-pop flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-[var(--brand-blue)] text-white hover:brightness-110"
                  >
                    <ArrowUp className="h-4 w-4" strokeWidth={2.4} />
                  </button>
                </Tooltip>
              ) : (
                <Tooltip content="Ask Flowr">
                <button
                  type="button"
                  aria-pressed={askActive}
                  aria-label="Toggle Ask"
                  onClick={() => setAskMode((v) => !v)}
                  className={cn(
                    'flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] transition-colors',
                    askActive
                      ? 'bg-[color-mix(in_srgb,var(--brand-blue)_22%,transparent)] text-[var(--brand-blue)]'
                      : 'text-[var(--bone-60)] hover:bg-[var(--bone-6)] hover:text-[var(--bone-100)]',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className="block h-[17px] w-[17px] bg-current"
                    style={{
                      WebkitMaskImage: "url('/Main brand icons/Ai star.svg')",
                      WebkitMaskSize: 'contain',
                      WebkitMaskRepeat: 'no-repeat',
                      WebkitMaskPosition: 'center',
                      maskImage: "url('/Main brand icons/Ai star.svg')",
                      maskSize: 'contain',
                      maskRepeat: 'no-repeat',
                      maskPosition: 'center',
                    }}
                  />
                </button>
                </Tooltip>
              )}
            </div>
            {/* Page matches popup — same width as the input, portaled so the column can't clip it */}
            {showPopup && typeof document !== 'undefined' ? createPortal(
              <div
                ref={matchesPopup.ref}
                data-flowr-popup="launcher-matches"
                role="listbox"
                aria-label="Matching pages"
                data-popup-state="open"
                data-popup-motion={matchesPopup.side === 'above' ? 'up' : 'drop'}
                className="flowr-menu fixed z-[300] overflow-hidden rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-card)] p-1.5 shadow-[0_16px_48px_rgba(0,0,0,0.45)]"
                style={matchesPopup.style}
              >
                <ScrollFade innerRef={rowsRef} className="flex max-h-[min(50vh,320px)] flex-col gap-0.5 overflow-y-auto scrollbar-thin">
                  {matches.map((entity, idx) => {
                    const Icon = iconFor(entity);
                    return (
                      <button
                        key={entity.id}
                        type="button"
                        data-match-idx={idx}
                        data-active={idx === activeIdx ? 'true' : undefined}
                        onMouseEnter={() => setActiveIdx(idx)}
                        onClick={() => {
                          onOpenEntity(entity.id);
                          setQuery('');
                        }}
                        className={cn(
                          'flex w-full items-center gap-2.5 rounded-[8px] px-2.5 py-2 text-left text-[13px] transition-colors',
                          idx === activeIdx
                            ? 'bg-[var(--hover-bg)] text-[var(--bone-100)]'
                            : 'text-[var(--bone-90)] hover:bg-[var(--hover-bg)]',
                        )}
                      >
                        <Icon strokeWidth={2} className="h-4 w-4 shrink-0 opacity-60" />
                        <span className="min-w-0 flex-1 truncate">{stripHtml(entity.title || 'Untitled')}</span>
                      </button>
                    );
                  })}
                </ScrollFade>
              </div>,
              document.body,
            ) : null}
          </div>
          {showSend ? (
            <p className="px-2 text-[11.5px] text-[var(--bone-35)]">↵ Ask Flowr — opens chat</p>
          ) : null}
        </div>

        {/* Action grid — 2 columns, coloured icons */}
        <div className="grid grid-cols-2 gap-2">
          <ActionButton icon={FileText} label="New note" color={COLOR.note} onClick={() => handleNewEntity('note')} />
          <ActionButton icon={Frame} label="New design page" color={COLOR.canvas} onClick={() => handleNewEntity('canvas')} />
          <ActionButton icon={MousePointerClick} label="Interactive" color={COLOR.interactive} onClick={() => void handleNewInteractive()} />
          <ActionButton icon={Globe} label="Browser" color={COLOR.browser} onClick={() => onOpenEntity('browser')} />
          <ActionButton icon={Terminal} label="Terminal" color={COLOR.terminal} disabled span />
        </div>

        {/* Recent — quiet full-width rows */}
        {recentEntities.length > 0 ? (
          <div className="flex flex-col">
            <div className={labelCls}>Recent</div>
            {recentEntities.map((entity) => {
              const Icon = iconFor(entity);
              return (
                <button key={entity.id} type="button" onClick={() => onOpenEntity(entity.id)} className={rowCls}>
                  <Icon strokeWidth={2} className="h-4 w-4 shrink-0 opacity-60" />
                  <span className="min-w-0 flex-1 truncate">{stripHtml(entity.title || 'Untitled')}</span>
                </button>
              );
            })}
          </div>
        ) : null}

        {/* Drop hint */}
        <p className="flex items-center gap-1.5 px-1 text-[11.5px] text-[var(--bone-30)]">
          <CornerLeftDown strokeWidth={2} className="h-3.5 w-3.5 shrink-0" />
          or drag a page or file in from the sidebar
        </p>
      </div>
    </div>
  );
}

export default ColumnPlaceholder;
