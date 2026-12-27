'use client';

import React, { useEffect, useRef } from 'react';
import { Search, X, ChevronUp, ChevronDown } from 'lucide-react';

interface Props {
  query: string;
  onQueryChange: (q: string) => void;
  count: number;
  /** Zero-based index of the current match, -1 when there is none. */
  index: number;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
}

/** Find-in-canvas bar (Ctrl+F, whiteboard S7): top-centre pill with match counter + prev/next. */
export function CanvasFindBar({ query, onQueryChange, count, index, onPrev, onNext, onClose }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);
  return (
    <div
      data-canvas-find
      className="flex items-center gap-1 rounded-[11px] border border-[var(--bone-12)] bg-panel p-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.28)]"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <Search className="ml-1 w-3.5 h-3.5 text-[var(--bone-50)]" />
      <input
        ref={inputRef}
        aria-label="Find in canvas"
        placeholder="Find in canvas…"
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            e.preventDefault();
            if (e.shiftKey) onPrev(); else onNext();
          }
          if (e.key === 'Escape') {
            e.stopPropagation();
            onClose();
          }
        }}
        className="h-7 w-[190px] rounded-[8px] border border-transparent bg-[var(--sys-color)] px-2 text-[12px] text-[var(--bone-100)] outline-none focus:border-[var(--brand-blue)]"
      />
      <span className="min-w-[44px] text-center text-[11px] tabular-nums text-[var(--bone-60)]" aria-live="polite">
        {query.trim() ? (count > 0 ? `${index + 1} / ${count}` : '0 / 0') : ''}
      </span>
      <FindBtn label="Previous match" onClick={onPrev}><ChevronUp className="w-3.5 h-3.5" /></FindBtn>
      <FindBtn label="Next match" onClick={onNext}><ChevronDown className="w-3.5 h-3.5" /></FindBtn>
      <FindBtn label="Close find" onClick={onClose}><X className="w-3.5 h-3.5" /></FindBtn>
    </div>
  );
}

function FindBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="flex h-6 w-6 items-center justify-center rounded-[6px] text-[var(--bone-60)] hover:text-[var(--bone-100)] hover:bg-[var(--hover-bg)] cursor-pointer"
    >
      {children}
    </button>
  );
}
