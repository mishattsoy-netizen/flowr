'use client';

import { cn } from '@/lib/utils';
import { Tooltip } from '@/components/layout/Tooltip';
import { TONES } from '@/lib/palette';

export interface BudgetSegment {
  key: string;
  label: string;
  tokens: number;
  color: string;
}

export const BUDGET_COLORS = {
  system: TONES.blue,
  vaultGuide: TONES.purple,
  instructions: TONES.cyan,
  skills: TONES.amber,
  memories: TONES.pink,
  memoryCore: TONES.blue,
  memoryRetrieved: TONES.green,
  history: TONES.green,
  dynamic: TONES.gray,
  free: 'var(--bone-6)',
} as const;

export function formatBudgetTokens(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1000) {
    const k = n / 1000;
    return `${k >= 10 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, '')}k`;
  }
  return String(Math.round(n));
}

export function BudgetBar({
  segments,
  total,
  ariaLabel,
  className,
  legend = true,
  compact = false,
  hideBar = false,
}: {
  segments: BudgetSegment[];
  total: number;
  ariaLabel?: string;
  className?: string;
  legend?: boolean;
  compact?: boolean;
  /** Show only the legend (e.g. the composer popover already has its own context bar). */
  hideBar?: boolean;
}) {
  const safeTotal = Math.max(1, total);
  const shown = segments.filter((s) => s.tokens > 0);
  const used = segments.reduce((n, s) => n + Math.max(0, s.tokens), 0);
  const free = Math.max(0, total - used);

  return (
    <div className={className}>
      {!hideBar ? (
      <div
        role="img"
        aria-label={ariaLabel ?? 'Budget usage'}
        className={cn(
          'flex w-full overflow-hidden rounded-full bg-[var(--bone-6)]',
          compact ? 'h-[5px]' : 'h-2.5',
        )}
      >
        {shown.map((s) => (
          <Tooltip key={s.key} content={`${s.label}: ${formatBudgetTokens(s.tokens)} tokens`}>
            <span
              className="h-full min-w-[2px] shrink-0 first:rounded-l-full last:rounded-r-full"
              style={{ width: `${(s.tokens / safeTotal) * 100}%`, backgroundColor: s.color }}
            />
          </Tooltip>
        ))}
        {free > 0 && shown.length === 0 ? <span className="h-full w-full" /> : null}
      </div>
      ) : null}
      {legend ? (
        <div className={cn('mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5', compact ? 'text-[11.5px]' : 'text-[12px]')}>
          {segments.map((s) => (
            <Tooltip key={s.key} content={`${s.label}: ${formatBudgetTokens(s.tokens)} tokens`}>
              <span className="inline-flex items-center gap-1.5 text-[var(--bone-60)]">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: s.color }} aria-hidden="true" />
                <span className="font-normal">{s.label}</span>
                <span className="font-medium tabular-nums text-[var(--bone-90)]">{formatBudgetTokens(s.tokens)}</span>
              </span>
            </Tooltip>
          ))}
          <Tooltip content={`Free space: ${formatBudgetTokens(free)} tokens`}>
            <span className="inline-flex items-center gap-1.5 text-[var(--bone-60)]">
              <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--bone-10)]" aria-hidden="true" />
              <span className="font-normal">Free</span>
              <span className="font-medium tabular-nums text-[var(--bone-90)]">{formatBudgetTokens(free)}</span>
            </span>
          </Tooltip>
        </div>
      ) : null}
    </div>
  );
}