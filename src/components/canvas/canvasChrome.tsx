'use client';

import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Tooltip } from '@/components/layout/Tooltip';
import { useEscapeClose, usePopupLayer } from '@/components/ui/menu';
import { cn } from '@/lib/utils';

/**
 * Shared canvas chrome primitives (whiteboard S2): one button recipe for every chrome
 * icon tile, and a portal popover that anchors above its trigger (canvas chrome sits
 * inside scaled/clipped containers, so popovers must portal to <body> with fixed coords).
 */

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

/** Square chrome icon tile. Active = blue-tinted tile (brand blue hairline + soft blue fill). */
export function ChromeButton({
  label, onClick, active = false, disabled = false,
  ariaPressed, ariaHasPopup, ariaExpanded, className, children,
}: ChromeButtonProps) {
  return (
    <Tooltip content={label} position="top" delay={300}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={ariaPressed}
        aria-haspopup={ariaHasPopup ? 'menu' : undefined}
        aria-expanded={ariaHasPopup ? ariaExpanded : undefined}
        disabled={disabled}
        onClick={onClick}
        className={cn(
          'group flex h-[30px] w-[30px] items-center justify-center rounded-[8px] border cursor-pointer',
          'transition-[background-color,border-color,color,opacity] duration-150 ease-in-out',
          active
            ? 'border-[var(--brand-blue)] bg-[var(--tone-blue-soft)] text-[var(--bone-100)]'
            : 'border-transparent bg-transparent text-[var(--bone-60)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]',
          disabled && 'opacity-30 cursor-not-allowed hover:bg-transparent hover:text-[var(--bone-60)]',
          className,
        )}
      >
        <span className={active ? '' : 'opacity-60 group-hover:opacity-100'}>{children}</span>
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
 * Fixed-position popover anchored above its trigger (flips below when there is no room
 * above). Closes on outside mousedown and Escape; joins the global one-popup-at-a-time
 * layer so it cannot stack with other Flowr popups.
 */
export function AnchoredPopover({ anchor, open, onClose, label, align = 'center', children }: AnchoredPopoverProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  usePopupLayer(open, onClose);
  useEscapeClose(open, onClose);

  useEffect(() => {
    if (!open || !anchor) {
      setPos(null);
      return;
    }
    const place = () => {
      const r = anchor.getBoundingClientRect();
      const el = ref.current;
      const w = el?.offsetWidth ?? 200;
      const h = el?.offsetHeight ?? 120;
      let left = align === 'start' ? r.left : align === 'end' ? r.right - w : r.left + r.width / 2 - w / 2;
      left = Math.max(8, Math.min(window.innerWidth - w - 8, left));
      const above = r.top - h - 8;
      const top = above >= 8 ? above : Math.min(window.innerHeight - h - 8, r.bottom + 8);
      setPos({ left, top });
    };
    place();
    // Second pass after the menu content has been laid out (its height is 0 on the first frame).
    const raf = requestAnimationFrame(place);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, anchor, align]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (ref.current?.contains(target)) return;
      if (anchor?.contains(target)) return; // trigger toggles itself
      onClose();
    };
    document.addEventListener('mousedown', onDown, true);
    return () => document.removeEventListener('mousedown', onDown, true);
  }, [open, anchor, onClose]);

  if (!open || typeof document === 'undefined') return null;
  return createPortal(
    <div
      ref={ref}
      className="fixed z-[5600]"
      style={{
        left: pos?.left ?? -9999,
        top: pos?.top ?? -9999,
        visibility: pos ? 'visible' : 'hidden',
      }}
    >
      <div className="flowr-menu" role="menu" aria-label={label}>
        {children}
      </div>
    </div>,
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

/** Small hyperlink editor for a text block (Ctrl+K, S5), rendered inside a ScreenLayer. */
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
    <div data-link-popover className="flex items-center gap-1.5 rounded-[11px] border border-[var(--bone-12)] bg-panel p-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.28)]">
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
        className="h-7 w-[220px] rounded-[8px] border border-transparent bg-[var(--sys-color)] px-2 text-[12px] text-[var(--bone-100)] outline-none focus:border-[var(--brand-blue)]"
      />
      <button
        type="button"
        aria-label="Save link"
        onClick={() => onSave(value)}
        className="flex h-7 items-center rounded-[8px] border border-[var(--bone-12)] bg-[var(--bone-6)] px-2.5 text-[11px] font-medium text-[var(--bone-100)] cursor-pointer hover:border-[var(--brand-blue)] hover:bg-[var(--tone-blue-soft)]"
      >
        Save
      </button>
    </div>
  );
}

/** Thin vertical separator between chrome button groups. */
export function ChromeDivider() {
  return <div className="mx-[3px] h-[18px] w-px bg-[var(--bone-12)]" />;
}
