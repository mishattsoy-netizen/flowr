"use client";
import React, { useLayoutEffect, useRef } from 'react';
import type { EditorBlock } from '@/data/store';
import { useCanvasStore } from './CanvasEngineContext';
import { cn } from '@/lib/utils';
import { textFontCss } from '@/lib/canvas/textFonts';
import { resolveBlockFontFamily, resolveCanvasStyle } from '@/lib/canvas/tokenBindings';
import { shadowCss } from '@/lib/canvas/effects';

export const TEXT_FONT_FAMILY = 'inherit'; // app font
export const DEFAULT_FONT_SIZE = 20;
export const LINE_HEIGHT = 1.25;

let measurer: HTMLDivElement | null = null;

function prepareMeasurer(fontSize: number, fontFamily?: string): HTMLDivElement | null {
  if (typeof document === 'undefined') return null;
  if (!measurer) {
    measurer = document.createElement('div');
    measurer.style.cssText = 'position:absolute;visibility:hidden;left:-9999px;top:-9999px;box-sizing:border-box;';
    document.body.appendChild(measurer);
  }
  // Match the exact font the text renders with ('sans' = the app's base font), so measured
  // sizes don't drift from what is painted on the canvas.
  const css = fontFamily ? textFontCss(fontFamily) : TEXT_FONT_FAMILY;
  measurer.style.fontFamily = css === 'inherit' ? getComputedStyle(document.body).fontFamily : css;
  measurer.style.fontSize = `${fontSize}px`;
  measurer.style.lineHeight = String(LINE_HEIGHT);
  return measurer;
}

export function measureTextSize(text: string, fontSize: number, fontFamily?: string): { width: number; height: number } {
  const m = prepareMeasurer(fontSize, fontFamily);
  if (!m) {
    const lines = text.split('\n');
    return { width: Math.max(...lines.map(l => l.length), 1) * fontSize * 0.6, height: lines.length * fontSize * LINE_HEIGHT };
  }
  m.style.whiteSpace = 'pre';
  m.style.wordBreak = 'normal';
  m.style.width = 'auto';
  m.textContent = text || ' ';
  const rect = m.getBoundingClientRect();
  // Extra right-side padding (beyond the +2 fudge) so the blinking caret after the last
  // character has room and isn't clipped by the textarea's overflow-hidden edge.
  return { width: Math.max(rect.width + 2 + fontSize * 0.15, fontSize * 0.6), height: Math.max(rect.height, fontSize * LINE_HEIGHT) };
}

/**
 * Height measure for fixed-width text (S5): wraps at maxWidth and returns the wrapped box
 * height (width is the fixed box width). Keeps the DOM measurer and the CSS of the text box
 * identical (white-space: pre-wrap + word-break: break-word).
 */
export function measureWrappedTextSize(text: string, fontSize: number, maxWidth: number, fontFamily?: string): { width: number; height: number } {
  const width = Math.max(maxWidth, fontSize);
  const m = prepareMeasurer(fontSize, fontFamily);
  if (!m) {
    const charsPerLine = Math.max(1, Math.floor(width / (fontSize * 0.6)));
    let lines = 0;
    for (const raw of (text || ' ').split('\n')) lines += Math.max(1, Math.ceil(raw.length / charsPerLine));
    return { width, height: lines * fontSize * LINE_HEIGHT };
  }
  m.style.whiteSpace = 'pre-wrap';
  m.style.wordBreak = 'break-word';
  m.style.width = `${width}px`;
  m.textContent = text || ' ';
  const rect = m.getBoundingClientRect();
  return { width, height: Math.max(rect.height, fontSize * LINE_HEIGHT) };
}

interface Props {
  block: EditorBlock;
  isEditing: boolean;
  onStartEdit: () => void;
  onEndEdit: () => void;
}

export function CanvasTextElement({ block, isEditing, onStartEdit, onEndEdit }: Props) {
  const updateCanvasBlock = useCanvasStore(s => s.updateCanvasBlock);
  const deleteCanvasBlock = useCanvasStore(s => s.deleteCanvasBlock);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const fontSize = block.fontSize ?? DEFAULT_FONT_SIZE;
  const textStyleResolved = resolveCanvasStyle(block.canvasStyleExt, { text: true });
  const color = textStyleResolved.stroke || 'var(--bone-90)';
  const align = block.textAlign ?? 'left';
  const resolvedFamily = resolveBlockFontFamily(block);
  const fontFamily = textFontCss(resolvedFamily);
  // Fixed-width box (S5): wraps at block.width and only grows in height. Requires a real width.
  const fixedWidth = !!block.fixedWidth && (block.width ?? 0) > 1;

  // Keep block dimensions synced to content when it changes from OUTSIDE the typing path
  // (fontSize / font family / width-mode change, undo/redo, sync). Typing itself writes
  // content+size together in applyValue below — a store write from inside a layout effect on
  // every keystroke can nest React updates deep enough to trip "Maximum update depth exceeded".
  useLayoutEffect(() => {
    if (fixedWidth) {
      const { height } = measureWrappedTextSize(block.content ?? '', fontSize, block.width ?? 0, resolvedFamily);
      if (Math.abs((block.height ?? 0) - height) > 0.5) updateCanvasBlock(block.id, { height });
      return;
    }
    const { width, height } = measureTextSize(block.content ?? '', fontSize, resolvedFamily);
    if (Math.abs((block.width ?? 0) - width) > 0.5 || Math.abs((block.height ?? 0) - height) > 0.5) {
      updateCanvasBlock(block.id, { width, height });
    }
  }, [block.content, fontSize, resolvedFamily, fixedWidth, block.width]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    if (isEditing) {
      taRef.current?.focus();
      taRef.current?.setSelectionRange(taRef.current.value.length, taRef.current.value.length);
    }
  }, [isEditing]);

  const applyValue = (v: string) => {
    if (fixedWidth) {
      const { height } = measureWrappedTextSize(v, fontSize, block.width ?? 0, resolvedFamily);
      updateCanvasBlock(block.id, { content: v, height });
    } else {
      updateCanvasBlock(block.id, { content: v, ...measureTextSize(v, fontSize, resolvedFamily) });
    }
  };

  const styleCommon: React.CSSProperties = {
    fontSize, lineHeight: LINE_HEIGHT, color, textAlign: align,
    fontFamily, width: '100%', height: '100%',
    whiteSpace: fixedWidth ? 'pre-wrap' : 'pre',
    wordBreak: fixedWidth ? 'break-word' : undefined,
    ...(block.fontWeight ? { fontWeight: block.fontWeight } : {}),
    ...(block.letterSpacing ? { letterSpacing: block.letterSpacing } : {}),
    ...(shadowCss(textStyleResolved.shadow) ? { filter: shadowCss(textStyleResolved.shadow) } : {}),
  };

  if (isEditing) {
    return (
      <textarea
        ref={taRef}
        className="bg-transparent outline-none resize-none overflow-hidden block caret-[var(--brand-blue)] p-0 m-0 border-0 box-border"
        style={styleCommon}
        value={block.content}
        onChange={e => applyValue(e.target.value)}
        onBlur={() => {
          if (!(block.content ?? '').trim()) deleteCanvasBlock(block.id);
          onEndEdit();
        }}
        onKeyDown={e => {
          if (e.key === 'Escape') { e.stopPropagation(); (e.target as HTMLTextAreaElement).blur(); }
        }}
        onPointerDown={e => e.stopPropagation()}
      />
    );
  }
  const link = block.link;
  return (
    <div className={cn("select-none")} style={styleCommon} onDoubleClick={onStartEdit}>
      {link ? (
        <a
          href={link}
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: 'var(--brand-blue)', textDecoration: 'underline', textUnderlineOffset: 3 }}
          onPointerDown={e => e.stopPropagation()}
          onClick={e => e.stopPropagation()}
          onDoubleClick={e => { e.stopPropagation(); onStartEdit(); }}
        >
          {block.content || link}
        </a>
      ) : block.content}
    </div>
  );
}
