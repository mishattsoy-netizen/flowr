'use client';

import React, { useRef, useState } from 'react';
import {
  MousePointer2, Hand, StickyNote,
  MoveUpRight, Minus, Pencil, Type, Image as ImageIcon,
  Frame, Eraser, Undo2, Redo2, ChevronDown, Check, Lock,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { AIAvatar } from '@/components/assistant/components/AIAvatar';
import type { GeoShapeKind } from '@/data/store.types';
import { STROKE_WIDTH_PRESETS, strokeWidthToPreset } from '@/lib/canvas/strokePresets';
import { GEO_SHAPES, geoLabel, isGeoShapeKind } from '@/lib/canvas/geoShapes';
import { GeoIcon } from './GeoIcon';
import { AnchoredPopover, ChromeButton, ChromeDivider, CANVAS_BAR_CLASS } from './canvasChrome';

export type CanvasTool =
  | 'select' | 'move'
  | GeoShapeKind | 'arrow' | 'line' | 'freedraw' | 'note'
  | 'text' | 'image' | 'frame' | 'eraser';

const PEN_LABELS: Record<string, string> = { thin: 'Thin', medium: 'Medium', bold: 'Bold' };

export interface CanvasToolbarProps {
  activeTool: CanvasTool;
  setActiveTool: (tool: CanvasTool) => void;
  /** Last-used geo shape — the shape button draws this until the picker changes it. */
  shapeTool: GeoShapeKind;
  /** Current pen / stroke width preset (shared with the style panel's Weight control). */
  strokeWidth: number;
  strokeColor?: string;
  onStrokeWidthChange: (width: number) => void;
  /** Zoom + history live in the same bottom pill (whiteboard S2). */
  viewportScale: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomReset: () => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onAskAi: () => void;
  /** S6 tool lock: keep the active tool after drawing (Q). */
  toolLock: boolean;
  onToggleToolLock: () => void;
}

/**
 * The ONE floating bottom toolbar pill (whiteboard S2): tools · shape picker · pen presets ·
 * zoom · undo/redo · Ask AI. Everything that used to be three separate floating bars.
 */
export function CanvasToolbar({
  activeTool, setActiveTool, shapeTool,
  strokeWidth, strokeColor, onStrokeWidthChange,
  viewportScale, onZoomIn, onZoomOut, onZoomReset, onUndo, onRedo, canUndo, canRedo,
  onAskAi, toolLock, onToggleToolLock,
}: CanvasToolbarProps) {
  const [menu, setMenu] = useState<'shape' | 'pen' | null>(null);
  const shapeAnchorRef = useRef<HTMLButtonElement>(null);
  const penAnchorRef = useRef<HTMLButtonElement>(null);

  const geoActive = isGeoShapeKind(activeTool);
  const currentGeo: GeoShapeKind = geoActive ? (activeTool as GeoShapeKind) : shapeTool;
  const currentMeta = GEO_SHAPES.find((g) => g.id === currentGeo);
  const penPreset = strokeWidthToPreset(strokeWidth);

  return (
    <div
      role="toolbar"
      aria-label="Design tools"
      className="pointer-events-none absolute bottom-4 inset-x-0 z-[6000] flex justify-center flowr-editor-toolbar select-none"
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {/* Narrow windows: wrap to a second row instead of hiding tools behind a no-scrollbar strip (QA #8) */}
      <div className={cn(CANVAS_BAR_CLASS, 'pointer-events-auto max-w-[calc(100%-16px)] h-auto min-h-11 py-1 flex-wrap justify-center gap-y-0.5')}>
      {/* Navigate */}
      <ChromeButton label="Select (V)" active={activeTool === 'select'} onClick={() => setActiveTool('select')}>
        <MousePointer2 className="w-4 h-4" />
      </ChromeButton>
      <ChromeButton label="Pan (H)" active={activeTool === 'move'} onClick={() => setActiveTool('move')}>
        <Hand className="w-4 h-4" />
      </ChromeButton>

      <ChromeDivider />

      {/* Shape tool with picker ▾ */}
      <div className="flex items-center">
        <ChromeButton
          label={`${geoLabel(currentGeo)}${currentMeta?.shortcut ? ` (${currentMeta.shortcut})` : ''}`}
          active={geoActive}
          onClick={() => setActiveTool(currentGeo)}
        >
          <GeoIcon kind={currentGeo} className="w-4 h-4" />
        </ChromeButton>
        <button
          ref={shapeAnchorRef}
          type="button"
          aria-label="Shape picker"
          aria-haspopup="menu"
          aria-expanded={menu === 'shape'}
          onClick={() => setMenu((m) => (m === 'shape' ? null : 'shape'))}
          className={cn(
            'flex h-8 w-[18px] items-center justify-center rounded-[8px] cursor-pointer',
            'transition-colors duration-100',
            menu === 'shape' || geoActive
              ? 'bg-[var(--tone-blue-soft)] text-[var(--brand-blue)] hover:bg-[var(--tone-blue-soft)] hover:text-[var(--brand-blue)]'
              : 'text-[var(--bone-70)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]',
          )}
        >
          <ChevronDown className="w-3 h-3" />
        </button>
      </div>

      <ChromeButton label="Arrow (A)" active={activeTool === 'arrow'} onClick={() => setActiveTool('arrow')}>
        <MoveUpRight className="w-4 h-4" />
      </ChromeButton>
      <ChromeButton label="Line (L)" active={activeTool === 'line'} onClick={() => setActiveTool('line')}>
        <Minus className="w-4 h-4" />
      </ChromeButton>

      {/* Pen tool with presets ▾ */}
      <div className="flex items-center">
        <ChromeButton
          label="Draw (P)"
          active={activeTool === 'freedraw'}
          onClick={() => setActiveTool('freedraw')}
        >
          <Pencil className="w-4 h-4" />
        </ChromeButton>
        <button
          ref={penAnchorRef}
          type="button"
          aria-label="Pen presets"
          aria-haspopup="menu"
          aria-expanded={menu === 'pen'}
          onClick={() => setMenu((m) => (m === 'pen' ? null : 'pen'))}
          className={cn(
            'flex h-8 w-[18px] items-center justify-center rounded-[8px] cursor-pointer',
            'transition-colors duration-100',
            menu === 'pen' || activeTool === 'freedraw'
              ? 'bg-[var(--tone-blue-soft)] text-[var(--brand-blue)] hover:bg-[var(--tone-blue-soft)] hover:text-[var(--brand-blue)]'
              : 'text-[var(--bone-70)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]',
          )}
        >
          <ChevronDown className="w-3 h-3" />
        </button>
      </div>

      <ChromeDivider />

      <ChromeButton label="Sticky note (N)" active={activeTool === 'note'} onClick={() => setActiveTool('note')}>
        <StickyNote className="w-4 h-4" />
      </ChromeButton>
      <ChromeButton label="Text (T)" active={activeTool === 'text'} onClick={() => setActiveTool('text')}>
        <Type className="w-4 h-4" />
      </ChromeButton>
      <ChromeButton label="Image (I)" active={activeTool === 'image'} onClick={() => setActiveTool('image')}>
        <ImageIcon className="w-4 h-4" />
      </ChromeButton>
      <ChromeButton label="Section (F)" active={activeTool === 'frame'} onClick={() => setActiveTool('frame')}>
        <Frame className="w-4 h-4" />
      </ChromeButton>

      <ChromeDivider />

      <ChromeButton label="Eraser (E)" active={activeTool === 'eraser'} onClick={() => setActiveTool('eraser')}>
        <Eraser className="w-4 h-4" />
      </ChromeButton>
      <ChromeButton label="Tool lock (Q)" active={toolLock} onClick={onToggleToolLock}>
        <Lock className="w-3.5 h-3.5" />
      </ChromeButton>

      <ChromeDivider />

      {/* Zoom */}
      <ChromeButton label="Zoom out" onClick={onZoomOut}>
        <Minus className="w-3.5 h-3.5" />
      </ChromeButton>
      <button
        type="button"
        onClick={onZoomReset}
        aria-label={`Zoom ${Math.round(viewportScale * 100)} percent, reset to 100%`}
        className="flex h-8 min-w-[48px] items-center justify-center rounded-[8px] px-1.5 text-[11.5px] font-medium tabular-nums text-[var(--bone-80)] cursor-pointer transition-colors duration-100 hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
      >
        {Math.round(viewportScale * 100)}%
      </button>
      <ChromeButton label="Zoom in" onClick={onZoomIn}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <line x1="12" y1="5" x2="12" y2="19" />
          <line x1="5" y1="12" x2="19" y2="12" />
        </svg>
      </ChromeButton>

      <ChromeDivider />

      {/* History */}
      <ChromeButton label="Undo (Ctrl+Z)" onClick={onUndo} disabled={!canUndo}>
        <Undo2 className="w-3.5 h-3.5" />
      </ChromeButton>
      <ChromeButton label="Redo (Ctrl+Y)" onClick={onRedo} disabled={!canRedo}>
        <Redo2 className="w-3.5 h-3.5" />
      </ChromeButton>

      <ChromeDivider />

      {/* Ask AI (tool wiring lands with the canvas agent tools, S8) */}
      <button
        type="button"
        onClick={onAskAi}
        aria-label="Ask AI about this board"
        className="ml-0.5 flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[8px] px-2.5 text-[12.5px] font-medium text-[var(--bone-90)] cursor-pointer transition-colors duration-100 hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
      >
        <AIAvatar className="w-4 h-4" />
        Ask AI
      </button>

      </div>

      {/* Shape picker grid */}
      <AnchoredPopover
        anchor={shapeAnchorRef.current}
        open={menu === 'shape'}
        onClose={() => setMenu(null)}
        label="Shapes"
        align="center"
      >
        <div className="flowr-menu-label">Shapes</div>
        <div className="grid grid-cols-5 gap-1 p-1 pt-0">
          {GEO_SHAPES.map(({ id, label, shortcut }) => {
            const selected = currentGeo === id;
            return (
              <button
                key={id}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                aria-label={`${label}${shortcut ? ` (${shortcut})` : ''}`}
                title={label}
                onClick={() => {
                  setActiveTool(id);
                  setMenu(null);
                }}
                className={cn(
                  'flex h-[38px] w-[38px] items-center justify-center rounded-[8px] border cursor-pointer',
                  'transition-[background-color,border-color,color] duration-150 ease-in-out',
                  selected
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

      {/* Pen presets (stroke width presets with a live preview line) */}
      <AnchoredPopover
        anchor={penAnchorRef.current}
        open={menu === 'pen'}
        onClose={() => setMenu(null)}
        label="Pen presets"
        align="center"
      >
        <div className="flowr-menu-label">Pen</div>
        {STROKE_WIDTH_PRESETS.map((p) => (
          <button
            key={p.key}
            type="button"
            role="menuitemradio"
            aria-checked={penPreset === p.key}
            onClick={() => {
              onStrokeWidthChange(p.width);
              setMenu(null);
            }}
            className="flowr-menu-item justify-between"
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
