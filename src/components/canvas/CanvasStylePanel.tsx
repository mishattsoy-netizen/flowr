"use client";

import { useState, useRef, useEffect, useCallback } from 'react';
import { useEscapeClose, usePopupLayer, usePopupPresence } from '@/components/ui/menu';
import { EditorBlock, CanvasStyleExt } from '@/data/store';
import { useCanvasStore, useCanvasEngineApi } from './CanvasEngineContext';
import { InspectorField } from './inspector/InspectorField';
import { TokenPicker } from './inspector/TokenPicker';
import { FONT_ROLE_OPTIONS } from '@/lib/canvas/tokenBindings';
import { getBlockLabel } from '@/lib/canvas/blockLabel';
import { getCornerRadius } from '@/lib/geometry/outline';
import { isGeoShapeKind } from '@/lib/canvas/geoShapes';
import { textFontCss } from '@/lib/canvas/textFonts';
import { getBoundText } from '@/lib/canvas/boundText';
import { resolvePoints } from '@/lib/geometry/resolvePoints';
import { calculateSplineBounds } from '@/lib/geometry/splines';
import { useDragState } from '@/lib/canvasDragState';
import { cn } from '@/lib/utils';
import { Toggle } from '../ui/Toggle';
import type { CanvasTool } from './CanvasToolbar';
import { ColorPickerPopover } from './ColorPickerPopover';
import { Eye, EyeOff, Check, Scan, ChevronDown, Camera, Copy, Clipboard, Download, Lock, Unlock, Trash2, Frame, Image as ImageIcon, Square as SquareIcon, Type as TypeIcon } from 'lucide-react';
import { toPng, toJpeg } from 'html-to-image';
import { createPortal } from 'react-dom';
import { computeGroupSpacing, computeGroupBounds } from '@/lib/frameLayout';
import { Tooltip } from '@/components/layout/Tooltip';
import { STROKE_WIDTH_PRESETS, strokeWidthToPreset } from '@/lib/canvas/strokePresets';

interface Props {
  /** Embedded in the docked Inspector rail (S2): fills the rail, scrolls inside it, no floating-card chrome. */
  embedded?: boolean;
  selectedIds: Set<string>;
  canvasId: string;
  onAlignLeft: () => void;
  onAlignCenterH: () => void;
  onAlignRight: () => void;
  onAlignTop: () => void;
  onAlignCenterV: () => void;
  onAlignBottom: () => void;
  onDistributeH?: () => void;
  onDistributeV?: () => void;
  onDuplicateSelection?: () => void;
  onDeleteSelection?: () => void;
  activeStyle: CanvasStyleExt;
  onChangeActiveStyle: (s: CanvasStyleExt) => void;
  canvasBgColor: string;
  onCanvasBgColorChange: (color: string) => void;
  canvasBgOpacity: number;
  onCanvasBgOpacityChange: (opacity: number) => void;
  canvasPattern: 'none' | 'grid' | 'dots';
  onCanvasPatternChange: (pattern: 'none' | 'grid' | 'dots') => void;
  canvasPatternOpacity: number;
  onCanvasPatternOpacityChange: (opacity: number) => void;
  canvasPatternColor: string;
  onCanvasPatternColorChange: (color: string) => void;
  activeTool: CanvasTool;
  selectedPointIndex?: number | null;
  captureBg: boolean;
  onCaptureBgChange: (v: boolean) => void;
  captureRatio: 'screen' | '16:9' | '4:3' | '1:1';
  onCaptureRatioChange: (v: 'screen' | '16:9' | '4:3' | '1:1') => void;
  captureOrientation: 'horizontal' | 'vertical';
  onCaptureOrientationChange: (v: 'horizontal' | 'vertical') => void;
  captureScale: number;
  onCaptureScaleChange: (v: number) => void;
  exportFormat: 'png' | 'jpg' | 'svg';
  onExportFormatChange: (v: 'png' | 'jpg' | 'svg') => void;
  fileName: string;
  onFileNameChange: (v: string) => void;
  onCenterContent?: () => void;
}


const PATTERN_ICONS: Record<'none' | 'grid' | 'dots', React.ReactNode> = {
  none: (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" className="flex-shrink-0">
      <circle cx="6" cy="6" r="4.5" />
      <line x1="3" y1="3" x2="9" y2="9" />
    </svg>
  ),
  grid: (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" className="flex-shrink-0">
      <path d="M1 4h10M1 8h10M4 1v10M8 1v10" />
    </svg>
  ),
  dots: (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" className="flex-shrink-0">
      <circle cx="2.5" cy="2.5" r="1" />
      <circle cx="6" cy="2.5" r="1" />
      <circle cx="9.5" cy="2.5" r="1" />
      <circle cx="2.5" cy="6" r="1" />
      <circle cx="6" cy="6" r="1" />
      <circle cx="9.5" cy="6" r="1" />
      <circle cx="2.5" cy="9.5" r="1" />
      <circle cx="6" cy="9.5" r="1" />
      <circle cx="9.5" cy="9.5" r="1" />
    </svg>
  )
};

const PATH_ICONS: Record<'straight' | 'curved' | 'elbow', React.ReactNode> = {
  straight: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="flex-shrink-0">
      <line x1="3" y1="13" x2="13" y2="3" />
    </svg>
  ),
  curved: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="flex-shrink-0">
      <path d="M3 13 C 3 6, 13 10, 13 3" />
    </svg>
  ),
  elbow: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="flex-shrink-0">
      <path d="M3 13 V 3 H 13" />
    </svg>
  ),
};

function PanelSection({ title, children, action, className, collapsible, defaultOpen = true }: { title: string; children: React.ReactNode; action?: React.ReactNode; className?: string; collapsible?: boolean; defaultOpen?: boolean }) {
  const [isOpen, setIsOpen] = useState(defaultOpen);

  return (
    <div className={cn("px-3.5 py-3 border-b border-[var(--rule-10)] last:border-b-0 group/section", className)}>
      <div
        className={cn(
          "flex items-center justify-between select-none",
          isOpen && children ? "mb-2" : "",
          collapsible && "cursor-pointer group"
        )}
        onClick={() => {
          if (collapsible) setIsOpen(!isOpen);
        }}
      >
        <span className="text-[11px] font-ui-label font-medium tracking-[0.01em] text-[var(--bone-60)]">{title}</span>
        <div className="flex items-center gap-1.5">
          {action}
          {collapsible && (
            <ChevronDown
              className={cn(
                "w-3.5 h-3.5 text-[var(--bone-40)] transition-transform duration-200 group-hover:text-[var(--bone-80)]",
                !isOpen && "-rotate-90"
              )}
            />
          )}
        </div>
      </div>
      {(!collapsible || isOpen) && children}
    </div>
  );
}

function SectionCopyPasteAction({
  onCopy,
  onPaste,
  hasCopied,
  copyTooltip,
  pasteTooltip,
}: {
  onCopy: () => void;
  onPaste?: () => void;
  hasCopied: boolean;
  copyTooltip: string;
  pasteTooltip: string;
}) {
  const [copiedSuccess, setCopiedSuccess] = useState(false);
  const [pastedSuccess, setPastedSuccess] = useState(false);

  const handleCopyClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onCopy();
    setCopiedSuccess(true);
    setTimeout(() => setCopiedSuccess(false), 1200);
  };

  const handlePasteClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!onPaste || !hasCopied) return;
    onPaste();
    setPastedSuccess(true);
    setTimeout(() => setPastedSuccess(false), 1200);
  };

  return (
    <div className="flex items-center gap-1 opacity-0 group-hover/section:opacity-85 transition-opacity duration-150">
      <Tooltip content={pastedSuccess ? "Pasted!" : hasCopied ? pasteTooltip : "Nothing to paste"} position="top" delay={300}>
        <button
          onClick={handlePasteClick}
          className={cn(
            "w-4.5 h-4.5 rounded-[5px] flex items-center justify-center transition-all",
            hasCopied
              ? "text-[var(--bone-100)] opacity-60 hover:opacity-100 hover:bg-[var(--bone-10)] cursor-pointer"
              : "text-[var(--bone-100)] opacity-10 cursor-not-allowed"
          )}
        >
          {pastedSuccess ? <Check className="w-3 h-3" /> : <Clipboard className="w-3 h-3" />}
        </button>
      </Tooltip>
      <Tooltip content={copiedSuccess ? "Copied!" : copyTooltip} position="top" delay={300}>
        <button
          onClick={handleCopyClick}
          className="w-4.5 h-4.5 rounded-[5px] flex items-center justify-center text-[var(--bone-60)] hover:text-[var(--bone-100)] hover:bg-[var(--bone-10)] transition-all cursor-pointer"
        >
          {copiedSuccess ? <Check className="w-3 h-3 text-[var(--bone-90)]" /> : <Copy className="w-3 h-3" />}
        </button>
      </Tooltip>
    </div>
  );
}

function PropRow({
  label,
  children,
  scrub,
}: {
  label: string;
  children: React.ReactNode;
  scrub?: {
    value: number;
    onChange: (v: number) => void;
    step?: number;
    min?: number;
  };
}) {
  return (
    <div className="flex items-center gap-2 min-h-[28px] mb-1.5 last:mb-0">
      {scrub ? (
        <Tooltip content="Drag left/right to scrub value" position="top" delay={300}>
          <span
            onPointerDown={(e) => {
              e.preventDefault();
              const startX = e.clientX;
              const startValue = scrub.value;
              const step = scrub.step ?? 1;
              const min = scrub.min;

              const handlePointerMove = (ev: PointerEvent) => {
                const dx = ev.clientX - startX;
                let newVal = startValue + dx * step;
                if (min !== undefined && newVal < min) {
                  newVal = min;
                }
                newVal = step % 1 === 0 ? Math.round(newVal) : Math.round(newVal * 10) / 10;
                scrub.onChange(newVal);
              };

              const handlePointerUp = () => {
                document.removeEventListener('pointermove', handlePointerMove);
                document.removeEventListener('pointerup', handlePointerUp);
                document.body.style.cursor = '';
              };

              document.addEventListener('pointermove', handlePointerMove);
              document.addEventListener('pointerup', handlePointerUp);
              document.body.style.cursor = 'ew-resize';
            }}
            className="w-[44px] text-[11px] text-[var(--bone-30)] hover:text-[var(--bone-100)] active:text-[var(--brand-blue)] cursor-ew-resize select-none flex-shrink-0 transition-colors"
          >
            {label}
          </span>
        </Tooltip>
      ) : (
        <span className="w-[44px] text-[11px] text-[var(--bone-45)] flex-shrink-0">{label}</span>
      )}
      <div className="flex-1 flex items-center gap-1">{children}</div>
    </div>
  );
}

interface SidebarInputProps {
  prefix: React.ReactNode;
  value: string | number;
  onChange: (v: string) => void;
  title?: string;
  scrub?: {
    value: number;
    onChange: (v: number) => void;
    step?: number;
    min?: number;
  };
}

function SidebarInput({ prefix, value, onChange, title, scrub }: SidebarInputProps) {
  const [isScrubbing, setIsScrubbing] = useState(false);

  const inputEl = (
    <div 
      className={cn(
        "flex-1 min-w-0 h-7 rounded-[var(--radius-small)] flex items-center px-2 gap-1.5 transition-colors border border-[var(--bone-10)] focus-within:border-[var(--brand-blue)]",
        isScrubbing 
          ? "bg-[var(--bone-10)]" 
          : "bg-[var(--card-bg)] [&:not(:focus-within)]:hover:bg-[var(--hover-bg)] focus-within:bg-[var(--card-bg)]"
      )}
    >
      {scrub ? (
        <Tooltip content="Drag to adjust" position="top" delay={300}>
          <div
            onPointerDown={(e) => {
              e.preventDefault();
              setIsScrubbing(true);
              const startX = e.clientX;
              const startValue = scrub.value;
              const step = scrub.step ?? 1;
              const min = scrub.min;

              const handlePointerMove = (ev: PointerEvent) => {
                const dx = ev.clientX - startX;
                let newVal = startValue + dx * step;
                if (min !== undefined && newVal < min) {
                  newVal = min;
                }
                newVal = step % 1 === 0 ? Math.round(newVal) : Math.round(newVal * 10) / 10;
                scrub.onChange(newVal);
              };

              const handlePointerUp = () => {
                document.removeEventListener('pointermove', handlePointerMove);
                document.removeEventListener('pointerup', handlePointerUp);
                document.body.style.cursor = '';
                setIsScrubbing(false);
              };

              document.addEventListener('pointermove', handlePointerMove);
              document.addEventListener('pointerup', handlePointerUp);
              document.body.style.cursor = 'ew-resize';
            }}
            className="cursor-ew-resize select-none flex-shrink-0 text-[var(--bone-45)] hover:text-[var(--bone-100)] active:text-[var(--brand-blue)] flex items-center justify-center transition-colors"
          >
            {prefix}
          </div>
        </Tooltip>
      ) : (
        <div className="flex-shrink-0 text-[var(--bone-45)] flex items-center justify-center select-none">
          {prefix}
        </div>
      )}
      <input
        className="w-full bg-transparent border-none outline-none text-[11.5px] text-[var(--bone-90)] focus:text-[var(--bone-100)] p-0 m-0"
        value={value}
        onChange={e => onChange(e.target.value)}
      />
    </div>
  );

  return title ? (
    <Tooltip content={title} position="top" delay={300}>
      {inputEl}
    </Tooltip>
  ) : inputEl;
}

function BlockGlyph({ block }: { block: EditorBlock }) {
  if (block.type === 'frame') return <Frame className="w-3.5 h-3.5" />;
  if (block.type === 'text') return <TypeIcon className="w-3.5 h-3.5" />;
  if (block.type === 'image') return <ImageIcon className="w-3.5 h-3.5" />;
  if (block.shapeKind === 'arrow' || block.shapeKind === 'line' || block.shapeKind === 'freedraw') {
    return (
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 13 13 3M6 3h7v7" />
      </svg>
    );
  }
  return <SquareIcon className="w-3.5 h-3.5" />;
}

function PillInput({ value, onChange }: { value: string | number; onChange: (v: string) => void }) {
  return (
    <input
      className="flex-1 w-0 h-7 min-w-0 bg-[var(--card-bg)] rounded-[var(--radius-small)] text-center text-[11.5px] text-[var(--bone-90)] border border-[var(--bone-10)] focus:border-[var(--brand-blue)] [&:not(:focus)]:hover:bg-[var(--hover-bg)] focus:bg-[var(--card-bg)] outline-none focus:text-[var(--bone-100)] transition-none"
      value={value}
      onChange={e => onChange(e.target.value)}
    />
  );
}

function AlignBtn({ title, children, onClick }: { title: string; children: React.ReactNode; onClick: () => void }) {
  return (
    <Tooltip content={title} position="top" delay={300}>
      <button
        onClick={onClick}
        className="flex-1 h-7 rounded-[var(--radius-small)] flex items-center justify-center text-[var(--bone-60)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-10)] transition-none"
      >
        {children}
      </button>
    </Tooltip>
  );
}

/** Sliding-pill tab group — same behaviour as the nav slider */
function SliderGroup<T extends string>({
  options,
  value,
  onChange,
  renderLabel,
  getTooltip,
}: {
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  renderLabel?: (v: T) => React.ReactNode;
  getTooltip?: (v: T) => string;
}) {
  const activeIdx = options.indexOf(value);
  const numOptions = options.length;

  return (
    <div
      className="relative flex h-7 w-full items-center rounded-[var(--radius-small)] border border-[var(--bone-10)] bg-[var(--card-bg)] p-[2px]"
    >
      {/* Animated sliding pill */}
      <div
        className="absolute top-[2px] bottom-[2px] rounded-[4px] bg-[var(--brand-blue)] pointer-events-none transition-all duration-200 ease-out"
        style={{
          width: `calc((100% - 4px) / ${numOptions})`,
          left: `calc(2px + ${activeIdx} * (100% - 4px) / ${numOptions})`,
        }}
      />
      {options.map(opt => {
        const text = getTooltip ? getTooltip(opt) : undefined;
        const btn = (
          <button
            key={opt}
            onClick={() => onChange(opt)}
            aria-label={text}
            aria-pressed={value === opt}
            title={text}
            className={cn(
              'relative z-10 flex-1 h-full flex items-center justify-center gap-1 text-[11px] font-medium rounded-[4px] transition-colors duration-150 cursor-pointer',
              value === opt
                ? 'text-[var(--bone-100)]'
                : 'text-[var(--bone-60)] hover:text-[var(--bone-100)]'
            )}
          >
            {renderLabel ? renderLabel(opt) : opt}
          </button>
        );
        return text ? (
          <Tooltip key={opt} content={text} position="top" delay={300}>
            {btn}
          </Tooltip>
        ) : btn;
      })}
    </div>
  );
}


/** Stroke width presets (thin/medium/bold) live in one place shared with arrow creation —
 *  see strokePresets.ts. Arrowhead size is always derived from this, never set manually. */

function ExportSelect({
  value,
  onChange,
  options,
  iconOnly,
  align = 'left',
  popupWidth,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string; icon?: React.ReactNode }[];
  iconOnly?: boolean;
  align?: 'left' | 'right';
  popupWidth?: number;
}) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const posRef = useRef({ top: 0, left: 0, width: 0 });
  const presence = usePopupPresence(open);
  useEscapeClose(open, () => setOpen(false));
  usePopupLayer(open, () => setOpen(false));

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (
        btnRef.current && !btnRef.current.contains(e.target as Node) &&
        popupRef.current && !popupRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', handler);
    return () => document.removeEventListener('pointerdown', handler);
  }, [open]);

  const width = popupWidth ?? posRef.current.width;
  const popupHeight = options.length * 25 + 8;
  const flipped = posRef.current.top + popupHeight > window.innerHeight - 10;

  return (
    <div className="relative">
      <button
        ref={btnRef}
        onClick={() => {
          if (!open && btnRef.current) {
            const r = btnRef.current.getBoundingClientRect();
            posRef.current = { top: r.bottom + 4, left: r.left, width: r.width };
          }
          setOpen(prev => !prev);
        }}
        className={cn(
          "w-full h-7 rounded-[var(--radius-small)] text-[11px] border outline-none px-2 flex items-center justify-between gap-1 cursor-pointer transition-none",
          open 
            ? "border-[var(--brand-blue)] bg-[var(--card-bg)] text-[var(--bone-100)]" 
            : "border-[var(--bone-10)] bg-[var(--card-bg)] text-[var(--bone-90)] focus:border-[var(--brand-blue)] [&:not(:focus)]:hover:bg-[var(--hover-bg)]"
        )}
      >
        {iconOnly ? (
          options.find(o => o.value === value)?.icon
        ) : (
          <span className="truncate">{options.find(o => o.value === value)?.label ?? value}</span>
        )}
        <ChevronDown className={cn("w-3 h-3 flex-shrink-0 text-[var(--bone-40)] transition-transform", open && "rotate-180")} />
      </button>
      {presence.mounted && createPortal(
        <div
          ref={popupRef}
          style={{ 
            position: 'fixed', 
            top: (() => {
              const popupHeight = options.length * 25 + 8;
              let t = posRef.current.top;
              if (t + popupHeight > window.innerHeight - 10) {
                t = Math.max(10, posRef.current.top - 28 - popupHeight - 8); // 28px is trigger h-7 height, 8px gap
              }
              return t;
            })(),
            left: align === 'right' 
              ? posRef.current.left + posRef.current.width - width
              : posRef.current.left, 
            width: width 
          }}
          className="z-[200] flowr-menu flex flex-col canvas-floating-panel"
          data-popup-state={presence.state}
          data-popup-motion={flipped ? (align === 'right' ? 'up-right' : 'up-left') : (align === 'right' ? 'down-right' : 'down-left')}
        >
          {options.map(({ value: optVal, label, icon }) => (
            <button
              key={optVal}
              onClick={() => { onChange(optVal); setOpen(false); }}
              className={cn(
                "w-full h-[25px] px-2 rounded-[var(--radius-small)] text-[10px] text-left flex items-center gap-1.5 text-[var(--bone-80)] hover:text-[var(--bone-100)] hover:bg-[var(--hover-bg)] transition-none cursor-pointer border-none outline-none bg-transparent",
                optVal === value && "bg-[var(--hover-bg)] text-[var(--bone-100)]"
              )}
            >
              {icon && <span className="shrink-0">{icon}</span>}
              <span className="truncate">{label}</span>
              {optVal === value && <Check className="flowr-menu-check w-2.5 h-2.5 shrink-0 ml-auto" />}
            </button>
          ))}
        </div>,
        document.body
      )}
    </div>
  );
}

const ARROWHEAD_ICONS: Record<string, React.ReactNode> = {
  none: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" className="opacity-60 flex-shrink-0">
      <line x1="4" y1="8" x2="14" y2="8" />
    </svg>
  ),
  arrow: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="opacity-60 flex-shrink-0">
      <line x1="8" y1="8" x2="14" y2="8" />
      <path d="M8,4.5 L3,8 L8,11.5" fill="none" />
    </svg>
  ),
  triangle: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="opacity-60 flex-shrink-0">
      <line x1="8" y1="8" x2="14" y2="8" />
      <polygon points="8,5 3,8 8,11" fill="none" />
    </svg>
  ),
  'filled-triangle': (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="opacity-60 flex-shrink-0">
      <line x1="8" y1="8" x2="14" y2="8" />
      <polygon points="8,5 3,8 8,11" fill="currentColor" />
    </svg>
  ),
  circle: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="opacity-60 flex-shrink-0">
      <line x1="8" y1="8" x2="14" y2="8" />
      <circle cx="5" cy="8" r="2.5" fill="currentColor" />
    </svg>
  ),
  diamond: (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="opacity-60 flex-shrink-0">
      <line x1="8" y1="8" x2="14" y2="8" />
      <polygon points="5,5 2,8 5,11 8,8" fill="currentColor" />
    </svg>
  ),
  'reverse-triangle': (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="opacity-60 flex-shrink-0">
      <line x1="8" y1="8" x2="14" y2="8" />
      <polygon points="3,8 8,5 8,11" fill="currentColor" />
    </svg>
  ),
};

function ArrowheadDropdown({
  value,
  onChange,
  align = 'left',
}: {
  value: string;
  onChange: (type: string) => void;
  align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const posRef = useRef({ top: 0, left: 0, width: 0 });
  const presence = usePopupPresence(open);
  useEscapeClose(open, () => setOpen(false));
  usePopupLayer(open, () => setOpen(false));

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (
        btnRef.current && !btnRef.current.contains(e.target as Node) &&
        popupRef.current && !popupRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', handler);
    return () => document.removeEventListener('pointerdown', handler);
  }, [open]);

  const flipped = posRef.current.top + 186 > window.innerHeight - 10;
  const labels: Record<string, string> = {
    none: 'None',
    arrow: 'Arrow',
    'filled-triangle': 'Filled',
    triangle: 'Outline',
    circle: 'Circle',
    diamond: 'Diamond',
    'reverse-triangle': 'Reverse',
  };

  return (
    <div className="relative">
      <button
        ref={btnRef}
        onClick={() => {
          if (!open && btnRef.current) {
            const r = btnRef.current.getBoundingClientRect();
            posRef.current = { top: r.bottom + 4, left: r.left, width: r.width };
          }
          setOpen(prev => !prev);
        }}
        className={cn(
          "w-full h-7 rounded-[var(--radius-small)] border outline-none px-1.5 flex items-center justify-between gap-0.5 cursor-pointer transition-none",
          open 
            ? "border-[var(--brand-blue)] bg-[var(--card-bg)] text-[var(--bone-100)]" 
            : "border-[var(--bone-10)] bg-[var(--card-bg)] text-[var(--bone-90)] focus:border-[var(--brand-blue)] [&:not(:focus)]:hover:bg-[var(--hover-bg)]"
        )}
      >
        <span className={cn("flex items-center justify-center flex-1 min-w-0", align === 'right' && "scale-x-[-1]")}>
          {ARROWHEAD_ICONS[value] || ARROWHEAD_ICONS['none']}
        </span>
        <ChevronDown className={cn("w-3 h-3 flex-shrink-0 text-[var(--bone-40)] transition-transform", open && "rotate-180")} />
      </button>
      {presence.mounted && createPortal(
        <div
          ref={popupRef}
          style={{ 
            position: 'fixed', 
            top: (() => {
              const popupHeight = 186; // 7 options * 25px + padding/gap
              let t = posRef.current.top;
              if (t + popupHeight > window.innerHeight - 10) {
                t = Math.max(10, posRef.current.top - 28 - popupHeight - 8); // 28px trigger height, 8px gap
              }
              return t;
            })(),
            left: align === 'right' 
              ? posRef.current.left + posRef.current.width - 120 
              : posRef.current.left, 
            width: 120 
          }}
          className="z-[200] flowr-menu flex flex-col canvas-floating-panel"
          data-popup-state={presence.state}
          data-popup-motion={flipped ? (align === 'right' ? 'up-right' : 'up-left') : (align === 'right' ? 'down-right' : 'down-left')}
        >
          {Object.entries(labels).map(([key, label]) => (
            <button
              key={key}
              onClick={() => { onChange(key); setOpen(false); }}
              className={cn(
                "w-full h-[25px] px-2 rounded-[var(--radius-small)] text-[10px] text-left flex items-center gap-1.5 text-[var(--bone-80)] hover:text-[var(--bone-100)] hover:bg-[var(--hover-bg)] transition-none cursor-pointer border-none outline-none bg-transparent",
                key === value && "bg-[var(--hover-bg)] text-[var(--bone-100)]"
              )}
            >
              <span className={cn("shrink-0 flex items-center justify-center", align === 'right' && "scale-x-[-1]")}>
                {ARROWHEAD_ICONS[key] || ARROWHEAD_ICONS['none']}
              </span>
              <span>{label}</span>
              {key === value && <Check className="flowr-menu-check w-2.5 h-2.5 shrink-0 ml-auto" />}
            </button>
          ))}
        </div>,
        document.body
      )}
    </div>
  );
}


export function CanvasStylePanel({
  selectedIds, canvasId,
  onAlignLeft, onAlignCenterH, onAlignRight,
  onAlignTop, onAlignCenterV, onAlignBottom,
  onDistributeH, onDistributeV,
  onDuplicateSelection, onDeleteSelection,
  activeStyle, onChangeActiveStyle,
  canvasBgColor, onCanvasBgColorChange,
  canvasBgOpacity, onCanvasBgOpacityChange,
  canvasPattern, onCanvasPatternChange,
  canvasPatternOpacity, onCanvasPatternOpacityChange,
  canvasPatternColor, onCanvasPatternColorChange,
  activeTool,
  selectedPointIndex,
  captureBg, onCaptureBgChange,
  captureRatio, onCaptureRatioChange,
  captureOrientation, onCaptureOrientationChange,
  captureScale, onCaptureScaleChange,
  exportFormat, onExportFormatChange,
  fileName, onFileNameChange,
  embedded = false,
}: Props) {
  const blocks = useCanvasStore(s => s.blocks);
  const engineApi = useCanvasEngineApi();
  const activePageName = useCanvasStore(s => s.pages.find(p => p.id === s.activePageId)?.name ?? '');
  const updateCanvasBlock = useCanvasStore(s => s.updateCanvasBlock);
  const updateCanvasBlocks = useCanvasStore(s => s.updateCanvasBlocks);
  const [activePicker, setActivePicker] = useState<'bg' | 'pattern' | 'fill' | 'border' | null>(null);
  const outerRef = useRef<HTMLDivElement>(null);
  const [pickerPos, setPickerPos] = useState({ top: 0, left: 0 });
  const [hiddenColors, setHiddenColors] = useState<Record<string, boolean>>({});
  const prevFillRef = useRef<string>('#ffffff');
  const prevFillOpacityRef = useRef<number>(1);
  const prevStrokeRef = useRef<string>('#ffffff');
  const prevStrokeOpacityRef = useRef<number>(1);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewSize, setPreviewSize] = useState<{w: number; h: number} | null>(null);
  const [capturing, setCapturing] = useState(false);
  const capturingRef = useRef(false);
  const [copySuccess, setCopySuccess] = useState(false);
  const [downloadSuccess, setDownloadSuccess] = useState(false);
  const [hasGeneratedPreview, setHasGeneratedPreview] = useState(false);

  const handleCapture = useCallback(async () => {
    const el = document.getElementById('canvas-viewport-export');
    if (!el || capturingRef.current) return;
    capturingRef.current = true;
    setCapturing(true);
    setPreviewUrl(null);
    setPreviewSize(null);

    const startTime = Date.now();
    let w = el.offsetWidth;
    let h = el.offsetHeight;
    const scale = captureScale;

    try {
      const captureOpts = {
        pixelRatio: scale,
        backgroundColor: captureBg ? (canvasBgColor === 'default' ? resolveCSSVar('--app-background') : canvasBgColor) : undefined,
        style: { transform: 'none', transformOrigin: '0 0' },
      };
      let dataUrl = exportFormat === 'jpg'
        ? await toJpeg(el as HTMLElement, { ...captureOpts, quality: 0.92 })
        : await toPng(el as HTMLElement, captureOpts);

      // Crop to aspect ratio
      if (captureRatio !== 'screen') {
        const [rw, rh] = captureRatio.split(':').map(Number);
        const targetRatio = rw / rh;
        const img = new Image();
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = reject;
          img.src = dataUrl;
        });
        let cropW = img.width, cropH = img.height;
        if (img.width / img.height > targetRatio) cropW = img.height * targetRatio;
        else cropH = img.width / targetRatio;
        const c = document.createElement('canvas');
        c.width = cropW;
        c.height = cropH;
        const ctx = c.getContext('2d')!;
        ctx.drawImage(img, (img.width - cropW) / 2, (img.height - cropH) / 2, cropW, cropH, 0, 0, cropW, cropH);
        const mime = exportFormat === 'jpg' ? 'image/jpeg' : 'image/png';
        dataUrl = c.toDataURL(mime, 0.92);
        w = cropW;
        h = cropH;
      }

      // Rotate for vertical orientation
      if (captureOrientation === 'vertical') {
        const img = new Image();
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = reject;
          img.src = dataUrl;
        });
        const c = document.createElement('canvas');
        c.width = img.height;
        c.height = img.width;
        const ctx = c.getContext('2d')!;
        ctx.translate(c.width / 2, c.height / 2);
        ctx.rotate(90 * Math.PI / 180);
        ctx.drawImage(img, -img.width / 2, -img.height / 2);
        const mime = exportFormat === 'jpg' ? 'image/jpeg' : 'image/png';
        dataUrl = c.toDataURL(mime, 0.92);
        [w, h] = [h, w];
      }

      const elapsed = Date.now() - startTime;
      if (elapsed < 2000) await new Promise(r => setTimeout(r, 2000 - elapsed));

      const finalImg = new Image();
      await new Promise<void>((resolve, reject) => {
        finalImg.onload = () => resolve();
        finalImg.onerror = reject;
        finalImg.src = dataUrl;
      });

      setPreviewUrl(dataUrl);
      setPreviewSize({ w: finalImg.width, h: finalImg.height });
    } catch {}
    capturingRef.current = false;
    setCapturing(false);
  }, [captureScale, captureRatio, captureOrientation, captureBg, exportFormat, canvasBgColor]);

  useEffect(() => {
    if (hasGeneratedPreview) {
      handleCapture();
    }
  }, [captureScale, captureRatio, captureOrientation, captureBg, exportFormat, hasGeneratedPreview, handleCapture]);

  function resolveCSSVar(name: string): string {
    if (typeof document === 'undefined') return '#000000';
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  function makeScrub(initVal: number, onChange: (v: number) => void, step = 1, min = 0, max = 100) {
    return (e: React.PointerEvent) => {
      e.preventDefault();
      const startX = e.clientX;
      const startVal = initVal;
      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX;
        let newVal = Math.round((startVal + dx * 0.5) / step) * step;
        newVal = Math.min(max, Math.max(min, newVal));
        onChange(newVal);
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        document.body.style.cursor = '';
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      document.body.style.cursor = 'ew-resize';
    };
  }

  const togglePicker = (picker: 'bg' | 'pattern' | 'fill' | 'border', e: React.MouseEvent) => {
    e.stopPropagation();
    if (activePicker === picker) {
      setActivePicker(null);
    } else {
      const rect = e.currentTarget.getBoundingClientRect();
      const outerRect = outerRef.current?.getBoundingClientRect();
      if (outerRect) {
        // Float popover 10px to the left of the style panel
        const leftPos = outerRect.left - 240; // 230px popover width + 10px spacing
        const popoverHeight = 440;
        
        // Align bottom edge of color picker popover with bottom edge of style panel
        let topPos = outerRect.bottom - popoverHeight;
        
        // Clamp top to keep popover fully inside visible viewport top margin
        if (topPos < 10) topPos = 10;
        
        setPickerPos({ left: leftPos, top: topPos });
      }
      setActivePicker(picker);
    }
  };

  const selected = blocks.filter(b => selectedIds.has(b.id));
  const hasSelection = selected.length > 0;
  const isDark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark');

  const isShapeTool = isGeoShapeKind(activeTool) || (['freedraw', 'line', 'arrow', 'note'] as string[]).includes(activeTool);
  const showShapeCustomization = hasSelection || isShapeTool;

  // ─── Frame / Group selection analysis ──────────────────────
  const isSingleFrame = selected.length === 1 && selected[0].type === 'frame';
  const isSingleText = selected.length === 1 && selected[0].type === 'text';
  const isGroupSelection = selected.length > 1 && selected.every(b => b.groupId && b.groupId === selected[0].groupId);
  const groupSpacing = isGroupSelection ? computeGroupSpacing(selected) : null;

  const ref = hasSelection ? selected[0] : null;
  const style = hasSelection ? (ref?.canvasStyleExt ?? {}) : activeStyle;

  const activeDrag = useDragState(s => ref ? s.offsets[ref.id] : undefined);
  const displayWidth = activeDrag?.resizeW ?? ref?.width ?? 0;
  const displayHeight = activeDrag?.resizeH ?? ref?.height ?? 0;
  const displayX = activeDrag ? (activeDrag.resizeX ?? ((activeDrag.startX ?? ref?.x ?? 0) + activeDrag.dx)) : (ref?.x ?? 0);
  const displayY = activeDrag ? (activeDrag.resizeY ?? ((activeDrag.startY ?? ref?.y ?? 0) + activeDrag.dy)) : (ref?.y ?? 0);
  const displayRotation = activeDrag?.rotation ?? style.rotation ?? 0;
  const rotationsMixed = hasSelection && selected.length > 1 && !activeDrag &&
    new Set(selected.map(b => b.canvasStyleExt?.rotation ?? 0)).size > 1;

  const isArrowToolActive = activeTool === 'arrow' || activeTool === 'line';
  const isArrowSelected = hasSelection && selected.every(b => b.shapeKind === 'arrow' || b.shapeKind === 'line');
  const isArrowMode = isArrowSelected || (!hasSelection && isArrowToolActive);
  const isArrowOnlyToolActive = activeTool === 'arrow';
  const isArrowOnlySelected = hasSelection && selected.every(b => b.shapeKind === 'arrow');
  const isArrowheadAllowed = isArrowOnlySelected || (!hasSelection && isArrowOnlyToolActive);
  const isElbowArrow = hasSelection && selected.length === 1 && (selected[0].shapeKind === 'arrow' || selected[0].shapeKind === 'line') && selected[0].pathMode === 'elbow';

  const isArrow = ref?.shapeKind === 'arrow' || ref?.shapeKind === 'line' || ref?.shapeKind === 'freedraw';
  let arrowBounds: { x: number; y: number; w: number; h: number } | null = null;
  if (isArrow && ref?.points?.length) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of ref.points) {
      if (p[0] < minX) minX = p[0];
      if (p[1] < minY) minY = p[1];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] > maxY) maxY = p[1];
    }
    const pad = 6 + Math.max(1, ref.canvasStyleExt?.strokeWidth ?? 2) * 4.5;
    arrowBounds = { x: minX - pad, y: minY - pad, w: Math.max(maxX - minX + pad * 2, 1), h: Math.max(maxY - minY + pad * 2, 1) };
  }

  // ─── Mixed values across a multi-selection (null → the InspectorField shows "Mixed") ───
  const mixedX = selected.length > 1 && !isArrow && new Set(selected.map(b => Math.round(b.x ?? 0))).size > 1;
  const mixedY = selected.length > 1 && !isArrow && new Set(selected.map(b => Math.round(b.y ?? 0))).size > 1;
  const mixedW = selected.length > 1 && new Set(selected.map(b => Math.round(b.width ?? 0))).size > 1;
  const mixedH = selected.length > 1 && new Set(selected.map(b => Math.round(b.height ?? 0))).size > 1;
  const mixedOpacity = selected.length > 1 && new Set(selected.map(b => Math.round((b.canvasStyleExt?.opacity ?? 1) * 100))).size > 1;
  const supportsRadius = hasSelection && !!ref && !isArrow && (
    ref.type === 'frame' || (ref.type === 'shape' && (ref.shapeKind ?? 'rect') === 'rect')
  );

  // Inspector edits are undoable: one labelled history entry per gesture / burst (same key within 700ms merges).
  function markInsp(label: string, keySuffix?: string) {
    if (!hasSelection) return;
    engineApi.getState().mark({
      label,
      key: `insp:${label}:${[...selectedIds].sort().join(',')}${keySuffix ? ':' + keySuffix : ''}`,
      windowMs: 700,
    });
  }

  /** Patch a block field across the selection (or active tool style) and push a labelled undo mark. */
  function updateField(patch: Partial<EditorBlock>, label = 'Style') {
    if (!hasSelection) return;
    selected.forEach(b => updateCanvasBlock(b.id, patch));
    markInsp(label);
  }

  function commitName() {
    if (nameDraft === null || !ref) return;
    const next = nameDraft.trim();
    setNameDraft(null);
    if (next === getBlockLabel(ref)) return;
    if (next) {
      updateCanvasBlock(ref.id, { canvasStyleExt: { ...(ref.canvasStyleExt ?? {}), name: next } });
    } else {
      const ext = { ...(ref.canvasStyleExt ?? {}) };
      delete ext.name;
      updateCanvasBlock(ref.id, { canvasStyleExt: ext });
    }
    markInsp('Rename');
  }

  function updateStyle(patch: Partial<CanvasStyleExt>, label = 'Style') {
    if (hasSelection) {
      if ('rotation' in patch && selected.length > 1) {
        // Group rotation: orbit all blocks around the group's center
        const firstRotation = selected[0].canvasStyleExt?.rotation ?? 0;
        const newRotation = patch.rotation ?? 0;
        const deltaDeg = newRotation - firstRotation;
        if (deltaDeg !== 0) {
          // Compute group bounding box center from current positions
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
          selected.forEach(b => {
            const bx = b.x ?? 0, by = b.y ?? 0, bw = b.width ?? 0, bh = b.height ?? 0;
            const s = b.canvasStyleExt ?? {};
            const sw = (s.strokeWidth ?? 1.5) / 2;
            let l = bx - sw, t = by - sw, r = bx + bw + sw, bt = by + bh + sw;
            if (l < minX) minX = l;
            if (t < minY) minY = t;
            if (r > maxX) maxX = r;
            if (bt > maxY) maxY = bt;
          });
          const groupCx = (minX + maxX) / 2;
          const groupCy = (minY + maxY) / 2;

          const rad = (deltaDeg * Math.PI) / 180;
          const cos = Math.cos(rad);
          const sin = Math.sin(rad);

          selected.forEach(b => {
            const bx = b.x ?? 0, by = b.y ?? 0, bw = b.width ?? 0, bh = b.height ?? 0;
            const relCx = bx + bw / 2 - groupCx;
            const relCy = by + bh / 2 - groupCy;
            const newRelCx = relCx * cos - relCy * sin;
            const newRelCy = relCx * sin + relCy * cos;

            let blockRotation = ((b.canvasStyleExt?.rotation ?? 0) + deltaDeg) % 360;
            if (blockRotation > 180) blockRotation -= 360;

            updateCanvasBlock(b.id, {
              x: groupCx + newRelCx - bw / 2,
              y: groupCy + newRelCy - bh / 2,
              canvasStyleExt: { ...(b.canvasStyleExt ?? {}), rotation: blockRotation },
            });
          });
        }
      } else {
        selected.forEach(b => {
          let extra = {};
          if ('rotation' in patch && (b.shapeKind === 'arrow' || b.shapeKind === 'line' || b.shapeKind === 'freedraw')) {
            const resolved = resolvePoints(b, blocks);
            const { minX, minY, maxX, maxY } = calculateSplineBounds(resolved, b.editMode, b.pointRadiuses);
            const pad = 6;
            const cx = minX - pad + Math.max(maxX - minX + pad * 2, 1) / 2;
            const cy = minY - pad + Math.max(maxY - minY + pad * 2, 1) / 2;
            if (!b.canvasStyleExt?.pivot) {
              extra = { pivot: [cx, cy] };
            }
          }
          updateCanvasBlock(b.id, { canvasStyleExt: { ...(b.canvasStyleExt ?? {}), ...patch, ...extra } });
        });
      }
    }
    if (hasSelection) markInsp(label);
    onChangeActiveStyle({ ...activeStyle, ...patch });
  }

  function updateGeom(patch: Partial<Pick<EditorBlock, 'x' | 'y' | 'width' | 'height'>>, label = 'Move') {
    if (hasSelection) {
      selected.forEach(b => updateCanvasBlock(b.id, patch));
      markInsp(label);
    }
  }

  function updateBlockFields(patch: Partial<Pick<EditorBlock, 'startArrowhead' | 'endArrowhead' | 'editMode' | 'pointRadiuses' | 'pathMode'>>, label = 'Style') {
    if (hasSelection) {
      selected.forEach(b => updateCanvasBlock(b.id, patch));
      markInsp(label);
    } else {
      onChangeActiveStyle({ ...activeStyle, ...patch as any });
    }
  }

  const handleWidthChange = (w: number) => {
    const currentW = ref?.width ?? 0;
    const currentH = ref?.height ?? 0;
    if (style.aspectRatioLocked && currentW > 0 && currentH > 0) {
      const ratio = currentW / currentH;
      updateGeom({ width: w, height: Math.round(w / ratio) }, 'Resize');
    } else {
      updateGeom({ width: w }, 'Resize');
    }
  };

  const handleHeightChange = (h: number) => {
    const currentW = ref?.width ?? 0;
    const currentH = ref?.height ?? 0;
    if (style.aspectRatioLocked && currentW > 0 && currentH > 0) {
      const ratio = currentW / currentH;
      updateGeom({ height: h, width: Math.round(h * ratio) }, 'Resize');
    } else {
      updateGeom({ height: h }, 'Resize');
    }
  };

  const rotate90 = () => {
    let next = ((style.rotation ?? 0) + 90) % 360;
    if (next > 180) next -= 360;
    updateStyle({ rotation: next });
  };
  const toggleFlipH = () => {
    updateStyle({ flipH: !style.flipH });
  };
  const toggleFlipV = () => {
    updateStyle({ flipV: !style.flipV });
  };

  // Arrow-specific geometry handlers — translate/scale points instead of setting block.x/y/width/height
  function handleArrowPosChange(deltaX: number, deltaY: number) {
    if (!isArrow || !ref?.points) return;
    selected.forEach(b => {
      if (b.points) {
        updateCanvasBlock(b.id, {
          points: b.points.map(p => [p[0] + deltaX, p[1] + deltaY] as [number, number])
        });
      }
    });
    markInsp('Move');
  }
  function handleArrowXChange(newX: number) {
    if (!isArrow || !arrowBounds || !ref?.points) return;
    const delta = newX - arrowBounds.x;
    handleArrowPosChange(delta, 0);
  }
  function handleArrowYChange(newY: number) {
    if (!isArrow || !arrowBounds || !ref?.points) return;
    const delta = newY - arrowBounds.y;
    handleArrowPosChange(0, delta);
  }
  function handleArrowWidthChange(newW: number) {
    if (!isArrow || !arrowBounds || !ref?.points || arrowBounds.w <= 0) return;
    const pad = 6 + Math.max(1, ref.canvasStyleExt?.strokeWidth ?? 2) * 4.5;
    const currentSpan = arrowBounds.w - 2 * pad;
    const targetSpan = Math.max(1, newW - 2 * pad);
    const scale = targetSpan / currentSpan;
    const minX = Math.min(...ref.points.map(p => p[0]));
    selected.forEach(b => {
      if (b.points) {
        const pts = b.points;
        const localMinX = Math.min(...pts.map(p => p[0]));
        updateCanvasBlock(b.id, {
          points: pts.map(p => [localMinX + (p[0] - localMinX) * scale, p[1]] as [number, number])
        });
      }
    });
    markInsp('Resize');
  }
  function handleArrowHeightChange(newH: number) {
    if (!isArrow || !arrowBounds || !ref?.points || arrowBounds.h <= 0) return;
    const pad = 6 + Math.max(1, ref.canvasStyleExt?.strokeWidth ?? 2) * 4.5;
    const currentSpan = arrowBounds.h - 2 * pad;
    const targetSpan = Math.max(1, newH - 2 * pad);
    const scale = targetSpan / currentSpan;
    const minY = Math.min(...ref.points.map(p => p[1]));
    selected.forEach(b => {
      if (b.points) {
        const pts = b.points;
        const localMinY = Math.min(...pts.map(p => p[1]));
        updateCanvasBlock(b.id, {
          points: pts.map(p => [p[0], localMinY + (p[1] - localMinY) * scale] as [number, number])
        });
      }
    });
    markInsp('Resize');
  }

  const [nameDraft, setNameDraft] = useState<string | null>(null);

  // Section style clipboard state
  const [copiedLayout, setCopiedLayout] = useState<{ width: number; height: number; aspectRatioLocked?: boolean } | null>(null);
  const [copiedFill, setCopiedFill] = useState<{ fill?: string; fillOpacity?: number } | null>(null);
  const [copiedStroke, setCopiedStroke] = useState<{ stroke?: string; strokeWidth?: number; strokeStyle?: 'solid' | 'dashed' | 'dotted'; strokeOpacity?: number } | null>(null);

  const handleCopyLayout = useCallback(() => {
    if (!hasSelection || !ref) return;
    const w = isArrow && arrowBounds ? arrowBounds.w : displayWidth;
    const h = isArrow && arrowBounds ? arrowBounds.h : displayHeight;
    setCopiedLayout({
      width: w,
      height: h,
      aspectRatioLocked: style.aspectRatioLocked,
    });
  }, [hasSelection, ref, isArrow, arrowBounds, displayWidth, displayHeight, style.aspectRatioLocked]);

  const handlePasteLayout = useCallback(() => {
    if (!copiedLayout || !hasSelection) return;
    if (isArrow && arrowBounds) {
      handleArrowWidthChange(copiedLayout.width);
      handleArrowHeightChange(copiedLayout.height);
    } else {
      handleWidthChange(copiedLayout.width);
      handleHeightChange(copiedLayout.height);
    }
    if (copiedLayout.aspectRatioLocked !== undefined) {
      updateStyle({ aspectRatioLocked: copiedLayout.aspectRatioLocked });
    }
  }, [copiedLayout, hasSelection, isArrow, arrowBounds, handleArrowWidthChange, handleArrowHeightChange, handleWidthChange, handleHeightChange, updateStyle]);

  const handleCopyFill = useCallback(() => {
    if (!hasSelection) return;
    setCopiedFill({
      fill: style.fill,
      fillOpacity: style.fillOpacity,
    });
  }, [hasSelection, style.fill, style.fillOpacity]);

  const handlePasteFill = useCallback(() => {
    if (!copiedFill || !hasSelection) return;
    updateStyle({
      fill: copiedFill.fill,
      fillOpacity: copiedFill.fillOpacity,
      fillToken: undefined,
    });
  }, [copiedFill, hasSelection, updateStyle]);

  const handleCopyStroke = useCallback(() => {
    if (!hasSelection) return;
    setCopiedStroke({
      stroke: style.stroke,
      strokeWidth: style.strokeWidth,
      strokeStyle: style.strokeStyle,
      strokeOpacity: style.strokeOpacity,
    });
  }, [hasSelection, style.stroke, style.strokeWidth, style.strokeStyle, style.strokeOpacity]);

  const handlePasteStroke = useCallback(() => {
    if (!copiedStroke || !hasSelection) return;
    updateStyle({
      stroke: copiedStroke.stroke,
      strokeWidth: copiedStroke.strokeWidth,
      strokeStyle: copiedStroke.strokeStyle,
      strokeOpacity: copiedStroke.strokeOpacity,
      strokeToken: undefined,
      textToken: undefined,
    });
  }, [copiedStroke, hasSelection, updateStyle]);

  const [copiedAppearance, setCopiedAppearance] = useState<{ opacity?: number } | null>(null);

  const handleCopyAppearance = useCallback(() => {
    if (!hasSelection) return;
    setCopiedAppearance({
      opacity: style.opacity,
    });
  }, [hasSelection, style.opacity]);

  const handlePasteAppearance = useCallback(() => {
    if (!copiedAppearance || !hasSelection) return;
    updateStyle({
      opacity: copiedAppearance.opacity,
    });
  }, [copiedAppearance, hasSelection, updateStyle]);

  return (
    <>
      <div ref={outerRef} className={embedded ? 'relative flex min-h-0 flex-1 flex-col' : 'relative'}>
      <div className={embedded ? 'flex min-h-0 w-full flex-1 flex-col overflow-y-auto' : 'w-[250px] flex flex-col overflow-y-auto canvas-floating-panel'} style={embedded ? undefined : { background: 'var(--app-panel)', border: '1px solid var(--bone-12)', borderRadius: 12, boxShadow: '0 4px 12px rgba(0,0,0,0.12)', maxHeight: 'calc(100vh - 100px)' }}>

      {showShapeCustomization ? (
        <>
          {hasSelection && ref && (
            <>
              <div data-inspector-header className="flex items-center gap-2 border-b border-[var(--rule-10)] px-3.5 py-2.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--radius-small)] bg-[var(--card-bg)] text-[var(--bone-60)]">
                  <BlockGlyph block={ref} />
                </span>
                {selected.length === 1 ? (
                  <input
                    aria-label="Layer name"
                    value={nameDraft ?? getBlockLabel(ref)}
                    onChange={e => setNameDraft(e.target.value)}
                    onBlur={commitName}
                    onKeyDown={e => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      else if (e.key === 'Escape') { setNameDraft(null); (e.target as HTMLInputElement).blur(); }
                    }}
                    className="min-w-0 flex-1 truncate rounded-[4px] border border-transparent bg-transparent px-1 py-0.5 text-[12px] font-medium text-[var(--bone-100)] outline-none hover:bg-[var(--hover-bg)] focus:border-[var(--brand-blue)] focus:bg-[var(--card-bg)]"
                  />
                ) : (
                  <span className="flex-1 truncate text-[12px] font-medium text-[var(--bone-100)]">{selected.length} selected</span>
                )}
                <Tooltip content="Duplicate selection" position="top" delay={300}>
                  <button type="button" aria-label="Duplicate selection" onClick={onDuplicateSelection} className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-small)] text-[var(--bone-60)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)] cursor-pointer">
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </Tooltip>
                <Tooltip content="Delete selection" position="top" delay={300}>
                  <button type="button" aria-label="Delete selection" onClick={onDeleteSelection} className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-small)] text-[var(--bone-60)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)] cursor-pointer">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </Tooltip>
              </div>
              <PanelSection
                title="Position"
                action={
                  <div className="flex bg-[var(--card-bg)] border border-[var(--bone-10)] rounded-[var(--radius-small)] overflow-hidden h-6">
                    <Tooltip content="Distribute horizontally" position="top" delay={300}>
                      <button
                        onClick={onDistributeH}
                        className="w-6 h-full flex items-center justify-center text-[var(--bone-50)] hover:text-[var(--bone-100)] hover:bg-[var(--hover-bg)] transition-colors border-r border-transparent"
                      >
                        <svg width="12" height="12" viewBox="0 0 14 14" fill="none">
                          <rect x="1.5" y="2" width="1" height="10" rx="0.5" fill="currentColor" opacity="0.6"/>
                          <rect x="6.5" y="4" width="1" height="6" rx="0.5" fill="currentColor"/>
                          <rect x="11.5" y="2" width="1" height="10" rx="0.5" fill="currentColor" opacity="0.6"/>
                        </svg>
                      </button>
                    </Tooltip>
                    <Tooltip content="Distribute vertically" position="top" delay={300}>
                      <button
                        onClick={onDistributeV}
                        className="w-6 h-full flex items-center justify-center text-[var(--bone-50)] hover:text-[var(--bone-100)] hover:bg-[var(--hover-bg)] transition-colors"
                      >
                        <svg width="12" height="12" viewBox="0 0 14 14" fill="none">
                          <rect x="2" y="1.5" width="10" height="1" rx="0.5" fill="currentColor" opacity="0.6"/>
                          <rect x="4" y="6.5" width="6" height="1" rx="0.5" fill="currentColor"/>
                          <rect x="2" y="11.5" width="10" height="1" rx="0.5" fill="currentColor" opacity="0.6"/>
                        </svg>
                      </button>
                    </Tooltip>
                  </div>
                }
              >
                {/* Position + rotation — scrub the glyph or type (math ok); ↑↓ ±1, Shift ±10 */}
                <div className="mb-1.5 grid grid-cols-2 gap-2">
                  <InspectorField
                    label="X position"
                    prefix={<span className="font-mono text-[10px] leading-none">X</span>}
                    value={isArrow ? (arrowBounds ? Math.round(arrowBounds.x) : 0) : mixedX ? null : Math.round(displayX)}
                    onChange={v => (isArrow ? handleArrowXChange(Math.round(v)) : updateGeom({ x: Math.round(v) }, 'Move'))}
                  />
                  <InspectorField
                    label="Y position"
                    prefix={<span className="font-mono text-[10px] leading-none">Y</span>}
                    value={isArrow ? (arrowBounds ? Math.round(arrowBounds.y) : 0) : mixedY ? null : Math.round(displayY)}
                    onChange={v => (isArrow ? handleArrowYChange(Math.round(v)) : updateGeom({ y: Math.round(v) }, 'Move'))}
                  />
                </div>
                <div className="mb-2 grid grid-cols-2 gap-2">
                  <InspectorField
                    label="Rotation"
                    prefix={<span className="text-[11px] leading-none">∠</span>}
                    value={rotationsMixed ? null : Math.round(displayRotation)}
                    min={-180}
                    max={180}
                    suffix="°"
                    onChange={v => updateStyle({ rotation: Math.round(v) }, 'Rotate')}
                  />
                </div>
                {/* Alignment subsection */}
                <div className="text-[10.5px] font-ui-label text-[var(--bone-45)] mb-1">Alignment</div>
                <div className="flex items-center gap-2 mb-2">
                  {/* Horiz Group */}
                  <div className="flex bg-[var(--card-bg)] border border-[var(--bone-10)] rounded-[var(--radius-small)] overflow-hidden flex-1 h-7">
                    <Tooltip content="Align left" position="top" delay={300}>
                      <button
                        onClick={onAlignLeft}
                        className="flex-1 flex items-center justify-center text-[var(--bone-50)] hover:text-[var(--bone-100)] hover:bg-[var(--hover-bg)] transition-colors border-r border-transparent"
                      >
                        <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><rect x="2" y="3" width="5" height="2.5" rx="0.8" fill="currentColor"/><rect x="2" y="7" width="9" height="2.5" rx="0.8" fill="currentColor" opacity="0.4"/><rect x="1.5" y="2" width="1" height="10" rx="0.5" fill="currentColor" opacity="0.5"/></svg>
                      </button>
                    </Tooltip>
                    <Tooltip content="Align center H" position="top" delay={300}>
                      <button
                        onClick={onAlignCenterH}
                        className="flex-1 flex items-center justify-center text-[var(--bone-50)] hover:text-[var(--bone-100)] hover:bg-[var(--hover-bg)] transition-colors border-r border-transparent"
                      >
                        <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><rect x="3.5" y="3" width="7" height="2.5" rx="0.8" fill="currentColor"/><rect x="2" y="7" width="10" height="2.5" rx="0.8" fill="currentColor" opacity="0.4"/><rect x="6.5" y="2" width="1" height="10" rx="0.5" fill="currentColor" opacity="0.5"/></svg>
                      </button>
                    </Tooltip>
                    <Tooltip content="Align right" position="top" delay={300}>
                      <button
                        onClick={onAlignRight}
                        className="flex-1 flex items-center justify-center text-[var(--bone-50)] hover:text-[var(--bone-100)] hover:bg-[var(--hover-bg)] transition-colors"
                      >
                        <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><rect x="7" y="3" width="5" height="2.5" rx="0.8" fill="currentColor"/><rect x="3" y="7" width="9" height="2.5" rx="0.8" fill="currentColor" opacity="0.4"/><rect x="11.5" y="2" width="1" height="10" rx="0.5" fill="currentColor" opacity="0.5"/></svg>
                      </button>
                    </Tooltip>
                  </div>

                  {/* Vert Group */}
                  <div className="flex bg-[var(--card-bg)] border border-[var(--bone-10)] rounded-[var(--radius-small)] overflow-hidden flex-1 h-7">
                    <Tooltip content="Align top" position="top" delay={300}>
                      <button
                        onClick={onAlignTop}
                        className="flex-1 flex items-center justify-center text-[var(--bone-50)] hover:text-[var(--bone-100)] hover:bg-[var(--hover-bg)] transition-colors border-r border-transparent"
                      >
                        <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><rect x="3" y="4" width="2.5" height="5" rx="0.8" fill="currentColor"/><rect x="7" y="2.5" width="2.5" height="9" rx="0.8" fill="currentColor" opacity="0.4"/><rect x="2" y="1.5" width="10" height="1" rx="0.5" fill="currentColor" opacity="0.5"/></svg>
                      </button>
                    </Tooltip>
                    <Tooltip content="Align center V" position="top" delay={300}>
                      <button
                        onClick={onAlignCenterV}
                        className="flex-1 flex items-center justify-center text-[var(--bone-50)] hover:text-[var(--bone-100)] hover:bg-[var(--hover-bg)] transition-colors border-r border-transparent"
                      >
                        <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><rect x="3" y="4" width="2.5" height="5" rx="0.8" fill="currentColor"/><rect x="7" y="2.5" width="2.5" height="9" rx="0.8" fill="currentColor" opacity="0.4"/><rect x="2" y="6.5" width="10" height="1" rx="0.5" fill="currentColor" opacity="0.5"/></svg>
                      </button>
                    </Tooltip>
                    <Tooltip content="Align bottom" position="top" delay={300}>
                      <button
                        onClick={onAlignBottom}
                        className="flex-1 flex items-center justify-center text-[var(--bone-50)] hover:text-[var(--bone-100)] hover:bg-[var(--hover-bg)] transition-colors"
                      >
                        <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><rect x="3" y="4" width="2.5" height="5" rx="0.8" fill="currentColor"/><rect x="7" y="2.5" width="2.5" height="9" rx="0.8" fill="currentColor" opacity="0.4"/><rect x="2" y="11.5" width="10" height="1" rx="0.5" fill="currentColor" opacity="0.5"/></svg>
                      </button>
                    </Tooltip>
                  </div>
                </div>
              </PanelSection>

              {!isGroupSelection && (
                <PanelSection
                  title="Layout"
                  action={
                    <SectionCopyPasteAction
                      onCopy={handleCopyLayout}
                      onPaste={handlePasteLayout}
                      hasCopied={copiedLayout !== null}
                      copyTooltip="Copy layout"
                      pasteTooltip="Paste layout"
                    />
                  }
                >
                  <div className="text-[10.5px] font-ui-label text-[var(--bone-45)] mb-1">Dimensions</div>
                  <div className="flex items-center gap-2 relative">
                    <div className="relative flex items-center flex-1 gap-2">
                      <InspectorField
                        label="Width"
                        prefix={
                          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
                            <path d="M2 8h12M5 5L2 8l3 3M11 5l3 3-3 3" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        }
                        value={!isArrow && mixedW ? null : Math.round(isArrow && arrowBounds ? arrowBounds.w : displayWidth)}
                        min={20}
                        onChange={v => (isArrow && arrowBounds ? handleArrowWidthChange(Math.round(v)) : handleWidthChange(Math.round(v)))}
                      />

                      {/* Aspect ratio connection bridge line */}
                      <div className={cn(
                        "absolute left-[calc(50%-10px)] top-1/2 -translate-y-1/2 flex items-center justify-center w-5 h-4 pointer-events-none z-10",
                        style.aspectRatioLocked ? "text-[var(--brand-blue)] opacity-80" : "text-[var(--bone-100)] opacity-20"
                      )}>
                        <svg width="12" height="8" viewBox="0 0 12 8" fill="none" stroke="currentColor" strokeWidth="1.5">
                          <path d="M1 4c0-1.5 1-3 3-3h4c2 0 3 1.5 3 3c0 1.5-1 3-3 3H4c-2 0-3-1.5-3-3z" strokeDasharray={style.aspectRatioLocked ? undefined : "1.5 1.5"} />
                        </svg>
                      </div>

                      <InspectorField
                        label="Height"
                        prefix={
                          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
                            <path d="M8 2v12M5 5l3-3 3 3M5 11l3 3 3-3" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        }
                        value={!isArrow && mixedH ? null : Math.round(isArrow && arrowBounds ? arrowBounds.h : displayHeight)}
                        min={20}
                        onChange={v => (isArrow && arrowBounds ? handleArrowHeightChange(Math.round(v)) : handleHeightChange(Math.round(v)))}
                      />
                    </div>

                    {/* Constrain proportions button */}
                    <Tooltip content="Constrain proportions" position="top" delay={300}>
                      <button
                        onClick={() => updateStyle({ aspectRatioLocked: !style.aspectRatioLocked })}
                        className={cn(
                          "w-7 h-7 rounded-[var(--radius-small)] flex items-center justify-center border border-transparent transition-colors flex-shrink-0",
                          style.aspectRatioLocked 
                            ? "bg-[var(--brand-blue)] text-white" 
                            : "bg-[var(--card-bg)] hover:bg-[var(--hover-bg)] text-[var(--bone-50)] hover:text-[var(--bone-80)]"
                        )}
                      >
                        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
                          <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6M10 7h1.5a2.5 2.5 0 0 1 0 5H10M5.5 8h5" strokeLinecap="round"/>
                        </svg>
                      </button>
                    </Tooltip>
                  </div>
                </PanelSection>
              )}

              {/* ─── Section Layout Panel ─────────────────────── */}

              {isSingleFrame && (
                <PanelSection title="Section">
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-2">
                      <SidebarInput
                        prefix={<span className="text-[10px] text-[var(--bone-30)] font-mono">W</span>}
                        value={Math.round(ref?.width ?? 800)}
                        onChange={v => updateCanvasBlock(ref!.id, { width: Number(v) || 1 })}
                      />
                      <SidebarInput
                        prefix={<span className="text-[10px] text-[var(--bone-30)] font-mono">H</span>}
                        value={Math.round(ref?.height ?? 600)}
                        onChange={v => updateCanvasBlock(ref!.id, { height: Number(v) || 1 })}
                      />
                    </div>
                  </div>
                </PanelSection>
              )}

              {isGroupSelection && (() => {
                const bounds = computeGroupBounds(selected);
                const applyGroupSpacing = (newGap: number) => {
                  const yVals = selected.map(m => m.y ?? 0);
                  const ySpread = Math.max(...yVals) - Math.min(...yVals);
                  const isHorizontal = ySpread < 20;
                  const sorted = [...selected].sort((a, b) =>
                    isHorizontal ? (a.x ?? 0) - (b.x ?? 0) : (a.y ?? 0) - (b.y ?? 0)
                  );
                  const batch: { id: string; updates: Partial<EditorBlock> }[] = [];
                  let cursor = isHorizontal ? (sorted[0].x ?? 0) : (sorted[0].y ?? 0);
                  sorted.forEach((m, i) => {
                    const pos = isHorizontal ? (m.x ?? 0) : (m.y ?? 0);
                    const size = isHorizontal ? (m.width ?? 0) : (m.height ?? 0);
                    if (i === 0) {
                      cursor = pos + size + newGap;
                    } else {
                      if (isHorizontal && (m.x ?? 0) !== cursor) {
                        batch.push({ id: m.id, updates: { x: cursor } });
                      } else if (!isHorizontal && (m.y ?? 0) !== cursor) {
                        batch.push({ id: m.id, updates: { y: cursor } });
                      }
                      cursor += size + newGap;
                    }
                  });
                  if (batch.length > 0) updateCanvasBlocks(batch);
                };

                return (
                  <PanelSection
                    title="Layout"
                    action={
                      <SectionCopyPasteAction
                        onCopy={handleCopyLayout}
                        onPaste={handlePasteLayout}
                        hasCopied={copiedLayout !== null}
                        copyTooltip="Copy layout"
                        pasteTooltip="Paste layout"
                      />
                    }
                  >
                    <div className="text-[10.5px] font-ui-label text-[var(--bone-45)] mb-1">Dimensions</div>
                    <div className="flex items-center gap-2 relative mb-2">
                      <div className="relative flex items-center flex-1 gap-2">
                        <SidebarInput
                          prefix={
                            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
                              <path d="M2 8h12M5 5L2 8l3 3M11 5l3 3-3 3" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          }
                          value={Math.round(bounds.width)}
                          onChange={() => {}}
                        />

                        {/* Aspect ratio connection bridge line */}
                        <div className={cn(
                          "absolute left-[calc(50%-10px)] top-1/2 -translate-y-1/2 flex items-center justify-center w-5 h-4 pointer-events-none z-10",
                          style.aspectRatioLocked ? "text-[var(--brand-blue)] opacity-80" : "text-[var(--bone-100)] opacity-20"
                        )}>
                          <svg width="12" height="8" viewBox="0 0 12 8" fill="none" stroke="currentColor" strokeWidth="1.5">
                            <path d="M1 4c0-1.5 1-3 3-3h4c2 0 3 1.5 3 3c0 1.5-1 3-3 3H4c-2 0-3-1.5-3-3z" strokeDasharray={style.aspectRatioLocked ? undefined : "1.5 1.5"} />
                          </svg>
                        </div>

                        <SidebarInput
                          prefix={
                            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
                              <path d="M8 2v12M5 5l3-3 3 3M5 11l3 3 3-3" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          }
                          value={Math.round(bounds.height)}
                          onChange={() => {}}
                        />
                      </div>

                      {/* Constrain proportions button */}
                      <Tooltip content="Constrain proportions" position="top" delay={300}>
                        <button
                          onClick={() => updateStyle({ aspectRatioLocked: !style.aspectRatioLocked })}
                          className={cn(
                            "w-7 h-7 rounded-[var(--radius-small)] flex items-center justify-center border border-transparent transition-colors flex-shrink-0",
                            style.aspectRatioLocked 
                              ? "bg-[var(--brand-blue)] text-white" 
                              : "bg-[var(--card-bg)] hover:bg-[var(--hover-bg)] text-[var(--bone-50)] hover:text-[var(--bone-80)]"
                          )}
                        >
                          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
                            <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6M10 7h1.5a2.5 2.5 0 0 1 0 5H10M5.5 8h5" strokeLinecap="round"/>
                          </svg>
                        </button>
                      </Tooltip>
                    </div>
                    {groupSpacing !== null && (
                      <PropRow label="Spacing">
                        <SidebarInput
                          prefix={<span className="text-[10px]">≡</span>}
                          value={Math.round(groupSpacing)}
                          scrub={{
                            value: Math.round(groupSpacing),
                            onChange: v => applyGroupSpacing(v),
                            min: 0,
                          }}
                          onChange={v => applyGroupSpacing(Number(v) || 0)}
                        />
                      </PropRow>
                    )}
                  </PanelSection>
                );
              })()}

            </>
          )}

          <PanelSection
            title="Appearance"
            action={
              <SectionCopyPasteAction
                onCopy={handleCopyAppearance}
                onPaste={handlePasteAppearance}
                hasCopied={copiedAppearance !== null}
                copyTooltip="Copy appearance"
                pasteTooltip="Paste appearance"
              />
            }
          >
            <div className="flex gap-2">
              <div className="flex-1">
                <div className="text-[10.5px] font-ui-label text-[var(--bone-45)] mb-1">Opacity</div>
                <InspectorField
                  label="Opacity"
                  prefix={
                    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
                      <circle cx="8" cy="8" r="6"/>
                      <path d="M8 2v12a6 6 0 0 0 0-12z" fill="currentColor"/>
                    </svg>
                  }
                  value={mixedOpacity ? null : Math.round((style.opacity ?? 1) * 100)}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={v => updateStyle({ opacity: Math.min(1, Math.max(0, Math.round(v) / 100)) }, 'Opacity')}
                />
              </div>
              <div className={cn("flex-1 transition-opacity", (ref?.shapeKind === 'arrow' || ref?.shapeKind === 'line') && ref?.pathMode === 'curved' && "opacity-40 pointer-events-none")}>
                <div className="text-[10.5px] font-ui-label text-[var(--bone-45)] mb-1">Corners</div>
                <SliderGroup
                  options={['sharp', 'round'] as const}
                  value={
                    ref && (ref.shapeKind === 'arrow' || ref.shapeKind === 'line') && ref.pathMode === 'elbow'
                      ? (style.roundCorners === false ? 'sharp' : 'round')
                      : (style.roundCorners ? 'round' : 'sharp')
                  }
                  onChange={v => updateStyle({ roundCorners: v === 'round' })}
                  getTooltip={v => v === 'sharp' ? 'Sharp' : 'Smooth'}
                  renderLabel={v => (
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
                      <rect x="2.5" y="2.5" width="11" height="11" rx={v === 'round' ? 2.5 : 0} />
                    </svg>
                  )}
                />
              </div>
            </div>

            <div className="mt-2 flex flex-col gap-1">
              <span className="text-[10.5px] font-ui-label text-[var(--bone-45)] select-none">Shadow token</span>
              <div className="flex items-center gap-2">
                <TokenPicker kind="shadow" value={style.shadowToken} onPick={tok => updateStyle({ shadowToken: tok }, 'Shadow token')} />
              </div>
            </div>

            {isArrowMode && (
              <div className="mt-2">
                <div className="text-[10.5px] font-ui-label text-[var(--bone-45)] mb-1">Path</div>
                <SliderGroup
                  options={['straight', 'curved', 'elbow'] as const}
                  value={hasSelection ? (ref?.pathMode ?? 'straight') : (activeStyle.pathMode ?? 'straight')}
                  onChange={mode => {
                    const newPathMode = mode === 'straight' ? undefined : mode;
                    const updates: Partial<EditorBlock> = {
                      pathMode: newPathMode,
                      editMode: 'simple',
                      pointRadiuses: undefined,
                    };
                    if (mode === 'elbow' && ref?.points && ref.points.length > 2) {
                      updates.points = [ref.points[0], ref.points[ref.points.length - 1]];
                    }
                    updateBlockFields(updates);
                  }}
                  renderLabel={mode => PATH_ICONS[mode as keyof typeof PATH_ICONS]}
                  getTooltip={mode => mode.charAt(0).toUpperCase() + mode.slice(1)}
                />
              </div>
            )}
          </PanelSection>

      {isSingleText && ref && (() => {
        const FONT_PRESETS: { label: string; size: number }[] = [
          { label: 'S', size: 16 },
          { label: 'M', size: 20 },
          { label: 'L', size: 28 },
          { label: 'XL', size: 36 },
        ];
        const currentFontSize = ref.fontSize ?? 20;
        return (
          <PanelSection title="Text">
            <div className="text-[10.5px] font-ui-label text-[var(--bone-45)] mb-1">Font size</div>
            <div className="flex gap-1 mb-2">
              {FONT_PRESETS.map(p => (
                <button
                  key={p.label}
                  onClick={() => updateField({ fontSize: p.size }, 'Font size')}
                  className={cn(
                    "flex-1 h-7 rounded-[var(--radius-small)] text-[11px] font-semibold transition-colors",
                    currentFontSize === p.size
                      ? "bg-[var(--bone-15)] text-[var(--bone-100)]"
                      : "bg-[var(--card-bg)] text-[var(--bone-60)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
                  )}
                >
                  {p.label}
                </button>
              ))}
              <div className="flex flex-1 items-center">
                <InspectorField
                  label="Font size"
                  value={currentFontSize}
                  min={4}
                  max={800}
                  onChange={v => updateField({ fontSize: Math.round(v) }, 'Font size')}
                />
              </div>
            </div>

            <div className="text-[10.5px] font-ui-label text-[var(--bone-45)] mb-1">Align</div>
            <div className="mb-2">
              <SliderGroup
                options={['left', 'center', 'right'] as const}
                value={ref.textAlign ?? 'left'}
                onChange={align => updateField({ textAlign: align }, 'Text align')}
                getTooltip={align => align.charAt(0).toUpperCase() + align.slice(1)}
                renderLabel={align => (
                  <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                    {align === 'left' && <path d="M2 4h12M2 8h8M2 12h10" />}
                    {align === 'center' && <path d="M2 4h12M4 8h8M3 12h10" />}
                    {align === 'right' && <path d="M2 4h12M6 8h8M4 12h10" />}
                  </svg>
                )}
              />
            </div>

            <div className="text-[10.5px] font-ui-label text-[var(--bone-45)] mb-1">Font</div>
            <div className="mb-2">
              <SliderGroup
                options={['sans', 'serif', 'mono'] as const}
                value={ref.fontFamily ?? 'sans'}
                onChange={fam => {
                  updateField({ fontFamily: fam }, 'Font');
                  // A manual family pick detaches the design-system font role (the role wins over fontFamily).
                  if (style.fontRole) updateStyle({ fontRole: undefined }, 'Font');
                }}
                getTooltip={fam => fam === 'sans' ? 'Sans' : fam === 'serif' ? 'Serif' : 'Mono'}
                renderLabel={fam => (
                  <span style={{ fontFamily: textFontCss(fam), fontSize: 12, lineHeight: 1 }}>Aa</span>
                )}
              />
            </div>

            <div className="text-[10.5px] font-ui-label text-[var(--bone-45)] mb-1">Font role</div>
            <div className="mb-2">
              <SliderGroup
                options={['display', 'sans', 'mono'] as const}
                value={style.fontRole ?? (ref.fontFamily === 'serif' ? 'display' : ref.fontFamily === 'mono' ? 'mono' : 'sans')}
                onChange={role => updateStyle({ fontRole: role }, 'Font role')}
                getTooltip={role => FONT_ROLE_OPTIONS.find(o => o.role === role)?.hint ?? role}
                renderLabel={role => (
                  <span style={{ fontFamily: textFontCss(FONT_ROLE_OPTIONS.find(o => o.role === role)?.family ?? 'sans'), fontSize: 12, lineHeight: 1 }}>Aa</span>
                )}
              />
            </div>

            {!ref.containerId && (
              <>
                <div className="text-[10.5px] font-ui-label text-[var(--bone-45)] mb-1">Width</div>
                <div className="mb-2">
                  <SliderGroup
                    options={['auto', 'fixed'] as const}
                    value={ref.fixedWidth ? 'fixed' : 'auto'}
                    onChange={mode => {
                      if (mode === 'fixed') updateField({ fixedWidth: true, width: Math.max(ref.width ?? 0, 140) }, 'Text width');
                      else updateField({ fixedWidth: false }, 'Text width');
                    }}
                    getTooltip={mode => mode === 'auto' ? 'Auto width (W)' : 'Fixed width (Alt+W)'}
                    renderLabel={mode => (
                      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                        {mode === 'auto'
                          ? <path d="M2 4h12M2 8h7M2 12h11" />
                          : <rect x="2.5" y="2.5" width="11" height="11" rx="1.5" strokeDasharray="2 2" />}
                      </svg>
                    )}
                  />
                </div>

                <div className="text-[10.5px] font-ui-label text-[var(--bone-45)] mb-1">Link</div>
                <div className="mb-2">
                  <input
                    type="text"
                    value={ref.link ?? ''}
                    placeholder="Ctrl+K to set…"
                    aria-label="Text link"
                    onChange={e => updateField({ link: e.target.value || undefined }, 'Link')}
                    onBlur={e => {
                      const v = e.target.value.trim();
                      if (v && !/^[a-z][a-z0-9+.-]*:/i.test(v)) updateField({ link: `https://${v}` }, 'Link');
                    }}
                    className="w-full h-7 rounded-[var(--radius-small)] bg-[var(--card-bg)] border border-[var(--bone-10)] px-2 text-[11.5px] text-[var(--bone-90)] outline-none focus:border-[var(--brand-blue)]"
                  />
                </div>
              </>
            )}

            <div className="text-[10.5px] font-ui-label text-[var(--bone-45)] mb-1">Colour token</div>
            <div className="mb-2 flex items-center gap-2">
              <TokenPicker kind="text" value={style.textToken} onPick={tok => updateStyle({ textToken: tok }, 'Text token')} />
            </div>

            <div className="text-[10.5px] font-ui-label text-[var(--bone-45)] mb-1">Color</div>
            <div className="flex items-center gap-2">
              <div className={cn(
                "flex-1 flex items-center h-7 rounded-[var(--radius-small)] border px-2 gap-2 relative transition-all duration-150 focus-within:border-[var(--brand-blue)]",
                activePicker === 'border'
                  ? "border-[var(--brand-blue)] bg-[var(--card-bg)]"
                  : "border-[var(--bone-10)] bg-[var(--card-bg)] [&:not(:focus-within)]:hover:bg-[var(--hover-bg)]"
              )}>
                <div className="relative w-3.5 h-3.5 rounded-[3px] border border-[var(--bone-15)] flex-shrink-0 cursor-pointer color-swatch-trigger overflow-hidden">
                  <button
                    onClick={(e) => togglePicker('border', e)}
                    className="w-full h-full rounded-[3px] block transition-none"
                    style={{ backgroundColor: style.stroke && style.stroke !== 'transparent' ? style.stroke : 'var(--bone-90)' }}
                  />
                </div>
                <input
                  type="text"
                  value={!style.stroke || style.stroke === 'transparent' ? 'BONE90' : style.stroke.replace('#', '').toUpperCase()}
                  onChange={e => {
                    const hex = e.target.value.replace(/[^0-9a-fA-F]/g, '');
                    if (hex.length <= 6) updateStyle({ stroke: '#' + hex, strokeToken: undefined, textToken: undefined });
                  }}
                  className="w-full bg-transparent border-none outline-none text-[11.5px] text-[var(--bone-90)] focus:text-[var(--bone-100)] p-0 m-0 uppercase"
                />
              </div>
            </div>
          </PanelSection>
        );
      })()}

      {selected.length === 1 && selected[0].type === 'shape' && isGeoShapeKind(selected[0].shapeKind) && (() => {
        // Vertical alignment of the label inside the selected geo shape (S5).
        const cont = selected[0];
        const lbl = getBoundText(cont.id, blocks);
        if (!lbl) return null;
        return (
          <>
            <div className="text-[10.5px] font-ui-label text-[var(--bone-45)] mb-1">Label vertical align</div>
            <div className="mb-2">
              <SliderGroup
                options={['top', 'middle', 'bottom'] as const}
                value={lbl.verticalAlign ?? 'middle'}
                onChange={v => { updateCanvasBlock(lbl.id, { verticalAlign: v }); markInsp('Label align'); }}
                getTooltip={v => v.charAt(0).toUpperCase() + v.slice(1)}
                renderLabel={v => (
                  <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                    <path d="M2 2h12" opacity={v === 'top' ? 1 : 0.25} />
                    <path d="M4 8h8" />
                    <path d="M2 14h12" opacity={v === 'bottom' ? 1 : 0.25} />
                  </svg>
                )}
              />
            </div>
          </>
        );
      })()}

      {!isSingleText && !isArrowMode && (
      <PanelSection
        title="Fill"
        action={
          <SectionCopyPasteAction
            onCopy={handleCopyFill}
            onPaste={handlePasteFill}
            hasCopied={copiedFill !== null}
            copyTooltip="Copy fill"
            pasteTooltip="Paste fill"
          />
        }
      >
        <div className="mb-2 flex flex-col gap-1">
          <span className="text-[10.5px] font-ui-label text-[var(--bone-45)] select-none">Token</span>
          <div className="flex items-center gap-2">
            <TokenPicker kind="fill" value={style.fillToken} onPick={tok => updateStyle({ fillToken: tok }, 'Fill token')} />
          </div>
        </div>
        <div className="flex flex-col gap-1 mb-1">
          <span className="text-[10.5px] font-ui-label text-[var(--bone-45)] select-none">Color</span>
          <div className="flex items-center gap-2">
            <div className={cn(
              "flex-1 flex items-center h-7 rounded-[var(--radius-small)] border px-2 gap-2 relative transition-all duration-150 focus-within:border-[var(--brand-blue)]",
              activePicker === 'fill'
                ? "border-[var(--brand-blue)] bg-[var(--card-bg)]"
                : "border-[var(--bone-10)] bg-[var(--card-bg)] [&:not(:focus-within)]:hover:bg-[var(--hover-bg)]",
              hiddenColors['fill'] && "opacity-40"
            )}>
              <div className="relative w-3.5 h-3.5 rounded-[3px] border border-[var(--bone-15)] flex-shrink-0 cursor-pointer color-swatch-trigger overflow-hidden">
                <button
                  onClick={(e) => togglePicker('fill', e)}
                  className="w-full h-full rounded-[3px] block transition-none"
                  style={{ background: style.fill && style.fill !== 'transparent' ? style.fill : 'transparent' }}
                />
              </div>
              <input
                type="text"
                value={!style.fill || style.fill === 'transparent' ? 'None' : style.fill.replace('#', '').toUpperCase()}
                onChange={e => {
                  const val = e.target.value;
                  if (val.toLowerCase() === 'none') {
                    updateStyle({ fill: 'transparent', fillToken: undefined });
                  } else {
                    const hex = val.replace(/[^0-9a-fA-F]/g, '');
                    if (hex.length <= 6) {
                      updateStyle({ fill: '#' + hex, fillToken: undefined });
                    }
                  }
                }}
                className={cn(
                  "w-full bg-transparent border-none outline-none text-[11.5px] text-[var(--bone-90)] focus:text-[var(--bone-100)] p-0 m-0",
                  style.fill && style.fill !== 'transparent' && "uppercase"
                )}
              />
              <div className="w-px h-4 bg-[var(--bone-15)] flex-shrink-0" />
              <input
                type="text"
                value={Math.round((style.fillOpacity ?? 1) * 100)}
                onChange={e => {
                  const num = Math.min(100, Math.max(0, parseInt(e.target.value.replace(/[^0-9]/g, '')) || 0));
                  updateStyle({ fillOpacity: num / 100 });
                }}
                className="w-[26px] bg-transparent border-none outline-none text-[11.5px] text-[var(--bone-90)] focus:text-[var(--bone-100)] p-0 m-0 text-right"
              />
              <span
                onPointerDown={makeScrub(
                  (style.fillOpacity ?? 1) * 100,
                  v => updateStyle({ fillOpacity: v / 100 }),
                  1, 0, 100
                )}
                className="cursor-ew-resize select-none text-[10px] text-[var(--bone-40)] font-ui-label flex-shrink-0"
              >%</span>
            </div>
            <Tooltip content={hiddenColors['fill'] ? 'Show fill' : 'Hide fill'} position="top" delay={300}>
              <button
                onClick={() => {
                  const isNowHidden = !hiddenColors['fill'];
                  if (isNowHidden) {
                    // Hide fill — save current and set transparent
                    prevFillRef.current = style.fill && style.fill !== 'transparent' ? style.fill : '#ffffff';
                    prevFillOpacityRef.current = style.fillOpacity ?? 1;
                    updateStyle({ fill: 'transparent', fillOpacity: 0, fillToken: undefined });
                  } else {
                    // Show fill — restore saved
                    updateStyle({ fill: prevFillRef.current, fillOpacity: prevFillOpacityRef.current });
                  }
                  setHiddenColors(prev => ({ ...prev, fill: isNowHidden }));
                }}
                className="w-7 h-7 rounded-[var(--radius-small)] flex items-center justify-center border border-[var(--bone-10)] bg-[var(--card-bg)] hover:bg-[var(--hover-bg)] text-[var(--bone-30)] hover:text-[var(--bone-100)] flex-shrink-0"
              >
                {hiddenColors['fill'] ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </Tooltip>
          </div>
        </div>
      </PanelSection>
      )}

      {/* Stroke — text blocks get their own "Text" section (font size/align/color) instead */}
      {!isSingleText && (
      <PanelSection
        title="Stroke"
        action={
          <SectionCopyPasteAction
            onCopy={handleCopyStroke}
            onPaste={handlePasteStroke}
            hasCopied={copiedStroke !== null}
            copyTooltip="Copy stroke"
            pasteTooltip="Paste stroke"
          />
        }
      >
        <div className="mb-2 flex flex-col gap-1">
          <span className="text-[10.5px] font-ui-label text-[var(--bone-45)] select-none">Token</span>
          <div className="flex items-center gap-2">
            <TokenPicker kind="stroke" value={style.strokeToken} onPick={tok => updateStyle({ strokeToken: tok }, 'Stroke token')} />
          </div>
        </div>
        <div className="flex flex-col gap-1 mb-1">
          <span className="text-[10.5px] font-ui-label text-[var(--bone-45)] select-none">Color</span>
          <div className="flex items-center gap-2">
            <div className={cn(
              "flex-1 flex items-center h-7 rounded-[var(--radius-small)] border px-2 gap-2 relative transition-all duration-150 focus-within:border-[var(--brand-blue)]",
              activePicker === 'border'
                ? "border-[var(--brand-blue)] bg-[var(--card-bg)]"
                : "border-[var(--bone-10)] bg-[var(--card-bg)] [&:not(:focus-within)]:hover:bg-[var(--hover-bg)]",
              hiddenColors['border'] && "opacity-40"
            )}>
              <div className="relative w-3.5 h-3.5 rounded-[3px] border border-[var(--bone-15)] flex-shrink-0 cursor-pointer color-swatch-trigger overflow-hidden">
                <button
                  onClick={(e) => togglePicker('border', e)}
                  className="w-full h-full rounded-[3px] block transition-none"
                  style={{ backgroundColor: style.stroke && style.stroke !== 'transparent' ? style.stroke : 'transparent', opacity: style.strokeOpacity ?? 1 }}
                />
              </div>
              <input
                type="text"
                value={!style.stroke || style.stroke === 'transparent' ? 'None' : style.stroke.replace('#', '').toUpperCase()}
                onChange={e => {
                  const val = e.target.value;
                  if (val.toLowerCase() === 'none') {
                    updateStyle({ stroke: 'transparent', strokeToken: undefined, textToken: undefined });
                  } else {
                    const hex = val.replace(/[^0-9a-fA-F]/g, '');
                    if (hex.length <= 6) {
                      updateStyle({ stroke: '#' + hex, strokeToken: undefined, textToken: undefined });
                    }
                  }
                }}
                className={cn(
                  "w-full bg-transparent border-none outline-none text-[11.5px] text-[var(--bone-90)] focus:text-[var(--bone-100)] p-0 m-0",
                  style.stroke && style.stroke !== 'transparent' && "uppercase"
                )}
              />
              <div className="w-px h-4 bg-[var(--bone-15)] flex-shrink-0" />
              <input
                type="text"
                value={Math.round((style.strokeOpacity ?? 1) * 100)}
                onChange={e => {
                  const num = Math.min(100, Math.max(0, parseInt(e.target.value.replace(/[^0-9]/g, '')) || 0));
                  updateStyle({ strokeOpacity: num / 100 });
                }}
                className="w-[26px] bg-transparent border-none outline-none text-[11.5px] text-[var(--bone-90)] focus:text-[var(--bone-100)] p-0 m-0 text-right"
              />
              <span
                onPointerDown={makeScrub(
                  (style.strokeOpacity ?? 1) * 100,
                  v => updateStyle({ strokeOpacity: v / 100 }),
                  1, 0, 100
                )}
                className="cursor-ew-resize select-none text-[10px] text-[var(--bone-40)] font-ui-label flex-shrink-0"
              >%</span>
            </div>
            <Tooltip content={hiddenColors['border'] ? 'Show border' : 'Hide border'} position="top" delay={300}>
              <button
                onClick={() => {
                  const isNowHidden = !hiddenColors['border'];
                  if (isNowHidden) {
                    // Hide border — save current and set transparent
                    prevStrokeRef.current = style.stroke && style.stroke !== 'transparent' ? style.stroke : '#ffffff';
                    prevStrokeOpacityRef.current = style.strokeOpacity ?? 1;
                    updateStyle({ stroke: 'transparent', strokeOpacity: 0, strokeToken: undefined, textToken: undefined });
                  } else {
                    // Show border — restore saved
                    updateStyle({ stroke: prevStrokeRef.current, strokeOpacity: prevStrokeOpacityRef.current });
                  }
                  setHiddenColors(prev => ({ ...prev, border: isNowHidden }));
                }}
                className="w-7 h-7 rounded-[var(--radius-small)] flex items-center justify-center border border-[var(--bone-10)] bg-[var(--card-bg)] hover:bg-[var(--hover-bg)] text-[var(--bone-30)] hover:text-[var(--bone-100)] flex-shrink-0"
              >
                {hiddenColors['border'] ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </Tooltip>
          </div>
        </div>
        
        <div className="mt-2">
          <div className="text-[10.5px] font-ui-label text-[var(--bone-45)] mb-1">Weight</div>
          <div className="flex gap-2 items-center">
            <div className="flex-1">
              <SliderGroup
                options={STROKE_WIDTH_PRESETS.map(p => p.key)}
                value={strokeWidthToPreset(style.strokeWidth)}
                onChange={key => {
                  const width = STROKE_WIDTH_PRESETS.find(p => p.key === key)!.width;
                  updateStyle({ strokeWidth: width });
                }}
                getTooltip={key => key.charAt(0).toUpperCase() + key.slice(1)}
                renderLabel={key => {
                  const p = STROKE_WIDTH_PRESETS.find(o => o.key === key)!;
                  return (
                    <svg width="16" height="12" viewBox="0 0 16 12" fill="none" stroke="currentColor" strokeLinecap="round">
                      <line x1="2" y1="6" x2="14" y2="6" strokeWidth={p.iconStroke} />
                    </svg>
                  );
                }}
              />
            </div>

            <div className="flex-1">
              <SliderGroup
                options={['solid', 'dashed', 'dotted'] as const}
                value={(style.strokeStyle ?? 'solid') as 'solid' | 'dashed' | 'dotted'}
                onChange={ss => updateStyle({ strokeStyle: ss })}
                getTooltip={ss => ss.charAt(0).toUpperCase() + ss.slice(1)}
                renderLabel={ss => ss === 'solid' ? '—' : ss === 'dashed' ? '- -' : '···'}
              />
            </div>
          </div>
        </div>

        {isArrowheadAllowed && (
          <div className="mt-2">
            <div className="text-[10.5px] font-ui-label text-[var(--bone-45)] mb-1">Arrowheads</div>
            <div className="flex gap-2">
              <div className="flex-1 min-w-0">
                <Tooltip content="Start arrowhead" position="top" delay={300}>
                  <ArrowheadDropdown
                    value={hasSelection ? (ref?.startArrowhead?.type ?? 'none') : (activeStyle.startArrowhead?.type ?? 'none')}
                    onChange={type => updateBlockFields({ startArrowhead: { type: type as any } })}
                  />
                </Tooltip>
              </div>
              <div className="flex-1 min-w-0">
                <Tooltip content="End arrowhead" position="top" delay={300}>
                  <ArrowheadDropdown
                    value={hasSelection ? (ref?.endArrowhead?.type ?? 'filled-triangle') : (activeStyle.endArrowhead?.type ?? 'filled-triangle')}
                    align="right"
                    onChange={type => updateBlockFields({ endArrowhead: { type: type as any } })}
                  />
                </Tooltip>
              </div>
            </div>
          </div>
        )}
      </PanelSection>
      )}



      {ref && (ref.shapeKind === 'arrow' || ref.shapeKind === 'line' || ref.shapeKind === 'freedraw') && ref.editMode === 'advanced' && (() => {
        const radii = ref.pointRadiuses ?? [];
        const allSame = radii.length > 0 && radii.every(r => r === radii[0]);
        const hasMixed = radii.length > 1 && !allSame;
        const selIdx = selectedPointIndex != null && selectedPointIndex < radii.length ? selectedPointIndex : null;
        const currentVal = selIdx != null ? radii[selIdx] : (allSame ? radii[0] : null);
        return (
          <PanelSection title="Corner Radius">
            {selIdx != null ? (
              <PropRow label={`Corner #${selIdx + 1}`}>
                <input
                  type="number" min={0} max={100} step={1}
                  value={currentVal ?? 20}
                  onChange={e => {
                    const v = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                    const newRadii = [...radii];
                    if (selIdx < newRadii.length) {
                      newRadii[selIdx] = v;
                    }
                    updateBlockFields({ pointRadiuses: newRadii });
                  }}
                  className="flex-1 h-7 bg-[var(--card-bg)] rounded-[var(--radius-small)] text-[11.5px] text-[var(--bone-90)] border border-transparent focus:border-[var(--brand-blue)] [&:not(:focus)]:hover:bg-[var(--hover-bg)] outline-none px-2"
                />
              </PropRow>
            ) : hasMixed ? (
              <PropRow label="Corners">
                <div className="flex-1 h-7 bg-[var(--card-bg)] rounded-[var(--radius-small)] flex items-center px-2">
                  <span className="text-[11px] text-[var(--bone-40)]">Mixed</span>
                </div>
              </PropRow>
            ) : allSame ? (
              <PropRow label="Corners">
                <input
                  type="number" min={0} max={100} step={1}
                  value={currentVal ?? 20}
                  onChange={e => {
                    const v = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                    updateBlockFields({ pointRadiuses: Array(radii.length).fill(v) });
                  }}
                  className="flex-1 h-7 bg-[var(--card-bg)] rounded-[var(--radius-small)] text-[11.5px] text-[var(--bone-90)] border border-transparent focus:border-[var(--brand-blue)] [&:not(:focus)]:hover:bg-[var(--hover-bg)] outline-none px-2"
                />
              </PropRow>
            ) : null}
          </PanelSection>
        );
      })()}

      {supportsRadius && ref && (() => {
        const radii = style.cornerRadii;
        const independent = Array.isArray(radii);
        const eff = (b: EditorBlock) => {
          const ext = b.canvasStyleExt ?? {};
          if (ext.cornerRadii) return ext.cornerRadii[0];
          if (ext.cornerRadius != null) return ext.cornerRadius;
          return getCornerRadius(ext.roundCorners, b.width ?? 0, b.height ?? 0);
        };
        const refRad = eff(ref);
        const uniformMixed = selected.length > 1 && selected.some(b => eff(b) !== refRad);
        return (
          <PanelSection
            title="Corner Radius"
            action={
              <Tooltip content={independent ? 'Link all corners' : 'Independent corners'} position="top" delay={300}>
                <button
                  type="button"
                  aria-label={independent ? 'Link all corners' : 'Independent corners'}
                  aria-pressed={independent}
                  onClick={() => {
                    if (independent) updateStyle({ cornerRadii: undefined }, 'Corner radius');
                    else {
                      const r = Math.max(0, Math.round(uniformMixed ? 0 : refRad));
                      updateStyle({ cornerRadii: [r, r, r, r] }, 'Corner radius');
                    }
                  }}
                  className={cn(
                    'flex h-5 w-5 items-center justify-center rounded-[4px] transition-colors cursor-pointer',
                    independent ? 'bg-[var(--brand-blue)] text-white' : 'text-[var(--bone-45)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]',
                  )}
                >
                  <svg width="11" height="11" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.4">
                    <path d="M5.5 8.5 8.5 5.5M4 10.5a2.5 2.5 0 0 1 0-3.5l1-1.5a2.5 2.5 0 0 1 3.5 0M10 3.5a2.5 2.5 0 0 1 0 3.5L9 8.5a2.5 2.5 0 0 1-3.5 0" strokeLinecap="round" />
                  </svg>
                </button>
              </Tooltip>
            }
          >
            {!independent ? (
              <InspectorField
                label="Corner radius"
                prefix={<span className="text-[10px] leading-none">R</span>}
                value={uniformMixed ? null : Math.round(refRad)}
                min={0}
                onChange={v => updateStyle({ cornerRadius: Math.max(0, Math.round(v)), cornerRadii: undefined }, 'Corner radius')}
              />
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {(['TL', 'TR', 'BR', 'BL'] as const).map((c, i) => (
                  <InspectorField
                    key={c}
                    label={`Corner ${c}`}
                    prefix={<span className="font-mono text-[9px] leading-none">{c}</span>}
                    value={radii && radii[i] != null ? Math.round(radii[i]) : 0}
                    min={0}
                    onChange={v => {
                      const next: [number, number, number, number] = [radii?.[0] ?? 0, radii?.[1] ?? 0, radii?.[2] ?? 0, radii?.[3] ?? 0];
                      next[i] = Math.max(0, Math.round(v));
                      updateStyle({ cornerRadii: next }, 'Corner radius');
                    }}
                  />
                ))}
              </div>
            )}
          </PanelSection>
        );
      })()}

      <PanelSection title="Options" className="pb-3.5">
        <div className="flex items-center gap-2">
          <Tooltip content={style.locked ? "Unlock" : "Lock"} position="top" delay={300}>
            <button
              onClick={() => updateStyle({ locked: !style.locked })}
              className={cn(
                "flex-1 h-7 rounded-[var(--radius-small)] border border-transparent outline-none flex items-center justify-center transition-none cursor-pointer",
                style.locked
                  ? "bg-[var(--brand-blue)] text-white"
                  : "bg-[var(--card-bg)] text-[var(--bone-100)] opacity-60 hover:opacity-100 hover:bg-[var(--hover-bg)]"
              )}
            >
              {style.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
            </button>
          </Tooltip>

          <Tooltip content="Duplicate" position="top" delay={300}>
            <button
              onClick={onDuplicateSelection}
              className="flex-1 h-7 rounded-[var(--radius-small)] border border-transparent outline-none flex items-center justify-center bg-[var(--card-bg)] text-[var(--bone-100)] opacity-60 hover:opacity-100 hover:bg-[var(--hover-bg)] transition-none cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
          </Tooltip>

          <Tooltip content="Delete" position="top" delay={300}>
            <button
              onClick={onDeleteSelection}
              className="flex-1 h-7 rounded-[var(--radius-small)] border border-transparent outline-none flex items-center justify-center danger-soft transition-none cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
        </div>
      </PanelSection>
    </>
  ) : (
    <>
      <div data-inspector-header className="flex items-center gap-2 border-b border-[var(--bone-10)] px-4 py-2.5">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--radius-small)] bg-[var(--card-bg)] text-[var(--bone-60)]">
          <Frame className="w-3.5 h-3.5" />
        </span>
        <span className="flex-1 truncate text-[12px] font-medium text-[var(--bone-100)]">{activePageName || 'Page'}</span>
        <span className="text-[10px] text-[var(--bone-40)]">Page</span>
      </div>
      <PanelSection 
        title="Background"
        action={
          canvasBgColor !== 'default' && (
            <Tooltip content="Reset to default background" position="top" delay={300}>
              <button
                onClick={() => onCanvasBgColorChange('default')}
                className="text-[10px] font-ui text-[var(--bone-45)] hover:text-[var(--bone-100)] transition-none cursor-pointer"
              >
                Reset
              </button>
            </Tooltip>
          )
        }
      >
        <div className="flex flex-col gap-1 mb-1">
          <span className="text-[10.5px] font-ui-label text-[var(--bone-45)] select-none">Color</span>
          <div className="flex items-center gap-2">
            <div className={cn(
              "flex-1 flex items-center h-7 rounded-[var(--radius-small)] border px-2 gap-2 relative transition-all duration-150 focus-within:border-[var(--brand-blue)]",
              activePicker === 'bg'
                ? "border-[var(--brand-blue)] bg-[var(--card-bg)]"
                : "border-[var(--bone-10)] bg-[var(--card-bg)] [&:not(:focus-within)]:hover:bg-[var(--hover-bg)]"
            )}>
              {/* Color swatch square */}
              <div className="relative w-3.5 h-3.5 rounded-[3px] border border-[var(--bone-15)] flex-shrink-0 cursor-pointer color-swatch-trigger overflow-hidden">
                <button
                  onClick={(e) => togglePicker('bg', e)}
                  className="w-full h-full rounded-[3px] block transition-none"
                  style={{ backgroundColor: !canvasBgColor || canvasBgColor === 'default' ? 'var(--app-background)' : canvasBgColor, opacity: canvasBgOpacity ?? 1 }}
                />
              </div>
              
              {/* Hex value text */}
              <input
                type="text"
                value={!canvasBgColor || canvasBgColor === 'default' ? (resolveCSSVar('--app-background') || '').replace('#', '').toUpperCase() : (canvasBgColor || '').replace('#', '').toUpperCase()}
                onChange={e => {
                  const val = e.target.value;
                  if (val.toLowerCase() === 'default') {
                    onCanvasBgColorChange('default');
                  } else {
                    const hex = val.replace(/[^0-9a-fA-F]/g, '');
                    if (hex.length <= 6) {
                      onCanvasBgColorChange('#' + hex);
                    }
                  }
                }}
                className={cn(
                  "w-full bg-transparent border-none outline-none text-[11.5px] text-[var(--bone-90)] focus:text-[var(--bone-100)] p-0 m-0",
                  canvasBgColor !== 'default' && "uppercase"
                )}
              />
              
              {/* Separator and Opacity percentage */}
              <div className="w-px h-4 bg-[var(--bone-15)] flex-shrink-0" />
              <input
                type="text"
                value={Math.round(canvasBgOpacity * 100)}
                onChange={e => {
                  const num = Math.min(100, Math.max(0, parseInt(e.target.value.replace(/[^0-9]/g, '')) || 0));
                  onCanvasBgOpacityChange(num / 100);
                }}
                className="w-[26px] bg-transparent border-none outline-none text-[11.5px] text-[var(--bone-90)] focus:text-[var(--bone-100)] p-0 m-0 text-right"
              />
              <span
                onPointerDown={makeScrub(
                  canvasBgOpacity * 100,
                  v => onCanvasBgOpacityChange(v / 100),
                  1, 0, 100
                )}
                className="cursor-ew-resize select-none text-[10px] text-[var(--bone-40)] font-ui-label flex-shrink-0"
              >%</span>
            </div>
          </div>
          <div className="flex items-center gap-2 mt-1.5">
            <button
              onClick={() => onCaptureBgChange(!captureBg)}
              className="w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 border-[var(--bone-30)] hover:border-[var(--bone-70)] bg-[var(--card-bg)] hover:bg-[var(--hover-bg)] transition-colors duration-200 ease-in-out"
            >
              {captureBg && <Check className="w-[10px] h-[10px] text-[var(--bone-100)] stroke-[3px]" />}
            </button>
            <span className="text-[10px] font-ui-label text-[var(--bone-60)] select-none">Show in exports</span>
          </div>
        </div>
      </PanelSection>

      <PanelSection 
        title="Pattern"
        action={
          (canvasPattern !== 'grid' || canvasPatternColor !== 'default' || canvasPatternOpacity !== 0.03) && (
            <Tooltip content="Reset to default pattern" position="top" delay={300}>
              <button
                onClick={() => {
                  onCanvasPatternChange('grid');
                  onCanvasPatternColorChange('default');
                  onCanvasPatternOpacityChange(0.03);
                }}
                className="text-[10px] font-ui text-[var(--bone-45)] hover:text-[var(--bone-100)] transition-none cursor-pointer"
              >
                Reset
              </button>
            </Tooltip>
          )
        }
      >
        <SliderGroup
          options={['none', 'grid', 'dots'] as const}
          value={canvasPattern}
          onChange={onCanvasPatternChange}
          renderLabel={p => (
            <>
              {PATTERN_ICONS[p]}
              <span>{p.charAt(0).toUpperCase() + p.slice(1)}</span>
            </>
          )}
        />

        {canvasPattern !== 'none' && (
          <div className="flex flex-col gap-1 mt-2.5">
            <span className="text-[10.5px] font-ui-label text-[var(--bone-45)] select-none">Color</span>
            <div className="flex items-center gap-2">
              <div className={cn(
                "flex-1 flex items-center h-7 rounded-[var(--radius-small)] border px-2 gap-2 relative transition-all duration-150 focus-within:border-[var(--brand-blue)]",
                activePicker === 'pattern'
                  ? "border-[var(--brand-blue)] bg-[var(--card-bg)]"
                  : "border-[var(--bone-10)] bg-[var(--card-bg)] [&:not(:focus-within)]:hover:bg-[var(--hover-bg)]"
              )}>
                {/* Color swatch square */}
                <div className="relative w-3.5 h-3.5 rounded-[3px] border border-[var(--bone-15)] flex-shrink-0 cursor-pointer color-swatch-trigger overflow-hidden">
                  <button
                    onClick={(e) => togglePicker('pattern', e)}
                    className="w-full h-full rounded-[3px] block transition-none"
                    style={{ backgroundColor: !canvasPatternColor || canvasPatternColor === 'default' ? 'var(--bone-100)' : canvasPatternColor }}
                  />
                </div>
                
                {/* Hex value text */}
                <input
                  type="text"
                  value={!canvasPatternColor || canvasPatternColor === 'default' ? (resolveCSSVar('--bone-100') || '').replace('#', '').toUpperCase() : (canvasPatternColor || '').replace('#', '').toUpperCase()}
                  onChange={e => {
                    const val = e.target.value;
                    if (val.toLowerCase() === 'default') {
                      onCanvasPatternColorChange('default');
                    } else {
                      const hex = val.replace(/[^0-9a-fA-F]/g, '');
                      if (hex.length <= 6) {
                        onCanvasPatternColorChange('#' + hex);
                      }
                    }
                  }}
                  className={cn(
                    "w-full bg-transparent border-none outline-none text-[11.5px] text-[var(--bone-90)] focus:text-[var(--bone-100)] p-0 m-0",
                    canvasPatternColor !== 'default' && "uppercase"
                  )}
                />
                
                {/* Separator and adjustable Opacity percentage */}
                <div className="w-px h-4 bg-[var(--bone-15)] flex-shrink-0" />
                <input
                  type="text"
                  value={Math.round(canvasPatternOpacity * 100)}
                  onChange={e => {
                    const num = Math.min(100, Math.max(0, parseInt(e.target.value.replace(/[^0-9]/g, '')) || 0));
                    onCanvasPatternOpacityChange(num / 100);
                  }}
                  className="w-[26px] bg-transparent border-none outline-none text-[11.5px] text-[var(--bone-90)] focus:text-[var(--bone-100)] p-0 m-0 text-right"
                />
                <span
                  onPointerDown={makeScrub(
                    canvasPatternOpacity * 100,
                    v => onCanvasPatternOpacityChange(v / 100),
                    1, 0, 100
                  )}
                  className="cursor-ew-resize select-none text-[10px] text-[var(--bone-40)] font-ui-label flex-shrink-0"
                >%</span>
              </div>
            </div>
          </div>
        )}
      </PanelSection>

      <PanelSection title="Export Preview" collapsible defaultOpen={false} className="pb-3.5">
        <div
          onClick={() => {
            setHasGeneratedPreview(true);
            handleCapture();
          }}
          className={cn(
            "relative w-full overflow-hidden rounded-[var(--radius-medium)] border border-[var(--bone-6)] flex items-center justify-center cursor-pointer hover:border-[var(--bone-30)] transition-colors",
            capturing && "skeleton-shimmer-fast",
            previewUrl && !captureBg && "transparency-grid",
            !(previewUrl && !captureBg) && "bg-[var(--bone-5)]"
          )}
          style={{ aspectRatio: '16/10' }}
                >
          {!capturing && (previewUrl ? (
            <img src={previewUrl} alt="Export preview" className="w-full h-full object-contain" />
          ) : (
            <div className="flex flex-col items-center justify-center gap-1">
              <Camera className="w-5 h-5 text-[var(--bone-30)]" />
              <span className="text-[10px] text-[var(--bone-30)]">Click to capture preview</span>
            </div>
          ))}
          {capturing && (
            <div className="absolute inset-0 rounded-[var(--radius-small)] flex flex-col items-center justify-center gap-1.5">
              <Scan className="w-5 h-5 text-[var(--bone-30)]" />
              <span className="text-[11px] font-ui-label text-[var(--bone-40)]">Capturing preview…</span>
            </div>
          )}
        </div>

        {previewUrl && previewSize && (
          <div className="flex items-center justify-center mt-1 text-[10px] font-ui-label text-[var(--bone-40)] select-none">
            {previewSize.w} × {previewSize.h} px
          </div>
        )}

        <div className="mt-2">
          <span className="text-[10px] font-ui-label text-[var(--bone-60)] block mb-1">Filename &amp; Format</span>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={fileName}
              onChange={e => onFileNameChange(e.target.value)}
              className="flex-[2] h-7 bg-[var(--card-bg)] rounded-[var(--radius-small)] border border-transparent focus:border-[var(--brand-blue)] [&:not(:focus)]:hover:bg-[var(--hover-bg)] px-2 text-[11.5px] text-[var(--bone-90)] focus:text-[var(--bone-100)] outline-none transition-none"
            />
            <ExportSelect
              value={exportFormat}
              onChange={v => onExportFormatChange(v as any)}
              options={[
                { value: 'png', label: 'PNG' },
                { value: 'jpg', label: 'JPG' },
                { value: 'svg', label: 'SVG' },
              ]}
            />
          </div>
        </div>

        <div className="flex gap-2 mt-2">
          <div className="flex-1">
            <span className="text-[10.5px] font-ui-label text-[var(--bone-45)] block mb-1">Scale</span>
            <ExportSelect
              value={String(captureScale)}
              onChange={v => onCaptureScaleChange(Number(v))}
              options={[
                { value: '0.5', label: '0.5x' },
                { value: '0.75', label: '0.75x' },
                { value: '1', label: '1x' },
                { value: '1.5', label: '1.5x' },
                { value: '2', label: '2x' },
                { value: '3', label: '3x' },
                { value: '5', label: '5x' },
              ]}
            />
          </div>
          <div className="flex-1">
            <span className="text-[10.5px] font-ui-label text-[var(--bone-45)] block mb-1">Ratio</span>
            <ExportSelect
              value={captureRatio}
              onChange={v => onCaptureRatioChange(v as any)}
              align="right"
              popupWidth={95}
              options={[
                { value: 'screen', label: 'Screen' },
                { value: '16:9', label: '16:9' },
                { value: '4:3', label: '4:3' },
                { value: '1:1', label: '1:1' },
              ]}
            />
          </div>
          <div className="flex-1">
            <span className="text-[10.5px] font-ui-label text-[var(--bone-45)] block mb-1">Orient</span>
            <ExportSelect
              value={captureOrientation}
              onChange={v => onCaptureOrientationChange(v as any)}
              iconOnly
              align="right"
              popupWidth={120}
              options={[
                { value: 'horizontal', label: 'Horizontal', icon: <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="1.5" y="4" width="13" height="8" rx="1.5" /></svg> },
                { value: 'vertical', label: 'Vertical', icon: <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="4" y="1.5" width="8" height="13" rx="1.5" /></svg> },
              ]}
            />
          </div>
        </div>

        {previewUrl && (
          <div className="flex gap-2 mt-2">
            <button
              onClick={async () => {
                if (copySuccess) return;
                try {
                  const res = await fetch(previewUrl);
                  const blob = await res.blob();
                  const mime = exportFormat === 'jpg' ? 'image/jpeg' : 'image/png';
                  await navigator.clipboard.write([new ClipboardItem({ [mime]: blob })]);
                } catch {}
                setCopySuccess(true);
                setTimeout(() => setCopySuccess(false), 1500);
              }}
              className={cn(
                "flex-1 h-7 rounded-[var(--radius-small)] text-[11px] font-semibold transition-none cursor-pointer flex items-center justify-center gap-1",
                copySuccess
                  ? "bg-[#22c55e1a] text-[#22c55e]"
                  : "bg-[var(--card-bg)] hover:bg-[var(--hover-bg)] text-[var(--bone-60)] hover:text-[var(--bone-100)]"
              )}
            >
              {copySuccess ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copySuccess ? 'Copied' : 'Copy'}
            </button>
            <button
              onClick={() => {
                if (downloadSuccess) return;
                const a = document.createElement('a');
                a.href = previewUrl;
                a.download = `${fileName}.${exportFormat}`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                setDownloadSuccess(true);
                setTimeout(() => setDownloadSuccess(false), 1500);
              }}
              className={cn(
                "flex-1 h-7 rounded-[var(--radius-small)] text-[11px] font-semibold transition-none cursor-pointer flex items-center justify-center gap-1",
                downloadSuccess
                  ? "bg-[#22c55e1a] text-[#22c55e]"
                  : "bg-[var(--card-bg)] hover:bg-[var(--hover-bg)] text-[var(--bone-60)] hover:text-[var(--bone-100)]"
              )}
            >
              {downloadSuccess ? <Check className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
              {downloadSuccess ? 'Downloaded' : 'Download'}
            </button>
          </div>
        )}
      </PanelSection>
    </>
  )}
      </div>

      {/* Sibling color picker popover */}
      {activePicker && (
        <ColorPickerPopover
          color={
            activePicker === 'fill' ? (style.fill || '#ffffff') :
            activePicker === 'border' ? (style.stroke || '#ffffff') :
            activePicker === 'bg' ? (canvasBgColor === 'default' ? '#F8F8F6' : canvasBgColor) :
            (canvasPatternColor === 'default' ? (isDark ? '#E9E9E2' : '#242423') : canvasPatternColor)
          }
          opacity={
            activePicker === 'fill' ? (style.fillOpacity ?? 1) :
            activePicker === 'border' ? (style.strokeOpacity ?? 1) :
            activePicker === 'bg' ? canvasBgOpacity :
            canvasPatternOpacity
          }
          onChange={(color, opacity) => {
            if (activePicker === 'fill') {
              updateStyle({ fill: color, fillOpacity: opacity, fillToken: undefined });
            } else if (activePicker === 'border') {
              updateStyle({ stroke: color, strokeOpacity: opacity, strokeToken: undefined, textToken: undefined });
            } else if (activePicker === 'bg') {
              onCanvasBgColorChange(color);
              onCanvasBgOpacityChange(opacity);
            } else if (activePicker === 'pattern') {
              onCanvasPatternColorChange(color);
              onCanvasPatternOpacityChange(opacity);
            }
          }}
          onClose={() => setActivePicker(null)}
          style={{
            left: `${pickerPos.left}px`,
            top: `${pickerPos.top}px`,
          }}
        />
      )}
    </div>
    </>   );
}
