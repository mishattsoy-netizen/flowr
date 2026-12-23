'use client';

import { FileText, Frame, MousePointerClick } from 'lucide-react';

/** Coloured icon chips + the page kinds offered by every "new page" popup (launcher style). */
export type NewPageKind = {
  type: 'note' | 'canvas' | 'interactive';
  label: string;
  color: string;
  Icon: typeof FileText;
  soon?: boolean;
};

export const NEW_PAGE_KINDS: NewPageKind[] = [
  { type: 'note', label: 'Note', color: '#7ea6ff', Icon: FileText },
  { type: 'canvas', label: 'Canvas', color: '#b18cff', Icon: Frame },
  { type: 'interactive', label: 'Interactive', color: '#ffc46b', Icon: MousePointerClick, soon: true },
];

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
  onPick?: (type: 'note' | 'canvas') => void;
}) {
  if (kind.soon || !onPick) {
    return (
      <div
        aria-disabled="true"
        className="flex w-full cursor-default items-center gap-2.5 rounded-[8px] px-2 py-1.5 text-left text-[13px] font-medium tracking-wide text-[var(--bone-35)]"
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
      onClick={() => onPick(kind.type as 'note' | 'canvas')}
      className="flex w-full items-center gap-2.5 rounded-[8px] px-2 py-1.5 text-left text-[13px] font-medium tracking-wide text-[var(--bone-90)] transition-colors hover:bg-[var(--hover-bg)]"
    >
      <PageTypeChip color={kind.color} icon={kind.Icon} />
      <span className="min-w-0 flex-1 truncate">{kind.label}</span>
    </button>
  );
}
