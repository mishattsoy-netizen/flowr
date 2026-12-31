'use client';

import React, { useRef, useState } from 'react';
import {
  MousePointer2, Hand, Scaling, StickyNote,
  MoveUpRight, Minus, Pencil, Type, Image as ImageIcon,
  Frame, ChevronDown, Check,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { GeoShapeKind } from '@/data/store.types';
import { STROKE_WIDTH_PRESETS, strokeWidthToPreset } from '@/lib/canvas/strokePresets';
import { GEO_SHAPES, geoLabel, isGeoShapeKind } from '@/lib/canvas/geoShapes';
import { GeoIcon } from './GeoIcon';
import { AnchoredPopover, ChromeButton, CANVAS_BAR_CLASS } from './canvasChrome';

export type CanvasTool =
  | 'select' | 'move' | 'scale'
  | GeoShapeKind | 'arrow' | 'line' | 'freedraw' | 'note'
  | 'text' | 'image' | 'frame' | 'eraser';

const PEN_LABELS: Record<string, string> = { thin: 'Thin', medium: 'Medium', bold: 'Bold' };

/** Hand-drawn four-point sparkle used for the Ask button (app icon, not a stock glyph). */
function AskGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="currentColor" aria-hidden="true">
      <path d="M7.4 1.2c.3 2.6 1.2 4.5 2.8 5.6.9.55 2 .85 3.2.95-1 .1-2.1.35-3 .9-1.6 1-2.6 2.9-3 5.5-.35-2.5-1.3-4.5-3-5.5-.8-.5-1.9-.8-3.1-.9 1.2-.1 2.4-.4 3.2-.95 1.7-1.05 2.6-2.95 2.9-5.6Z" />
      <path d="M12.6 10.6c.15.9.55 1.5 1.25 1.85.35.2.7.3 1.15.35-.45.05-.9.2-1.25.4-.75.5-1.1 1.25-1.25 2.2-.2-1.05-.6-1.8-1.3-2.2-.35-.2-.85-.35-1.35-.4.5-.05 1-.15 1.35-.35.7-.35 1.15-.95 1.4-1.85Z" opacity="0.75" />
    </svg>
  );
}

export interface CanvasToolbarProps {
  activeTool: CanvasTool;
  setActiveTool: (tool: CanvasTool) => void;
  /** Last-used geo shape — the shape button draws this until the picker changes it. */
  shapeTool: GeoShapeKind;
  /** Current pen / stroke width preset (shared with the style panel's Weight control). */
  strokeWidth: number;
  strokeColor?: string;
  onStrokeWidthChange: (width: number) => void;
  onAskAi: () => void;
}

/** Tiny chevron trigger that opens a tool group's sub-tool menu. */
function GroupChevron({
  anchorRef, open, active, label, onClick,
}: {
  anchorRef: React.RefObject<HTMLButtonElement | null>;
  open: boolean;
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      ref={anchorRef}
      type="button"
      aria-label={label}
      aria-haspopup="menu"
      aria-expanded={open}
      onClick={onClick}
      className={cn(
        'flex h-8 w-[15px] shrink-0 cursor-pointer items-center justify-center rounded-[6px] transition-colors duration-100',
        open || active
          ? 'text-[var(--bone-100)] hover:bg-[var(--hover-bg)]'
          : 'text-[var(--bone-50)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]',
      )}
    >
      <ChevronDown className="h-3 w-3" />
    </button>
  );
}

function MenuRow({
  icon, label, shortcut, active, onClick,
}: {
  icon: React.ReactNode;
  label: string;
  shortcut?: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={active}
      aria-label={shortcut ? `${label} (${shortcut})` : label}
      onClick={onClick}
      className="flowr-menu-item justify-between gap-2 text-[12px]"
    >
      <span className="flex items-center gap-2.5">
        <span className="flex h-4 w-4 items-center justify-center">{icon}</span>
        {label}
      </span>
      <span className="flex items-center gap-2">
        {shortcut && <span className="text-[10.5px] text-[var(--bone-35)]">{shortcut}</span>}
        {active && <Check className="flowr-menu-check" />}
      </span>
    </button>
  );
}

/**
 * One floating bottom toolbar (S7 layout): Select (+ Hand / Scale) · Shapes (+ Sticky note) ·
 * Arrow (+ Line / Pen) · Text · Section · Media · Ask. No dividers; the active tool sits in a
 * solid brand-blue square.
 */
export function CanvasToolbar({
  activeTool, setActiveTool, shapeTool,
  strokeWidth, strokeColor, onStrokeWidthChange,
  onAskAi,
}: CanvasToolbarProps) {
  const [menu, setMenu] = useState<'select' | 'shape' | 'arrow' | null>(null);
  const selectAnchorRef = useRef<HTMLButtonElement>(null);
  const shapeAnchorRef = useRef<HTMLButtonElement>(null);
  const arrowAnchorRef = useRef<HTMLButtonElement>(null);

  const selectFamily = activeTool === 'select' || activeTool === 'move' || activeTool === 'scale';
  const noteActive = activeTool === 'note';
  const geoActive = isGeoShapeKind(activeTool);
  const shapeFamily = geoActive || noteActive;
  const currentGeo: GeoShapeKind = geoActive ? (activeTool as GeoShapeKind) : shapeTool;
  const currentMeta = GEO_SHAPES.find((g) => g.id === currentGeo);
  const arrowFamily = activeTool === 'arrow' || activeTool === 'line' || activeTool === 'freedraw';
  const penPreset = strokeWidthToPreset(strokeWidth);

  const selectIcon = activeTool === 'move' ? <Hand className="w-4 h-4" /> : activeTool === 'scale' ? <Scaling className="w-4 h-4" /> : <MousePointer2 className="w-4 h-4" />;
  const selectLabel = activeTool === 'move' ? 'Hand (H)' : activeTool === 'scale' ? 'Scale (K)' : 'Select (V)';
  const arrowIcon = activeTool === 'line' ? <Minus className="w-4 h-4" /> : activeTool === 'freedraw' ? <Pencil className="w-4 h-4" /> : <MoveUpRight className="w-4 h-4" />;
  const arrowLabel = activeTool === 'line' ? 'Line (L)' : activeTool === 'freedraw' ? 'Draw (P)' : 'Arrow (A)';

  const toggle = (m: 'select' | 'shape' | 'arrow') => setMenu((cur) => (cur === m ? null : m));

  return (
    <div
      role="toolbar"
      aria-label="Design tools"
      className="pointer-events-none absolute bottom-4 inset-x-0 z-[6000] flex justify-center flowr-editor-toolbar select-none"
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className={cn(CANVAS_BAR_CLASS, 'pointer-events-auto max-w-[calc(100%-16px)] h-auto min-h-11 py-1 flex-wrap justify-center gap-0.5')}>

        {/* 1. Select — submenu: Select · Hand · Scale */}
        <div className="flex items-center">
          <ChromeButton
            label={selectLabel}
            active={selectFamily}
            onClick={() => setActiveTool(activeTool === 'move' ? 'move' : activeTool === 'scale' ? 'scale' : 'select')}
          >
            {selectIcon}
          </ChromeButton>
          <GroupChevron anchorRef={selectAnchorRef} open={menu === 'select'} active={selectFamily} label="Select tools" onClick={() => toggle('select')} />
        </div>

        {/* 2. Shapes — submenu: every geo shape + sticky note */}
        <div className="flex items-center">
          <ChromeButton
            label={noteActive ? 'Sticky note (N)' : `${geoLabel(currentGeo)}${currentMeta?.shortcut ? ` (${currentMeta.shortcut})` : ''}`}
            active={shapeFamily}
            onClick={() => setActiveTool(noteActive ? 'note' : currentGeo)}
          >
            {noteActive ? <StickyNote className="w-4 h-4" /> : <GeoIcon kind={currentGeo} className="w-4 h-4" />}
          </ChromeButton>
          <GroupChevron anchorRef={shapeAnchorRef} open={menu === 'shape'} active={shapeFamily} label="Shape picker" onClick={() => toggle('shape')} />
        </div>

        {/* 3. Arrow — submenu: Arrow · Line · Pen (+ pen weights) */}
        <div className="flex items-center">
          <ChromeButton
            label={arrowLabel}
            active={arrowFamily}
            onClick={() => setActiveTool(activeTool === 'line' ? 'line' : activeTool === 'freedraw' ? 'freedraw' : 'arrow')}
          >
            {arrowIcon}
          </ChromeButton>
          <GroupChevron anchorRef={arrowAnchorRef} open={menu === 'arrow'} active={arrowFamily} label="Line tools" onClick={() => toggle('arrow')} />
        </div>

        {/* 4. Text */}
        <ChromeButton label="Text (T)" active={activeTool === 'text'} onClick={() => setActiveTool('text')}>
          <Type className="w-4 h-4" />
        </ChromeButton>

        {/* 5. Section */}
        <ChromeButton label="Section (F)" active={activeTool === 'frame'} onClick={() => setActiveTool('frame')}>
          <Frame className="w-4 h-4" />
        </ChromeButton>

        {/* 6. Media */}
        <ChromeButton label="Media (I)" active={activeTool === 'image'} onClick={() => setActiveTool('image')}>
          <ImageIcon className="w-4 h-4" />
        </ChromeButton>

        {/* 7. Ask — blue button with an accent (orange) star */}
        <button
          type="button"
          onClick={onAskAi}
          aria-label="Ask about this board"
          className="ml-1 flex h-8 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[8px] px-2.5 text-[12px] font-medium text-[var(--bone-50)] transition-colors duration-100 hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
        >
          <AskGlyph className="h-3.5 w-3.5 shrink-0" />
          Ask
        </button>
      </div>

      {/* Select submenu */}
      <AnchoredPopover anchor={selectAnchorRef.current} open={menu === 'select'} onClose={() => setMenu(null)} label="Select tools" align="center">
        <div className="flowr-menu-label">Select</div>
        <MenuRow icon={<MousePointer2 className="w-3.5 h-3.5" />} label="Select" shortcut="V" active={activeTool === 'select'} onClick={() => { setActiveTool('select'); setMenu(null); }} />
        <MenuRow icon={<Hand className="w-3.5 h-3.5" />} label="Hand" shortcut="H" active={activeTool === 'move'} onClick={() => { setActiveTool('move'); setMenu(null); }} />
        <MenuRow icon={<Scaling className="w-3.5 h-3.5" />} label="Scale" shortcut="K" active={activeTool === 'scale'} onClick={() => { setActiveTool('scale'); setMenu(null); }} />
      </AnchoredPopover>

      {/* Shapes submenu — grid incl. sticky note */}
      <AnchoredPopover anchor={shapeAnchorRef.current} open={menu === 'shape'} onClose={() => setMenu(null)} label="Shapes" align="center">
        <div className="flowr-menu-label">Shapes</div>
        <div className="grid grid-cols-5 gap-0.5 p-0.5 pt-0">
          {GEO_SHAPES.map(({ id, label, shortcut }) => {
            const selected = geoActive && activeTool === id;
            return (
              <button
                key={id}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                aria-label={`${label}${shortcut ? ` (${shortcut})` : ''}`}
                title={label}
                onClick={() => { setActiveTool(id); setMenu(null); }}
                className={cn(
                  'flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] border transition-colors duration-100',
                  selected
                    ? 'border-[var(--brand-blue)] bg-[var(--brand-blue)] text-[var(--bone-100)]'
                    : 'border-transparent text-[var(--bone-70)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]',
                )}
              >
                <GeoIcon kind={id} className="w-4 h-4" />
              </button>
            );
          })}
          <button
            type="button"
            role="menuitemradio"
            aria-checked={noteActive}
            aria-label="Sticky note (N)"
            title="Sticky note"
            onClick={() => { setActiveTool('note'); setMenu(null); }}
            className={cn(
              'flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] border transition-colors duration-100',
              noteActive
                ? 'border-[var(--brand-blue)] bg-[var(--brand-blue)] text-[var(--bone-100)]'
                : 'border-transparent text-[var(--bone-70)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]',
            )}
          >
            <StickyNote className="w-4 h-4" />
          </button>
        </div>
      </AnchoredPopover>

      {/* Arrow submenu — Arrow · Line · Pen + pen width presets */}
      <AnchoredPopover anchor={arrowAnchorRef.current} open={menu === 'arrow'} onClose={() => setMenu(null)} label="Line tools" align="center">
        <div className="flowr-menu-label">Lines</div>
        <MenuRow icon={<MoveUpRight className="w-3.5 h-3.5" />} label="Arrow" shortcut="A" active={activeTool === 'arrow'} onClick={() => { setActiveTool('arrow'); setMenu(null); }} />
        <MenuRow icon={<Minus className="w-3.5 h-3.5" />} label="Line" shortcut="L" active={activeTool === 'line'} onClick={() => { setActiveTool('line'); setMenu(null); }} />
        <MenuRow icon={<Pencil className="w-3.5 h-3.5" />} label="Pen" shortcut="P" active={activeTool === 'freedraw'} onClick={() => { setActiveTool('freedraw'); setMenu(null); }} />
        <div className="flowr-menu-divider" />
        <div className="flowr-menu-label">Pen width</div>
        {STROKE_WIDTH_PRESETS.map((p) => (
          <button
            key={p.key}
            type="button"
            role="menuitemradio"
            aria-checked={penPreset === p.key}
            onClick={() => { onStrokeWidthChange(p.width); }}
            className="flowr-menu-item justify-between text-[12px]"
          >
            <span className="flex items-center gap-2.5">
              <svg width="34" height="14" viewBox="0 0 34 14" fill="none" style={{ width: 34, height: 14, opacity: 1, flexShrink: 0 }}>
                <line x1="3" y1="7" x2="31" y2="7" stroke={strokeColor && strokeColor !== 'transparent' ? strokeColor : 'var(--bone-100)'} strokeWidth={p.width} strokeLinecap="round" />
              </svg>
              <span>{PEN_LABELS[p.key]}</span>
            </span>
            {penPreset === p.key && <Check className="flowr-menu-check" />}
          </button>
        ))}
      </AnchoredPopover>
    </div>
  );
}