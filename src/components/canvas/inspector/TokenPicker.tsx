'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  COLOR_TOKENS_BY_GROUP,
  SHADOW_TOKENS,
  colorToken,
  shadowTokenCss,
} from '@/lib/canvas/tokenBindings';

/**
 * TokenPicker (S4) — bind a paint to a design-system token instead of a raw value.
 * Used by the Inspector for Fill (fillToken), Stroke (strokeToken), Text colour (textToken) and
 * Shadow (shadowToken). Picking a token wins over the raw colour; "Raw value" detaches it.
 */
export type TokenPickerKind = 'fill' | 'stroke' | 'text' | 'shadow';

interface TokenPickerProps {
  kind: TokenPickerKind;
  value?: string;
  onPick: (token: string | undefined) => void;
  className?: string;
}

const MENU_WIDTH = 232;

export function TokenPicker({ kind, value, onPick, className }: TokenPickerProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const isShadow = kind === 'shadow';
  const swatch = isShadow
    ? (value === 'none' ? undefined : shadowTokenCss(value) ? 'shadow' : undefined)
    : colorToken(value);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (menuRef.current?.contains(t) || btnRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const r = btnRef.current?.getBoundingClientRect();
    if (r) {
      const height = Math.min(340, isShadow ? 60 + SHADOW_TOKENS.length * 28 : 380);
      let left = r.left;
      let top = r.bottom + 6;
      if (left + MENU_WIDTH > window.innerWidth - 8) left = window.innerWidth - MENU_WIDTH - 8;
      if (top + height > window.innerHeight - 8) top = Math.max(8, r.top - height - 6);
      setPos({ left, top });
    }
    setOpen(true);
  };

  const pick = (token: string | undefined) => {
    onPick(token);
    setOpen(false);
  };

  const renderSwatch = (background?: string, shadow?: boolean) => (
    <span
      className="h-3.5 w-3.5 shrink-0 rounded-[3px] border border-[var(--bone-15)]"
      style={shadow ? { boxShadow: background === 'none' ? 'none' : background } : { background: background ?? 'transparent' }}
    />
  );

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        data-token-picker={kind}
        aria-label={`${kind === 'text' ? 'Text colour' : kind} token`}
        aria-expanded={open}
        onClick={toggle}
        className={cn(
          'flex h-7 min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-[var(--radius-small)] border border-[var(--bone-10)] bg-[var(--card-bg)] px-2 text-[11px] transition-colors hover:bg-[var(--hover-bg)]',
          value ? 'text-[var(--bone-100)]' : 'text-[var(--bone-40)]',
          open && 'border-[var(--brand-blue)]',
          className,
        )}
      >
        {swatch === 'shadow' ? renderSwatch(shadowTokenCss(value), true) : renderSwatch(swatch)}
        <span className="min-w-0 flex-1 truncate text-left">{value ?? 'Token…'}</span>
        <ChevronDown className="h-3 w-3 shrink-0 text-[var(--bone-35)]" />
      </button>

      {open &&
        pos &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            data-token-menu={kind}
            className="flowr-menu fixed z-[7000]"
            data-popup-state="open"
            data-popup-motion="down-left"
            style={{ left: pos.left, top: pos.top, width: MENU_WIDTH }}
          >
            <button
              type="button"
              onClick={() => pick(undefined)}
              aria-selected={!value}
              className="flowr-menu-item justify-between text-[12px]"
            >
              <span className="flex items-center gap-2.5">
                <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center text-[var(--bone-35)]">
                  <X className="h-3 w-3" />
                </span>
                <span>{isShadow ? 'No shadow token' : 'Raw value (no token)'}</span>
              </span>
              {!value && <Check className="flowr-menu-check" />}
            </button>
            <div className="flowr-menu-divider" />

            <div className="flowr-menu-scroll max-h-[300px] overflow-y-auto">
              {isShadow
                ? SHADOW_TOKENS.map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      data-token-option={t.key}
                      onClick={() => pick(t.key)}
                      aria-selected={value === t.key}
                      className="flowr-menu-item justify-between text-[12px]"
                    >
                      <span className="flex items-center gap-2.5">
                        {renderSwatch(t.css, true)}
                        <span className="font-mono text-[11px]">{t.key}</span>
                      </span>
                      {value === t.key && <Check className="flowr-menu-check" />}
                    </button>
                  ))
                : COLOR_TOKENS_BY_GROUP.map((g) => (
                    <div key={g.group}>
                      <div className="flowr-menu-label px-2 pt-1.5 pb-0.5">{g.label}</div>
                      {g.tokens.map((t) => (
                        <button
                          key={t.key}
                          type="button"
                          data-token-option={t.key}
                          onClick={() => pick(t.key)}
                          aria-selected={value === t.key}
                          className="flowr-menu-item justify-between gap-2 text-[12px]"
                        >
                          <span className="flex min-w-0 items-center gap-2.5">
                            {renderSwatch(t.value)}
                            <span className="min-w-0 truncate font-mono text-[11px]">{t.key}</span>
                          </span>
                          <span className="flex shrink-0 items-center gap-2">
                            <span className="font-mono text-[9.5px] text-[var(--bone-35)]">{t.value.replace(/^rgba?\(|\)$/g, '').slice(0, 18)}</span>
                            {value === t.key && <Check className="flowr-menu-check" />}
                          </span>
                        </button>
                      ))}
                    </div>
                  ))}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
