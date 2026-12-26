'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowDown, ArrowUp, Check, ChevronDown, Copy, Lock, LockOpen, SlidersHorizontal, Trash2, Type,
} from 'lucide-react';
import type { EditorBlock } from '@/data/store';
import type { GeoShapeKind } from '@/data/store.types';
import { GEO_SHAPES, geoLabel, isGeoShapeKind } from '@/lib/canvas/geoShapes';
import { GeoIcon } from './GeoIcon';
import { STROKE_WIDTH_PRESETS, strokeWidthToPreset } from '@/lib/canvas/strokePresets';
import { cn } from '@/lib/utils';
import { AnchoredPopover, ChromeButton, ChromeDivider } from './canvasChrome';

/**
 * Contextual style bar (whiteboard S2) — floats above the current selection.
 * Quick actions that used to require the right-hand style panel: surface colour
 * (fill + stroke swatches), stroke weight, text size, lock, duplicate, z-order, delete,
 * plus a toggle for the full style panel. Popovers portal to <body> (canvas chrome lives
 * inside a scaled + clipped layer, so anchored menus cannot render inline).
 */

export const QUICK_FILLS: { label: string; value: string; opacity: number }[] = [
  { label: 'No fill', value: 'transparent', opacity: 0 },
  { label: 'Accent', value: '#D9A441', opacity: 0.15 },
  { label: 'Blue', value: '#2A78D6', opacity: 0.15 },
  { label: 'Purple', value: '#8B5CF6', opacity: 0.15 },
  { label: 'Green', value: '#22C55E', opacity: 0.15 },
  { label: 'Red', value: '#CC3925', opacity: 0.15 },
];

export const QUICK_STROKES: { label: string; value: string }[] = [
  { label: 'Default', value: '#E9E9E2' },
  { label: 'Accent', value: '#D9A441' },
  { label: 'Blue', value: '#2A78D6' },
  { label: 'Purple', value: '#8B5CF6' },
  { label: 'Green', value: '#22C55E' },
  { label: 'Red', value: '#CC3925' },
];

/** Text size presets — same values the style panel's font-size control uses (single source). */
export const TEXT_SIZE_PRESETS: { label: string; size: number }[] = [
  { label: 'S', size: 16 },
  { label: 'M', size: 20 },
  { label: 'L', size: 28 },
  { label: 'XL', size: 36 },
];

const WEIGHT_LABEL: Record<string, string> = { thin: 'Thin', medium: 'Medium', bold: 'Bold' };

interface CanvasContextBarProps {
  selected: EditorBlock[];
  styleOpen: boolean;
  onFill: (color: string, opacity: number) => void;
  onStroke: (color: string) => void;
  onStrokeWidth: (width: number) => void;
  onFontSize: (size: number) => void;
  onToggleLock: () => void;
  onDuplicate: () => void;
  onLayerOrder: (dir: 'front' | 'back') => void;
  onDelete: () => void;
  onToggleStyle: () => void;
  /** Switch the selected geo shape's type, keeping its size, text and bindings. */
  onShapeKind: (kind: GeoShapeKind) => void;
}

function CustomSizeRow({ onApply }: { onApply: (size: number) => void }) {
  const [value, setValue] = useState('');
  const commit = () => {
    const n = Math.round(Number(value));
    if (Number.isFinite(n) && n >= 8 && n <= 200) onApply(n);
  };
  return (
    <div className="flex items-center justify-between gap-2 px-2.5 h-8 text-[12.5px] font-medium text-[var(--bone-90)]">
      <label htmlFor="canvas-context-custom-size">Custom</label>
      <input
        id="canvas-context-custom-size"
        type="number"
        min={8}
        max={200}
        inputMode="numeric"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); commit(); }
          e.stopPropagation();
        }}
        onBlur={commit}
        placeholder="px"
        className="w-[58px] h-6 rounded-[6px] bg-[var(--bone-6)] border border-[var(--bone-10)] px-1.5 text-[12px] tabular-nums text-[var(--bone-100)] outline-none focus:border-[var(--brand-blue)] placeholder:text-[var(--bone-35)]"
      />
    </div>
  );
}

export function CanvasContextBar({
  selected, styleOpen,
  onFill, onStroke, onStrokeWidth, onFontSize,
  onToggleLock, onDuplicate, onLayerOrder, onDelete, onToggleStyle, onShapeKind,
}: CanvasContextBarProps) {
  const [menu, setMenu] = useState<'shape' | 'color' | 'weight' | 'text' | null>(null);
  const shapeAnchorRef = useRef<HTMLButtonElement>(null);
  const colorAnchorRef = useRef<HTMLButtonElement>(null);
  const weightAnchorRef = useRef<HTMLButtonElement>(null);
  const textAnchorRef = useRef<HTMLButtonElement>(null);

  const first = selected[0];
  const style = first?.canvasStyleExt ?? {};
  const fill = style.fill && (style.fillOpacity ?? 1) > 0 ? style.fill : 'transparent';
  const fillOpacity = fill === 'transparent' ? 0 : (style.fillOpacity ?? 1);
  const stroke = style.stroke ?? '#E9E9E2';
  const weightPreset = strokeWidthToPreset(style.strokeWidth);
  const weight = STROKE_WIDTH_PRESETS.find((p) => p.key === weightPreset)!;
  const textBlocks = useMemo(() => selected.filter((b) => b.type === 'text'), [selected]);
  const textSize = textBlocks[0]?.fontSize ?? 20;
  const hasText = textBlocks.length > 0;
  const allLocked = selected.length > 0 && selected.every((b) => b.canvasStyleExt?.locked);
  const shapeKind: GeoShapeKind | null =
    selected.length === 1 && selected[0].type === 'shape' && isGeoShapeKind(selected[0].shapeKind)
      ? (selected[0].shapeKind as GeoShapeKind)
      : null;

  const closeMenu = () => setMenu(null);

  return (
    <div
      role="toolbar"
      aria-label="Selection style"
      className="pointer-events-auto flex items-center gap-[2px] select-none bg-panel/95 backdrop-blur-xl border border-[var(--bone-12)] shadow-[0_4px_12px_rgba(0,0,0,0.24)] rounded-[12px] p-[4px]"
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {/* Shape type (single geo shape): switches kind keeping size, text and bindings */}
      {shapeKind && (
        <button
          ref={shapeAnchorRef}
          type="button"
          aria-label={`Shape type: ${geoLabel(shapeKind)}`}
          aria-haspopup="menu"
          aria-expanded={menu === 'shape'}
          title="Shape type"
          onClick={() => setMenu((m) => (m === 'shape' ? null : 'shape'))}
          className={cn(
            'group flex h-[30px] items-center gap-0.5 rounded-[8px] border px-1.5 cursor-pointer',
            'transition-[background-color,border-color,color] duration-150 ease-in-out',
            menu === 'shape'
              ? 'border-[var(--brand-blue)] bg-[var(--tone-blue-soft)]'
              : 'border-transparent hover:bg-[var(--hover-bg)]',
          )}
        >
          <GeoIcon kind={shapeKind} className="w-3.5 h-3.5 text-[var(--bone-100)]" />
          <ChevronDown className="w-3 h-3 text-[var(--bone-60)] group-hover:text-[var(--bone-100)]" aria-hidden />
        </button>
      )}

      {/* Colour: fill + stroke swatches */}
      <button
        ref={colorAnchorRef}
        type="button"
        aria-label="Colour"
        aria-haspopup="menu"
        aria-expanded={menu === 'color'}
        onClick={() => setMenu((m) => (m === 'color' ? null : 'color'))}
        className={cn(
          'group flex h-[30px] items-center gap-0.5 rounded-[8px] border px-1.5 cursor-pointer',
          'transition-[background-color,border-color,color] duration-150 ease-in-out',
          menu === 'color'
            ? 'border-[var(--brand-blue)] bg-[var(--tone-blue-soft)]'
            : 'border-transparent hover:bg-[var(--hover-bg)]',
        )}
      >
        <span
          className="w-[17px] h-[17px] rounded-full border-2"
          style={{
            borderColor: stroke,
            background: fill === 'transparent' ? 'transparent' : fill,
            opacity: fill === 'transparent' ? 0.75 : 1,
            ...(fill !== 'transparent' && fillOpacity < 1 ? { background: `color-mix(in srgb, ${fill} ${Math.round(fillOpacity * 100)}%, transparent)` } : {}),
          }}
          aria-hidden
        />
        <ChevronDown className="w-3 h-3 text-[var(--bone-60)] group-hover:text-[var(--bone-100)]" aria-hidden />
      </button>

      {/* Stroke weight */}
      <button
        ref={weightAnchorRef}
        type="button"
        aria-label={`Stroke weight: ${WEIGHT_LABEL[weightPreset]}`}
        aria-haspopup="menu"
        aria-expanded={menu === 'weight'}
        onClick={() => setMenu((m) => (m === 'weight' ? null : 'weight'))}
        className={cn(
          'group flex h-[30px] items-center gap-0.5 rounded-[8px] border px-1.5 cursor-pointer',
          'transition-[background-color,border-color,color] duration-150 ease-in-out',
          menu === 'weight'
            ? 'border-[var(--brand-blue)] bg-[var(--tone-blue-soft)]'
            : 'border-transparent hover:bg-[var(--hover-bg)]',
        )}
      >
        <svg width="16" height="12" viewBox="0 0 16 12" fill="none" stroke="var(--bone-100)" strokeLinecap="round" aria-hidden>
          <line x1="2" y1="6" x2="14" y2="6" strokeWidth={weight.iconStroke} />
        </svg>
        <ChevronDown className="w-3 h-3 text-[var(--bone-60)] group-hover:text-[var(--bone-100)]" aria-hidden />
      </button>

      {/* Text size — only when a text block is selected */}
      {hasText && (
        <button
          ref={textAnchorRef}
          type="button"
          aria-label={`Text size: ${textSize}`}
          aria-haspopup="menu"
          aria-expanded={menu === 'text'}
          onClick={() => setMenu((m) => (m === 'text' ? null : 'text'))}
          className={cn(
            'group flex h-[30px] items-center gap-1 rounded-[8px] border px-1.5 cursor-pointer',
            'transition-[background-color,border-color,color] duration-150 ease-in-out',
            menu === 'text'
              ? 'border-[var(--brand-blue)] bg-[var(--tone-blue-soft)]'
              : 'border-transparent hover:bg-[var(--hover-bg)]',
          )}
        >
          <Type className="w-3.5 h-3.5 text-[var(--bone-100)]" aria-hidden />
          <span className="text-[11px] font-medium tabular-nums text-[var(--bone-90)]">{textSize}</span>
          <ChevronDown className="w-3 h-3 text-[var(--bone-60)] group-hover:text-[var(--bone-100)]" aria-hidden />
        </button>
      )}

      <ChromeDivider />

      <ChromeButton label={allLocked ? 'Unlock' : 'Lock'} active={allLocked} onClick={onToggleLock} ariaPressed={allLocked}>
        {allLocked ? <Lock className="w-3.5 h-3.5 text-[var(--bone-100)]" /> : <LockOpen className="w-3.5 h-3.5 text-[var(--bone-100)]" />}
      </ChromeButton>
      <ChromeButton label="Duplicate (Ctrl+D)" onClick={onDuplicate}>
        <Copy className="w-3.5 h-3.5 text-[var(--bone-100)]" />
      </ChromeButton>
      <ChromeButton label="Bring to front" onClick={() => onLayerOrder('front')}>
        <ArrowUp className="w-3.5 h-3.5 text-[var(--bone-100)]" />
      </ChromeButton>
      <ChromeButton label="Send to back" onClick={() => onLayerOrder('back')}>
        <ArrowDown className="w-3.5 h-3.5 text-[var(--bone-100)]" />
      </ChromeButton>
      <ChromeButton label="Style panel" active={styleOpen} onClick={onToggleStyle} ariaPressed={styleOpen}>
        <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--bone-100)]" />
      </ChromeButton>

      <ChromeDivider />

      <ChromeButton
        label="Delete (Delete/Backspace)"
        onClick={onDelete}
        className="hover:!bg-[var(--tone-red-soft)]"
      >
        <Trash2 className="w-3.5 h-3.5 text-[var(--color-danger)]" />
      </ChromeButton>

      {/* Shape-type popover */}
      {shapeKind && (
        <AnchoredPopover anchor={shapeAnchorRef.current} open={menu === 'shape'} onClose={closeMenu} label="Shape type" align="start">
          <div className="flowr-menu-label">Shape</div>
          <div className="grid grid-cols-5 gap-1 p-1 pt-0">
            {GEO_SHAPES.map(({ id, label, shortcut }) => {
              const isCurrent = shapeKind === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isCurrent}
                  aria-label={`${label}${shortcut ? ` (${shortcut})` : ''}`}
                  title={label}
                  onClick={() => { onShapeKind(id); closeMenu(); }}
                  className={cn(
                    'flex h-[38px] w-[38px] items-center justify-center rounded-[8px] border cursor-pointer',
                    'transition-[background-color,border-color,color] duration-150 ease-in-out',
                    isCurrent
                      ? 'border-[var(--brand-blue)] bg-[var(--tone-blue-soft)] text-[var(--bone-100)]'
                      : 'border-transparent text-[var(--bone-70)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]',
                  )}
                >
                  <GeoIcon kind={id} className="w-4 h-4" />
                </button>
              );
            })}
          </div>
        </AnchoredPopover>
      )}

      {/* Colour popover: fill + stroke quick swatches */}
      <AnchoredPopover anchor={colorAnchorRef.current} open={menu === 'color'} onClose={closeMenu} label="Colour" align="start">
        <div className="flowr-menu-label">Fill</div>
        <div className="flex items-center gap-1.5 px-2 pb-2" role="group" aria-label="Fill colour">
          {QUICK_FILLS.map((c) => {
            const isSelected = c.value === 'transparent' ? fill === 'transparent' : fill === c.value;
            return (
              <button
                key={c.value}
                type="button"
                aria-label={`Fill: ${c.label}`}
                aria-pressed={isSelected}
                title={c.label}
                onClick={() => { onFill(c.value, c.opacity); closeMenu(); }}
                className={cn(
                  'w-5 h-5 rounded-full border flex items-center justify-center cursor-pointer transition-colors duration-150',
                  isSelected ? 'border-[var(--brand-blue)] ring-1 ring-[var(--brand-blue)]' : 'border-[var(--bone-15)] hover:border-[var(--bone-60)]',
                )}
                style={{ background: c.value === 'transparent' ? 'transparent' : c.value, boxShadow: c.value === 'transparent' ? undefined : 'inset 0 1px 2px rgba(0,0,0,0.15)' }}
              >
                {c.value === 'transparent' && (
                  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden><line x1="2" y1="10" x2="10" y2="2" stroke="var(--bone-60)" strokeWidth="1.5" strokeLinecap="round" /></svg>
                )}
              </button>
            );
          })}
        </div>
        <div className="flowr-menu-divider" />
        <div className="flowr-menu-label">Stroke</div>
        <div className="flex items-center gap-1.5 px-2 pb-2" role="group" aria-label="Stroke colour">
          {QUICK_STROKES.map((c) => {
            const isSelected = stroke.toLowerCase() === c.value.toLowerCase();
            return (
              <button
                key={c.value}
                type="button"
                aria-label={`Stroke: ${c.label}`}
                aria-pressed={isSelected}
                title={c.label}
                onClick={() => { onStroke(c.value); closeMenu(); }}
                className={cn(
                  'w-5 h-5 rounded-full border-2 cursor-pointer transition-colors duration-150',
                  isSelected ? 'border-[var(--brand-blue)] ring-1 ring-[var(--brand-blue)]' : 'border-[var(--bone-15)] hover:border-[var(--bone-60)]',
                )}
                style={{ background: c.value }}
              />
            );
          })}
        </div>
      </AnchoredPopover>

      {/* Stroke weight popover */}
      <AnchoredPopover anchor={weightAnchorRef.current} open={menu === 'weight'} onClose={closeMenu} label="Stroke weight" align="start">
        <div className="flowr-menu-label">Stroke weight</div>
        {STROKE_WIDTH_PRESETS.map((p) => (
          <button
            key={p.key}
            type="button"
            role="menuitemradio"
            aria-checked={weightPreset === p.key}
            onClick={() => { onStrokeWidth(p.width); closeMenu(); }}
            className="flowr-menu-item justify-between"
          >
            <span className="flex items-center gap-2.5">
              <svg width="34" height="14" viewBox="0 0 34 14" fill="none" style={{ width: 34, height: 14, opacity: 1, flexShrink: 0 }}>
                <line x1="3" y1="7" x2="31" y2="7" stroke="var(--bone-100)" strokeWidth={p.width} strokeLinecap="round" />
              </svg>
              <span>{WEIGHT_LABEL[p.key]}</span>
            </span>
            {weightPreset === p.key && <Check className="flowr-menu-check" />}
          </button>
        ))}
      </AnchoredPopover>

      {/* Text size popover */}
      <AnchoredPopover anchor={textAnchorRef.current} open={menu === 'text'} onClose={closeMenu} label="Text size" align="start">
        <div className="flowr-menu-label">Text size</div>
        {TEXT_SIZE_PRESETS.map((p) => (
          <button
            key={p.label}
            type="button"
            role="menuitemradio"
            aria-checked={textSize === p.size}
            onClick={() => { onFontSize(p.size); closeMenu(); }}
            className="flowr-menu-item justify-between"
          >
            <span className="flex items-center gap-2.5">
              <span className="w-4 text-[11px] text-[var(--bone-60)]">{p.label}</span>
              <span className="font-medium leading-none" style={{ fontSize: Math.min(p.size, 18) }}>Aa</span>
            </span>
            <span className="flex items-center gap-2">
              <span className="text-[11px] tabular-nums text-[var(--bone-60)]">{p.size}</span>
              {textSize === p.size && <Check className="flowr-menu-check" />}
            </span>
          </button>
        ))}
        <div className="flowr-menu-divider" />
        <CustomSizeRow onApply={(n) => { onFontSize(n); closeMenu(); }} />
      </AnchoredPopover>
    </div>
  );
}
