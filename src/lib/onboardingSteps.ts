// src/lib/onboardingSteps.ts
//
// Pure step configuration for both onboarding tours. No React, no DOM — the
// OnboardingTour component (src/components/onboarding/OnboardingTour.tsx)
// consumes this data and does the actual rendering/navigation.

export type TourStep = {
  id: string;
  /** Matches a `data-tour-id` attribute on the real target element. */
  targetId: string;
  /**
   * If set, the tour navigates here (via setActiveEntityId, which accepts
   * any string id — 'default-workspace' is the id Task 1 gives the
   * auto-created default workspace, not a top-level page like the other
   * three values) before showing this step.
   */
  navigateTo?: 'dashboard' | 'tracker' | 'chat' | 'default-workspace';
  title: string;
  body: string;
};

export function getBaseTourSteps(canSyncToCloud: boolean): TourStep[] {
  return [
    {
      id: 'create',
      targetId: 'new-page-button',
      title: 'Create anything here',
      body: 'Click here any time to create a note or canvas.',
    },
    {
      id: 'tasks',
      targetId: 'new-task-button',
      navigateTo: 'tracker',
      title: 'This is Tasks',
      body: 'Click New Task to add one.',
    },
    {
      id: 'sync',
      targetId: 'sync-badge',
      navigateTo: 'default-workspace',
      title: 'How syncing works',
      body: 'This shows how a workspace syncs. Free stays local — upgrade to Pro for cloud sync anywhere.',
    },
    {
      id: 'chat',
      targetId: 'nav-chat',
      navigateTo: 'chat',
      title: 'Ask Flowr AI',
      body: canSyncToCloud
        ? 'Ask Flowr AI anything about your notes, tasks, and canvases.'
        : 'Ask Flowr AI anything about your notes, tasks, and canvases — upgrade to Pro to unlock it.',
    },
  ];
}

export const PRO_TOUR_STEPS: TourStep[] = [
  {
    id: 'pro-chat',
    targetId: 'nav-chat',
    navigateTo: 'chat',
    title: 'Flowr AI, unlocked',
    body: 'Ask questions, generate content, and let Flowr AI work across your notes, tasks, and canvases.',
  },
  {
    id: 'pro-brain',
    targetId: 'brain-toggle',
    title: 'Meet your Brain',
    body: 'Brain connects your notes so Flowr AI can reason across everything you’ve written.',
  },
];
