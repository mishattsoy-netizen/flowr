'use client'

import { Fragment } from 'react'
import { VaultRefPill } from './VaultRefPill'
import { stepTextLines } from '@/lib/chat/stepText'

/**
 * Step detail text (Slice B): Flowr-native items render as pills, all other file paths as dimmed
 * mono chips, model-only instruction lines are dropped. Used by the Chat steps (StepsBlock) and
 * the Code skin (CodeSteps).
 */
export function StepText({
  text,
  className = 'whitespace-pre-wrap break-words text-[13.5px] leading-relaxed text-[var(--bone-70)]',
}: {
  text: string
  className?: string
}) {
  const lines = stepTextLines(text)
  if (lines.length === 0) return <div className={className}>{text}</div>
  return (
    <div className={className}>
      {lines.map((line, i) => (
        <Fragment key={i}>
          {i > 0 ? '\n' : null}
          {line.tokens.map((tok, j) =>
            tok.t === 'ref' ? (
              <VaultRefPill key={j} kind={tok.kind} title={tok.title} path={tok.path} split />
            ) : tok.t === 'path' ? (
              <code
                key={j}
                className="rounded-[4px] bg-[var(--bone-5)] px-1 py-[1px] font-mono text-[12px] text-[var(--bone-50)]"
              >
                {tok.text}
              </code>
            ) : (
              <Fragment key={j}>{tok.text}</Fragment>
            ),
          )}
        </Fragment>
      ))}
    </div>
  )
}
