"use client";

import type React from 'react';
import { EditorBlock } from '@/data/store';
import { cn } from '@/lib/utils';

function decodeEntities(str: string): string {
  return str
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"');
}

/** Strip HTML tags, markdown syntax, and decode HTML entities */
function stripHtml(str: string): string {
  return decodeEntities(str
    .replace(/<[^>]+>/g, ' ')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\*(.+?)\*/g, '$1')
    .replace(/`(.+?)`/g, '$1')
    .replace(/\[(.+?)\]\(.+?\)/g, '$1')
    .replace(/^[-*+]\s+/, '')
    .replace(/^[0-9]+\.\s+/, '')
    .replace(/^\[[ x]\]\s+/, '')
    .replace(/\s+/g, ' ')
    .trim());
}

/**
 * Parse a block's HTML content into React nodes, rendering inline-link-btn
 * anchors as underlined text spans and everything else as plain text.
 */
function parseInlineContent(html: string): React.ReactNode {
  // Split on inline-link-btn anchors, capture their inner text
  const parts = html.split(/(<a\b[^>]*class="[^"]*inline-link-btn[^"]*"[^>]*>[\s\S]*?<\/a>)/gi);
  if (parts.length === 1) {
    // No inline links — plain text after entity decode
    const plain = decodeEntities(html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
    return plain || null;
  }
  return parts.map((part, idx) => {
    if (/inline-link-btn/i.test(part)) {
      // Extract data-label or inner text
      const labelMatch = part.match(/data-label="([^"]*)"/i);
      const innerMatch = part.match(/>([^<]*)</);
      const label = decodeEntities((labelMatch?.[1] || innerMatch?.[1] || 'link').trim());
      if (!label) return null;
      return (
        <span key={idx} className="underline underline-offset-2 decoration-[var(--bone-30)] text-[var(--bone-50)]">
          {label}
        </span>
      );
    }
    const plain = decodeEntities(part.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '));
    return plain || null;
  });
}

export function NoteBlockPreview({ blocks }: { blocks: EditorBlock[] }) {
  if (!blocks || blocks.length === 0) {
    return <span className="text-[12px] text-[var(--bone-30)] italic">No preview content</span>;
  }

  const previewBlocks = blocks
    .filter(b => !['shape', 'frame', 'column'].includes(b.type));

  const rows: React.ReactNode[] = previewBlocks.map((b, i) => {
    const text = stripHtml(b.content || '');

    switch (b.type) {
      case 'text': {
        const isH = b.style === 'title' || b.style === 'heading' || b.style === 'subheading';
        const isMono = b.style === 'mono';
        const content = parseInlineContent(b.content || '');
        if (!content) return null;
        return (
          <div key={i} className={cn(
            'truncate',
            isH ? 'font-semibold text-[13px] text-[var(--bone-80)]' :
            isMono ? 'font-mono text-[11px] text-[var(--bone-50)] bg-[var(--bone-10)] px-1.5 py-[1px] rounded' :
            'text-[12px] text-[var(--bone-60)]'
          )}>
            {content}
          </div>
        );
      }
      case 'bulletList':
        return (
          <div key={i} className="flex items-center gap-1.5 text-[12px] text-[var(--bone-60)]">
            <span className="w-[5px] h-[5px] rounded-full bg-[var(--bone-30)] flex-shrink-0" />
            <span className="truncate">{text || '…'}</span>
          </div>
        );
      case 'dashedList':
        return (
          <div key={i} className="flex items-center gap-1.5 text-[12px] text-[var(--bone-60)]">
            <span className="w-[8px] h-[1.5px] bg-[var(--bone-30)] flex-shrink-0" />
            <span className="truncate">{text || '…'}</span>
          </div>
        );
      case 'numberedList':
        return (
          <div key={i} className="flex items-center gap-1.5 text-[12px] text-[var(--bone-60)]">
            <span className="text-[var(--bone-30)] flex-shrink-0 font-mono">{i + 1}.</span>
            <span className="truncate">{text || '…'}</span>
          </div>
        );
      case 'checklist':
        return (
          <div key={i} className="flex items-center gap-1.5 text-[12px] text-[var(--bone-60)]">
            <span className="w-2.5 h-2.5 rounded-[2px] border border-[var(--bone-20)] flex-shrink-0 translate-y-[0.5px]" />
            <span className="truncate">{text || '…'}</span>
          </div>
        );
      case 'quote':
        return (
          <div key={i} className="flex items-center gap-1.5 text-[12px] text-[var(--bone-50)] italic">
            <div className="w-[2px] h-3 bg-[var(--bone-30)] rounded-full flex-shrink-0" />
            <span className="truncate">{text || '…'}</span>
          </div>
        );
      case 'table':
        return (
          <div key={i} className="flex flex-col gap-[2px] w-full">
            <div className="h-[5px] w-full rounded-[1px] bg-[var(--bone-10)]" />
            <div className="h-[4px] w-4/5 rounded-[1px] bg-[var(--bone-6)]" />
            <div className="h-[4px] w-4/5 rounded-[1px] bg-[var(--bone-6)]" />
          </div>
        );
      case 'image':
      case 'video':
        return (
          <div key={i} className="flex items-center gap-1.5 text-[11px] text-[var(--bone-40)]">
            <span>{b.type === 'image' ? '🖼' : '▶'}</span>
            <span>{b.type === 'image' ? 'Image' : 'Video'}</span>
          </div>
        );
      case 'link': {
        let label = '';
        try { if (b.linkUrl) label = new URL(b.linkUrl).hostname; } catch {}
        if (!label) label = stripHtml(b.content || '') || 'Link';
        return (
          <span key={i} className="truncate text-[12px] text-[var(--bone-50)] underline underline-offset-2 decoration-[var(--bone-30)]">
            {label}
          </span>
        );
      }
      case 'divider':
        return <div key={i} className="w-full h-[1px] bg-[var(--bone-6)] my-[3px]" />;
      default:
        if (!text) return null;
        return (
          <div key={i} className="truncate text-[12px] text-[var(--bone-50)]">{text}</div>
        );
    }
  }).filter(Boolean);

  if (rows.length === 0) {
    return <span className="text-[12px] text-[var(--bone-30)] italic">No preview content</span>;
  }

  return <div className="flex flex-col gap-[5px] w-full">{rows}</div>;
}


export function CanvasMiniPreview({ canvasBlocks }: { canvasBlocks: EditorBlock[] }) {
  const visualBlocks = canvasBlocks.filter(b => typeof b.x === 'number' && typeof b.y === 'number');

  if (visualBlocks.length === 0) {
    return (
      <div className="relative w-full h-full bg-[var(--bone-3)] border border-[var(--bone-6)] rounded-md overflow-hidden flex items-center justify-center">
        <div
          className="absolute inset-0 opacity-[0.01]"
          style={{
            backgroundImage: 'linear-gradient(to right, var(--bone-100) 1px, transparent 1px), linear-gradient(to bottom, var(--bone-100) 1px, transparent 1px)',
            backgroundSize: '8px 8px',
          }}
        />
        <span className="text-[11px] font-medium text-[var(--bone-40)] select-none">Empty board</span>
      </div>
    );
  }

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  visualBlocks.forEach(b => {
    const x = b.x ?? 0;
    const y = b.y ?? 0;
    const w = b.width ?? 100;
    const h = b.height ?? 80;
    if (x < minX) minX = x;
    if (x + w > maxX) maxX = x + w;
    if (y < minY) minY = y;
    if (y + h > maxY) maxY = y + h;
  });

  const mapW = maxX - minX;
  const mapH = maxY - minY;
  const targetW = 248 - 12;
  const targetH = 120 - 12;

  const scale = Math.min(targetW / (mapW || 1), targetH / (mapH || 1), 0.15);
  const offsetX = 6 + (targetW - mapW * scale) / 2;
  const offsetY = 6 + (targetH - mapH * scale) / 2;

  return (
    <div className="relative w-full h-full bg-[var(--bone-3)] border border-[var(--bone-6)] rounded-md overflow-hidden">
      <div
        className="absolute inset-0 opacity-[0.01]"
        style={{
          backgroundImage: 'linear-gradient(to right, var(--bone-100) 1px, transparent 1px), linear-gradient(to bottom, var(--bone-100) 1px, transparent 1px)',
          backgroundSize: '8px 8px',
        }}
      />
      {visualBlocks.map(b => {
        const left = offsetX + ((b.x ?? 0) - minX) * scale;
        const top = offsetY + ((b.y ?? 0) - minY) * scale;
        const width = Math.max((b.width ?? 100) * scale, 1.5);
        const height = Math.max((b.height ?? 80) * scale, 1.5);

        const fill = b.canvasStyleExt?.fill || b.bgColor || 'var(--bone-20)';
        const isCircle = b.shapeKind === 'ellipse';
        const isLine = b.shapeKind === 'line' || b.shapeKind === 'arrow';

        if (isLine) {
          return (
            <div
              key={b.id}
              className="absolute bg-[var(--bone-30)] opacity-60"
              style={{ left, top, width, height, borderRadius: 1 }}
            />
          );
        }

        return (
          <div
            key={b.id}
            className={cn(
              "absolute border-[0.5px] border-[var(--bone-10)] opacity-70",
              isCircle ? "rounded-full" : "rounded-[1.5px]"
            )}
            style={{ left, top, width, height, backgroundColor: fill }}
          />
        );
      })}
    </div>
  );
}
