// src/components/onboarding/OnboardingTour.tsx
'use client'

import { useEffect, useState, useCallback } from 'react'
import { useStore } from '@/data/store'
import type { TourStep } from '@/lib/onboardingSteps'

/**
 * Generic guided-tour engine: given a step list, finds the real DOM element
 * matching `data-tour-id="<step.targetId>"`, outlines it, and shows a
 * tooltip nearby. The rest of the app stays fully visible and interactive
 * (no dimming/modal lock) — see docs/superpowers/specs/2026-07-31-first-run-onboarding-design.md
 * for why. Used for both the base 4-step tour and the 2-step Pro tour.
 */
export default function OnboardingTour({
  steps,
  onFinish,
  onSkip,
}: {
  steps: TourStep[]
  onFinish: () => void
  onSkip: () => void
}) {
  const setActiveEntityId = useStore(s => s.setActiveEntityId)
  const [stepIndex, setStepIndex] = useState(0)
  const [rect, setRect] = useState<DOMRect | null>(null)

  const step = steps[stepIndex]

  // Navigate to the step's page (if any), then locate its target element.
  // Runs on every step change; a short poll covers the case where the
  // target hasn't mounted yet on the freshly-navigated page.
  useEffect(() => {
    // setActiveEntityId accepts any string id, so this covers both the three
    // top-level pages ('dashboard'/'tracker'/'chat') and 'default-workspace'
    // (a real entity id created in Task 1), with no cast needed.
    if (step.navigateTo) setActiveEntityId(step.navigateTo)

    setRect(null)
    let cancelled = false
    let attempts = 0
    const tryLocate = () => {
      if (cancelled) return
      const el = document.querySelector(`[data-tour-id="${step.targetId}"]`)
      if (el) {
        setRect(el.getBoundingClientRect())
        return
      }
      attempts += 1
      if (attempts < 20) setTimeout(tryLocate, 100) // up to 2s for the target to mount
    }
    tryLocate()

    return () => { cancelled = true }
  }, [stepIndex, step.navigateTo, step.targetId, setActiveEntityId])

  // Keep the outline/tooltip aligned if the page scrolls or resizes mid-step.
  const reposition = useCallback(() => {
    const el = document.querySelector(`[data-tour-id="${step.targetId}"]`)
    if (el) setRect(el.getBoundingClientRect())
  }, [step.targetId])

  useEffect(() => {
    window.addEventListener('resize', reposition)
    window.addEventListener('scroll', reposition, true)
    return () => {
      window.removeEventListener('resize', reposition)
      window.removeEventListener('scroll', reposition, true)
    }
  }, [reposition])

  const isLast = stepIndex === steps.length - 1
  const next = () => (isLast ? onFinish() : setStepIndex(i => i + 1))

  if (!rect) return null // target not found yet (or ever) — render nothing rather than a floating orphan tooltip

  const tooltipTop = rect.bottom + 10
  const tooltipLeft = Math.max(12, Math.min(rect.left, window.innerWidth - 250))

  return (
    <>
      <div
        className="fixed z-[9997] pointer-events-none rounded-md"
        style={{
          top: rect.top - 4,
          left: rect.left - 8,
          width: rect.width + 16,
          height: rect.height + 8,
          border: '1.5px solid #2A78D6',
        }}
      />
      <div
        className="fixed z-[9998]"
        style={{
          top: tooltipTop,
          left: tooltipLeft,
          width: 230,
          background: '#232322',
          border: '1px solid rgba(233,233,226,0.15)',
          borderRadius: 10,
          padding: 12,
          boxShadow: '0 12px 30px rgba(0,0,0,0.4)',
          color: '#eeeee8',
        }}
      >
        <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>{step.title}</div>
        <div style={{ fontSize: 11, color: 'rgba(233,233,226,0.65)', lineHeight: 1.4 }}>{step.body}</div>
        <div className="flex items-center justify-between" style={{ marginTop: 10 }}>
          <span style={{ fontSize: 10, color: 'rgba(233,233,226,0.35)' }}>{stepIndex + 1} / {steps.length}</span>
          <div className="flex items-center gap-3">
            <button onClick={onSkip} style={{ fontSize: 10.5, color: 'rgba(233,233,226,0.4)' }}>Skip tour</button>
            <button onClick={next} style={{ fontSize: 11, color: '#2A78D6', fontWeight: 600 }}>
              {isLast ? 'Done' : 'Next →'}
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
