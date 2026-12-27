'use client';

import { FileText, Frame, MousePointerClick } from 'lucide-react';

/**
 * Reserved entity-type icon + colour registry (Visuals v2): Note #7ea6ff blue · Canvas #b18cff purple ·
 * Interactive page #ffc46b amber sparkle. Used by the New Page popup, sidebar rows, page headers,
 * command palette and the empty Interactive Page workspace.
 */
export type NewPageType = 'note' | 'canvas' | 'interactive';

export type NewPageKind = {
  type: NewPageType;
  label: string;
  color: string;
  Icon: typeof FileText;
  soon?: boolean;
};

export const PAGE_KIND_COLORS = {
  note: '#7ea6ff',
  canvas: '#b18cff',
  interactive: '#ffc46b',
} as const;

export const NEW_PAGE_KINDS: NewPageKind[] = [
  { type: 'note', label: 'Note', color: PAGE_KIND_COLORS.note, Icon: FileText },
  { type: 'canvas', label: 'Design page', color: PAGE_KIND_COLORS.canvas, Icon: Frame },
  { type: 'interactive', label: 'Interactive', color: PAGE_KIND_COLORS.interactive, Icon: MousePointerClick },
];

/** The page-type icon + colour for sidebar rows, tabs and headers (`page` = Interactive Page). */
export function pageKindStyle(type: NewPageType): { color: string; Icon: typeof FileText } {
  if (type === 'note') return { color: PAGE_KIND_COLORS.note, Icon: FileText };
  if (type === 'canvas') return { color: PAGE_KIND_COLORS.canvas, Icon: Frame };
  return { color: PAGE_KIND_COLORS.interactive, Icon: MousePointerClick };
}

export function PageTypeChip({ color, icon: Icon }: { color: string; icon: typeof FileText }) {
  return (
    <span
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px]"
      style={{ backgroundColor: `color-mix(in srgb, ${color} 18%, transparent)`, color }}
    >
      <Icon strokeWidth={2} className="h-4 w-4" />
    </span>
  );
}

/** One popup row for a new-page kind (coloured chip · label · optional Soon). */
export function NewPageKindRow({
  kind,
  onPick,
}: {
  kind: NewPageKind;
  onPick?: (type: NewPageType) => void;
}) {
  if (kind.soon || !onPick) {
    return (
      <div
        aria-disabled="true"
        className="flex w-full cursor-default items-center gap-2.5 rounded-[8px] p-1.5 text-left text-[13px] font-medium tracking-wide text-[var(--bone-35)]"
      >
        <PageTypeChip color={kind.color} icon={kind.Icon} />
        <span className="min-w-0 flex-1 truncate">{kind.label}</span>
        <span className="pr-1 text-[11px]">Soon</span>
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={() => onPick(kind.type)}
      className="flex w-full items-center gap-2.5 rounded-[8px] p-1.5 text-left text-[13px] font-medium tracking-wide text-[var(--bone-90)] transition-colors hover:bg-[var(--hover-bg)]"
    >
      <PageTypeChip color={kind.color} icon={kind.Icon} />
      <span className="min-w-0 flex-1 truncate">{kind.label}</span>
    </button>
  );
}
