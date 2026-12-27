'use client';

import React, { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Tooltip } from '@/components/layout/Tooltip';
import { useEscapeClose, usePopupLayer } from '@/components/ui/menu';
import { cn } from '@/lib/utils';

/**
 * Shared canvas chrome primitives. Styled and behaved like the notes editor toolbar
 * (`components/editor/solid/EditorToolbar.tsx`):
 *  - bar: `h-11 rounded-[14px] border border-bone-12 bg-[#242423] px-1.5 shadow` + the
 *    `flowr-editor-toolbar` appear animation
 *  - tool button: 32px tile, muted icon, `hover-bg` hover, active = tone-blue-soft + brand blue
 *  - divider: 1×20px bone-12 line with mx-1
 *  - popup menu: full-screen backdrop + `flowr-menu` with `data-popup-state="open"` and
 *    `data-popup-motion` (drops under the trigger, flips up when there is no room).
 */

/** Bar recipe shared by the bottom pill, the contextual selection bar and the text toolbar. */
export const CANVAS_BAR_CLASS =
  'flex h-11 items-center gap-0.5 rounded-[14px] border border-[var(--bone-12)] bg-[#242423] px-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.35)]';

interface ChromeButtonProps {
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  ariaPressed?: boolean;
  ariaHasPopup?: boolean;
  ariaExpanded?: boolean;
  className?: string;
  children: ReactNode;
}

/** 32px tool tile, same recipe as the notes toolbar's ToolButton (active = soft blue + brand blue). */
export function ChromeButton({
  label, onClick, active = false, disabled = false,
  ariaPressed, ariaHasPopup, ariaExpanded, className, children,
}: ChromeButtonProps) {
  return (
    <Tooltip content={label} position="top" delay={300} ignoreSuppression>
      <button
        type="button"
        aria-label={label}
        aria-pressed={ariaPressed}
        aria-haspopup={ariaHasPopup ? 'menu' : undefined}
        aria-expanded={ariaHasPopup ? ariaExpanded : undefined}
        disabled={disabled}
        onClick={onClick}
        className={cn(
          'flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] cursor-pointer transition-colors duration-100',
          active
            ? 'bg-[var(--tone-blue-soft)] text-[var(--brand-blue)] hover:bg-[var(--tone-blue-soft)] hover:text-[var(--brand-blue)]'
            : 'text-[var(--bone-70)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]',
          disabled && 'cursor-default opacity-35 hover:bg-transparent hover:text-[var(--bone-70)]',
          className,
        )}
      >
        {children}
      </button>
    </Tooltip>
  );
}

interface AnchoredPopoverProps {
  anchor: HTMLElement | null;
  open: boolean;
  onClose: () => void;
  label: string;
  align?: 'start' | 'center' | 'end';
  children: ReactNode;
}

/**
 * Fixed-position popover anchored to its trigger, same behaviour as the notes toolbar's
 * FloatingMenu: a transparent full-screen backdrop closes it on mousedown, the menu opens
 * 6px BELOW the trigger (dropping in with `flowr-menu`'s data-popup animation) and flips
 * above when there is no room below. Escape / one-popup-at-a-time come from the shared
 * popup layer.
 */
export function AnchoredPopover({ anchor, open, onClose, label, align = 'center', children }: AnchoredPopoverProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [flipped, setFlipped] = useState(false);
  usePopupLayer(open, onClose);
  useEscapeClose(open, onClose);

  useLayoutEffect(() => {
    if (!open || !anchor) {
      setPos(null);
      setFlipped(false);
      return;
    }
    const el = ref.current;
    const w = el?.offsetWidth ?? 200;
    const h = el?.offsetHeight ?? 120;
    const r = anchor.getBoundingClientRect();
    let left = align === 'start' ? r.left : align === 'end' ? r.right - w : r.left + r.width / 2 - w / 2;
    left = Math.max(8, Math.min(window.innerWidth - w - 8, left));
    let top = r.bottom + 6;
    let flip = false;
    if (top + h > window.innerHeight - 8) {
      top = Math.max(8, r.top - h - 6);
      flip = true;
    }
    setFlipped(flip);
    setPos({ left, top });
  }, [open, anchor, align]);

  if (!open || typeof document === 'undefined') return null;
  return createPortal(
    <>
      {/* Notes-style backdrop: a click anywhere outside closes the popup (and is consumed). */}
      <div
        className="fixed inset-0 z-[5590]"
        onMouseDown={(e) => { e.preventDefault(); onClose(); }}
      />
      <div
        ref={ref}
        role="menu"
        aria-label={label}
        className="flowr-menu fixed z-[5600] overflow-hidden"
        data-popup-state="open"
        data-popup-motion={flipped ? 'up-left' : 'down-left'}
        style={{
          left: pos?.left ?? -9999,
          top: pos?.top ?? -9999,
          visibility: pos ? 'visible' : 'hidden',
        }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </>,
    document.body,
  );
}

/**
 * Fixed layer on <body> for chrome that must paint above the floating panels (layers /
 * style panel). The canvas chrome lives inside a transformed subtree, so a z-index there
 * cannot beat the sibling panels — the contextual bar and its popovers portal to <body>.
 */
export function ScreenLayer({ left, top, placement, children }: {
  left: number; top: number; placement: 'above' | 'below'; children: ReactNode;
}) {
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      className="fixed"
      style={{
        left,
        top,
        zIndex: 5600,
        transform: placement === 'above' ? 'translate(-50%, -100%)' : 'translate(-50%, 0)',
      }}
    >
      {children}
    </div>,
    document.body,
  );
}

/** Small hyperlink editor for a text block (Ctrl+K), rendered inside a ScreenLayer. */
export function LinkEditPopover({ initial, onSave, onClose }: {
  initial: string;
  onSave: (value: string) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState(initial);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { inputRef.current?.focus(); inputRef.current?.select(); }, []);
  useEscapeClose(true, onClose);
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest?.('[data-link-popover]')) onClose();
    };
    document.addEventListener('mousedown', onDown, true);
    return () => document.removeEventListener('mousedown', onDown, true);
  }, [onClose]);
  return (
    <div
      data-link-popover
      data-popup-state="open"
      data-popup-motion="up"
      className="flowr-menu flex items-center gap-1.5 p-1.5"
    >
      <input
        ref={inputRef}
        type="text"
        value={value}
        aria-label="Link URL"
        placeholder="https://…"
        onChange={e => setValue(e.target.value)}
        onKeyDown={e => {
          e.stopPropagation();
          if (e.key === 'Enter') onSave(value);
          if (e.key === 'Escape') onClose();
        }}
        className="h-8 w-[220px] rounded-[8px] border border-[var(--bone-12)] bg-[var(--sys-color)] px-2 text-[12.5px] text-[var(--bone-90)] outline-none focus:border-[var(--brand-blue)]"
      />
      <button
        type="button"
        aria-label="Save link"
        onClick={() => onSave(value)}
        className="flex h-8 items-center rounded-[8px] px-2.5 text-[12.5px] font-medium text-[var(--bone-90)] cursor-pointer transition-colors duration-100 hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
      >
        Save
      </button>
    </div>
  );
}

/** Thin vertical separator between chrome button groups (notes toolbar divider). */
export function ChromeDivider() {
  return <div className="mx-1 h-5 w-px shrink-0 bg-[var(--bone-12)]" />;
}
