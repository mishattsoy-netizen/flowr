"use client";

import { useState, useRef } from 'react';
import { Search, FileText, Frame, Globe, Terminal, MousePointerClick, Sparkles, CornerLeftDown } from 'lucide-react';
import { useStore, generateId } from '@/data/store';
import { useChatStore } from '@/data/chatStore';
import { getEntityIcon } from '@/data/icons';
import { stripHtml, cn } from '@/lib/utils';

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
        'flex h-11 items-center gap-2.5 rounded-[10px] border border-[var(--bone-10)] bg-[var(--bone-3)] px-2.5 text-left text-[13px] font-medium tracking-wide transition-colors',
        disabled
          ? 'cursor-default opacity-45'
          : 'text-[var(--bone-90)] hover:border-[var(--bone-30)] hover:bg-[var(--bone-6)]',
        span && 'col-span-2',
      )}
    >
      <span
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px]"
        style={{ backgroundColor: `color-mix(in srgb, ${color} 18%, transparent)`, color }}
      >
        <Icon strokeWidth={2} className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {disabled ? (
        <span className="pr-1 text-[10px] uppercase tracking-[0.08em] text-[var(--bone-35)]">Soon</span>
      ) : null}
    </button>
  );
}

export function ColumnPlaceholder({ onOpenEntity }: ColumnPlaceholderProps) {
  const entities = useStore((s) => s.entities);
  const recentEntityIds = useStore((s) => s.recentEntityIds);
  const addEntity = useStore((s) => s.addEntity);
  const [query, setQuery] = useState('');
  const [aiForced, setAiForced] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const pages = entities.filter((e) => e.type === 'note' || e.type === 'canvas');
  const q = query.trim();
  const matches = q
    ? pages
        .filter((e) => stripHtml(e.title || '').toLowerCase().includes(q.toLowerCase()))
        .sort((a, b) => (b.lastModified || 0) - (a.lastModified || 0))
        .slice(0, 6)
    : [];
  // AI mode: forced by the chip, or auto-engaged when the query matches no page.
  const aiActive = aiForced || (q.length > 0 && matches.length === 0);

  const recentEntities = recentEntityIds
    .map((id) => entities.find((e) => e.id === id))
    .filter((e): e is NonNullable<typeof e> => !!e && (e.type === 'note' || e.type === 'canvas'))
    .slice(0, 4);

  const handleNewEntity = (type: 'note' | 'canvas') => {
    const newId = generateId();
    addEntity({
      id: newId,
      title: `Untitled ${type === 'note' ? 'Note' : 'Canvas'}`,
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
    if (aiActive) {
      askAI(q);
      return;
    }
    if (matches[0]) onOpenEntity(matches[0].id);
  };

  const iconFor = (entity: (typeof entities)[number]) =>
    entity.icon ? getEntityIcon(entity.icon) : entity.type === 'canvas' ? Frame : FileText;

  const rowCls =
    'group flex w-full items-center gap-2.5 rounded-[8px] px-2 py-2 text-left text-[13px] text-[var(--bone-60)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-90)]';
  const labelCls = 'px-2 pb-1 pt-1 text-[10.5px] font-medium uppercase tracking-[0.08em] text-[var(--bone-35)]';

  return (
    <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto bg-[var(--app-background)] p-8">
      <div className="flex w-full max-w-[420px] flex-col gap-5">
        {/* Command / search / AI input */}
        <div className="flex flex-col gap-1.5">
          <div className="flex h-11 items-center gap-2.5 rounded-[12px] border border-[var(--bone-10)] bg-[var(--bone-3)] pl-3.5 pr-1.5 transition-colors focus-within:border-[var(--bone-30)]">
            <Search strokeWidth={2} className="h-4 w-4 shrink-0 text-[var(--bone-35)]" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (aiForced && e.target.value.trim() === '') setAiForced(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submit();
                if (e.key === 'Escape') {
                  setQuery('');
                  setAiForced(false);
                  inputRef.current?.blur();
                }
              }}
              placeholder={aiForced ? 'Ask Flowr anything…' : 'Search pages or ask AI…'}
              aria-label="Search pages or ask AI"
              className="min-w-0 flex-1 bg-transparent text-[13.5px] text-[var(--bone-100)] outline-none placeholder:text-[var(--bone-35)]"
            />
            <button
              type="button"
              aria-pressed={aiActive}
              aria-label="Toggle AI"
              onClick={() => setAiForced((v) => !v)}
              className={cn(
                'flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[11.5px] font-medium tracking-wide transition-colors',
                aiActive
                  ? 'bg-[color-mix(in_srgb,var(--brand-blue)_22%,transparent)] text-[var(--brand-blue)]'
                  : 'text-[var(--bone-35)] hover:bg-[var(--bone-6)] hover:text-[var(--bone-70)]',
              )}
            >
              <Sparkles strokeWidth={2} className="h-3.5 w-3.5" />
              AI
            </button>
          </div>
          {aiActive && q ? (
            <p className="px-2 text-[11.5px] text-[var(--bone-35)]">
              ↵ Ask Flowr “{q.length > 42 ? `${q.slice(0, 42)}…` : q}” — opens chat
            </p>
          ) : null}
        </div>

        {/* Action grid — 2 columns, coloured icons */}
        <div className="grid grid-cols-2 gap-2">
          <ActionButton icon={FileText} label="New note" color={COLOR.note} onClick={() => handleNewEntity('note')} />
          <ActionButton icon={Frame} label="New canvas" color={COLOR.canvas} onClick={() => handleNewEntity('canvas')} />
          <ActionButton icon={MousePointerClick} label="Interactive" color={COLOR.interactive} disabled />
          <ActionButton icon={Globe} label="Browser" color={COLOR.browser} disabled />
          <ActionButton icon={Terminal} label="Terminal" color={COLOR.terminal} disabled span />
        </div>

        {/* Pages / Recent — quiet full-width rows */}
        {q && !aiActive && matches.length > 0 ? (
          <div className="flex flex-col">
            <div className={labelCls}>Pages</div>
            {matches.map((entity) => {
              const Icon = iconFor(entity);
              return (
                <button
                  key={entity.id}
                  type="button"
                  onClick={() => {
                    onOpenEntity(entity.id);
                    setQuery('');
                  }}
                  className={rowCls}
                >
                  <Icon strokeWidth={2} className="h-4 w-4 shrink-0 opacity-60" />
                  <span className="min-w-0 flex-1 truncate">{stripHtml(entity.title || 'Untitled')}</span>
                </button>
              );
            })}
          </div>
        ) : recentEntities.length > 0 ? (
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
