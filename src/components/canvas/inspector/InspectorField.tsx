'use client';

import { useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Tooltip } from '@/components/layout/Tooltip';
import {
  clampNumber,
  formatFieldNumber,
  parseNumberExpression,
  snapToStep,
  stepNumber,
} from '@/lib/canvas/inspectorField';

/**
 * InspectorField (S3) — the one numeric field used across the Inspector (Figma-style).
 *
 *  - drag the glyph on the left to scrub (dx/2 px per unit, Shift ×10) — live updates, one commit
 *  - ↑/↓ = ±step, Shift = ±step×10
 *  - typing accepts math: `100+20`, `(640-40)/2`
 *  - Enter or blur commits; Esc reverts
 *  - `value={null}` renders a "Mixed" placeholder (multi-selection with differing values); typing
 *    or scrubbing then applies the new value to every selected block
 *
 * The component never writes history itself: `onChange` is the live update, `onCommit` is called
 * once per gesture / committed edit so the caller can push a single (coalesced) undo mark.
 */

interface InspectorFieldProps {
  /** Accessible name + tooltip, e.g. "X position". */
  label: string;
  /** null = Mixed across the selection. */
  value: number | null;
  /** Glyph shown before the value; this element is the scrub handle. */
  prefix?: ReactNode;
  min?: number;
  max?: number;
  step?: number;
  /** Decimal places shown (default 0). */
  precision?: number;
  /** Muted unit shown after the value (e.g. "%"). */
  suffix?: string;
  disabled?: boolean;
  /** Live value change (no history). */
  onChange: (v: number) => void;
  /** Final value for one gesture / committed edit. */
  onCommit?: (v: number) => void;
  className?: string;
  /** Optional id/name passed through to the input for tests. */
  name?: string;
}

export function InspectorField({
  label,
  value,
  prefix,
  min,
  max,
  step = 1,
  precision = 0,
  suffix,
  disabled,
  onChange,
  onCommit,
  className,
  name,
}: InspectorFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // Esc must revert without the blur-commit racing the state update (blur fires before re-render).
  const skipCommitRef = useRef(false);

  const display = draft ?? (value === null ? '' : formatFieldNumber(value, precision));

  const commitDraft = () => {
    if (skipCommitRef.current) {
      skipCommitRef.current = false;
      setDraft(null);
      return;
    }
    if (draft === null) return;
    const parsed = parseNumberExpression(draft);
    setDraft(null);
    if (parsed === null) return;
    const next = clampNumber(snapToStep(parsed, step), min, max);
    onChange(next);
    onCommit?.(next);
  };

  const startScrub = (e: React.PointerEvent) => {
    if (disabled) return;
    e.preventDefault();
    const startX = e.clientX;
    const startVal = value ?? 0;
    let last = startVal;
    setScrubbing(true);
    document.body.style.cursor = 'ew-resize';
    const onMove = (ev: PointerEvent) => {
      const factor = ev.shiftKey ? 10 : 1;
      const next = clampNumber(snapToStep(startVal + Math.round((ev.clientX - startX) / 2) * step * factor, step), min, max);
      last = next;
      onChange(next);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      document.body.style.cursor = '';
      setScrubbing(false);
      onCommit?.(last);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  return (
    <Tooltip content={`${label} — drag to scrub, ↑↓ ±${step}${step * 10 !== step ? ` (Shift ±${step * 10})` : ''}, math ok`} position="top" delay={400}>
      <div
        data-inspector-field={label}
        className={cn(
          'flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-[var(--radius-small)] border px-2 transition-colors',
          scrubbing ? 'border-[var(--brand-blue)] bg-[var(--card-bg)]' : 'border-[var(--bone-10)] bg-[var(--card-bg)] [&:not(:focus-within)]:hover:bg-[var(--hover-bg)]',
          'focus-within:border-[var(--brand-blue)] focus-within:bg-[var(--card-bg)]',
          disabled && 'pointer-events-none opacity-40',
          className,
        )}
      >
        {prefix !== undefined && (
          <span
            onPointerDown={startScrub}
            className={cn(
              'flex shrink-0 select-none items-center justify-center text-[10px] leading-none text-[var(--bone-50)] transition-colors',
              scrubbing ? 'text-[var(--brand-blue)]' : 'cursor-ew-resize hover:text-[var(--bone-100)] active:text-[var(--brand-blue)]',
            )}
          >
            {prefix}
          </span>
        )}
        <input
          ref={inputRef}
          name={name}
          aria-label={label}
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          value={display}
          placeholder={value === null ? 'Mixed' : undefined}
          onFocus={(e) => {
            // Select the whole value so typing replaces it (Figma behaviour).
            const el = e.currentTarget;
            requestAnimationFrame(() => el.select());
          }}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitDraft}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitDraft();
              inputRef.current?.blur();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              skipCommitRef.current = true;
              setDraft(null);
              inputRef.current?.blur();
            } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              const base = draft !== null ? (parseNumberExpression(draft) ?? value ?? 0) : (value ?? 0);
              const next = clampNumber(stepNumber(base, e.key === 'ArrowUp' ? 1 : -1, step, e.shiftKey), min, max);
              setDraft(null);
              onChange(next);
              onCommit?.(next);
            }
          }}
          className={cn(
            'm-0 w-full min-w-0 border-none bg-transparent p-0 text-[11.5px] outline-none',
            'text-[var(--bone-90)] placeholder:text-[var(--bone-35)] focus:text-[var(--bone-100)]',
          )}
        />
        {suffix && draft === null && (
          <span className="ml-auto shrink-0 select-none text-[10px] text-[var(--bone-35)]">{suffix}</span>
        )}
      </div>
    </Tooltip>
  );
}
