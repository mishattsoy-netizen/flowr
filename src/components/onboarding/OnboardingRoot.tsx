// src/components/onboarding/OnboardingRoot.tsx
'use client'

import { useState } from 'react'
import { useStore } from '@/data/store'
import { useAuth } from '@/components/AuthProvider'
import { useAppReady } from '@/hooks/useAppReady'
import { isPaidTier } from '@/lib/tier'
import { getBaseTourSteps, PRO_TOUR_STEPS, type TourStep } from '@/lib/onboardingSteps'
import OnboardingWelcome from './OnboardingWelcome'
import OnboardingTour from './OnboardingTour'

type Phase = 'idle' | 'welcome' | 'tour' | 'pro-tour'

export default function OnboardingRoot() {
  const isInitialSync = useStore(s => s.isInitialSync)
  const onboarding = useStore(s => s.onboarding)
  const setOnboardingTourSeen = useStore(s => s.setOnboardingTourSeen)
  const setOnboardingProTourSeen = useStore(s => s.setOnboardingProTourSeen)
  const setActiveEntityId = useStore(s => s.setActiveEntityId)
  const { tier } = useAuth()
  const { isReady } = useAppReady()

  const [phase, setPhase] = useState<Phase>('idle')
  const [steps, setSteps] = useState<TourStep[]>([])

  // Local persistence (IndexedDB) hydrates asynchronously. Without this,
  // onboarding briefly reads its default {tourSeen: false} before the real
  // persisted value arrives, so this component can commit to 'welcome' on a
  // slow-hydration load even though the tour was already completed.
  if (!isReady) return null
  if (isInitialSync) return null

  const paid = isPaidTier(tier ?? '')

  if (phase === 'idle') {
    if (!onboarding.tourSeen) {
      setPhase('welcome')
    } else if (paid && !onboarding.proTourSeen) {
      setSteps(PRO_TOUR_STEPS)
      setPhase('pro-tour')
    }
    return null
  }

  const startBaseTour = () => {
    setActiveEntityId('dashboard')
    setSteps(getBaseTourSteps(paid))
    setPhase('tour')
  }

  const finishBaseTour = () => {
    setOnboardingTourSeen(true)
    // Re-evaluate immediately: a Pro account that just finished the base
    // tour should see the Pro tour next, not wait for a reload.
    if (paid && !onboarding.proTourSeen) {
      setSteps(PRO_TOUR_STEPS)
      setPhase('pro-tour')
    } else {
      setPhase('idle')
    }
  }

  const finishProTour = () => {
    setOnboardingProTourSeen(true)
    setPhase('idle')
  }

  if (phase === 'welcome') {
    return <OnboardingWelcome onOpen={startBaseTour} onSkip={startBaseTour} />
  }

  if (phase === 'tour') {
    return <OnboardingTour steps={steps} onFinish={finishBaseTour} onSkip={finishBaseTour} />
  }

  if (phase === 'pro-tour') {
    return <OnboardingTour steps={steps} onFinish={finishProTour} onSkip={finishProTour} />
  }

  return null
}
