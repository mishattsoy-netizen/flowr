'use client';

import { Tooltip } from '@/components/layout/Tooltip'
import { useState, useRef } from 'react'
import { Check, FileText, Terminal, X } from 'lucide-react'
import type { ApprovalChoice, UiApproval } from '@/data/chatStore'
import { cn } from '@/lib/utils'
import { formatCountdown } from '@/lib/chat/toolCards'
import { useCardTimeout } from './useCardTimeout'

const DECIDED_LABEL: Record<ApprovalChoice, string> = {
  allow_once: 'Allowed once',
  allow_always: 'Always allowed',
  deny: 'Denied',
};

/**
 * In-chat approval card for `run_command` (Slice 5b.3).
 * Run once · Always allow `<prefix>` · Deny. Renders inline under the reply while the
 * agent is waiting for the decision, then collapses to a quiet decided state.
 */
export function ApprovalCard({
  approval,
  timeoutMin,
  onDecide,
}: {
  approval: UiApproval;
  timeoutMin: number;
  onDecide: (id: string, decision: ApprovalChoice) => void;
}) {
  const [decidedLocally, setDecidedLocally] = useState<ApprovalChoice | null>(null);
  const decision = approval.decision ?? decidedLocally;
  const waiting = !decision;
  const busy = approval.sending === true;

  const decidedRef = useRef(false)
  const decide = (choice: ApprovalChoice) => {
    if (!waiting || busy || decidedRef.current) return;
    decidedRef.current = true;
    setDecidedLocally(choice);
    onDecide(approval.id, choice);
  };
  const { remainingMs } = useCardTimeout({
    createdAt: approval.createdAt,
    timeoutMin,
    active: waiting && !busy,
    onExpire: () => decide('deny'),
  });

  return (
    <div className="w-full rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-card)] px-3.5 py-3">
      <div className="flex items-center gap-2">
        {approval.allowAlways === false ? (
          <FileText className="h-4 w-4 shrink-0 text-[var(--bone-100)] opacity-60" strokeWidth={2} />
        ) : (
          <Terminal className="h-4 w-4 shrink-0 text-[var(--bone-100)] opacity-60" strokeWidth={2} />
        )}
        <p className="flex-1 text-[14px] font-medium leading-snug text-[var(--bone-100)]">
          {waiting ? (approval.title || 'Run this command?') : DECIDED_LABEL[decision as ApprovalChoice]}
        </p>
        {!waiting ? (
          decision === 'deny' ? (
            <X className="h-4 w-4 shrink-0 text-[var(--bone-100)] opacity-60" strokeWidth={2} />
          ) : (
            <Check className="h-4 w-4 shrink-0 text-[var(--brand-blue)]" strokeWidth={2.2} />
          )
        ) : null}
      </div>
      {approval.description ? (
        <p className="mt-2 text-[13px] leading-relaxed text-[var(--bone-70)]">{approval.description}</p>
      ) : null}
      <pre className="mt-2 max-h-[120px] overflow-auto whitespace-pre-wrap break-words rounded-[8px] bg-[var(--bone-3)] px-2.5 py-2 font-mono text-[12px] leading-relaxed text-[var(--bone-90)]">
        {approval.command}
      </pre>
      {waiting ? (
        <>
          <p className="mt-2 text-[12.5px] font-normal leading-snug text-[var(--bone-60)]">
            {approval.note || 'Runs inside your vault folder. Stdin is closed — interactive commands time out.'}
          </p>
          <div className="mt-3 flex items-center justify-between gap-2">
            <span className="text-[11.5px] leading-none text-[var(--bone-35)]">
              {remainingMs !== null ? `Auto-denies in ${formatCountdown(remainingMs)}` : null}
            </span>
            <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => decide('deny')}
              className="btn-cancel h-8 rounded-[8px] px-3 text-[13px]"
            >
              Deny
            </button>
            {approval.allowAlways !== false ? (
            <Tooltip content={'Always allow commands starting with: ' + approval.prefix} delay={400} ignoreSuppression>
              <button
                type="button"
                disabled={busy}
                onClick={() => decide('allow_always')}
                className={cn(
                  'flex h-8 max-w-[260px] items-center justify-center gap-1.5 rounded-[8px] bg-[var(--bone-10)] px-3 text-[13px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)] disabled:opacity-50',
                )}
              >
                <span className="shrink-0 whitespace-nowrap">Always allow</span>
                <span className="truncate font-mono text-[12px] text-[var(--bone-70)]">{approval.prefix}</span>
              </button>
            </Tooltip>
            ) : null}
            <button
              type="button"
              disabled={busy}
              onClick={() => decide('allow_once')}
              className="flex h-8 items-center justify-center btn-pop rounded-[8px] bg-[var(--brand-blue)] px-3 text-[13px] font-medium text-white transition-[background-color,border-color,color,filter,box-shadow] hover:brightness-110 disabled:opacity-50"
            >
              {approval.allowAlways === false ? 'Allow' : 'Run once'}
            </button>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}