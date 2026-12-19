import { describe, it, expect } from 'vitest';
import { getBaseTourSteps, PRO_TOUR_STEPS } from './onboardingSteps';

describe('getBaseTourSteps', () => {
  it('returns 4 steps in the create -> tasks -> sync -> chat order', () => {
    const steps = getBaseTourSteps(true);
    expect(steps.map(s => s.id)).toEqual(['create', 'tasks', 'sync', 'chat']);
  });

  it('targets the real, stable data-tour-id anchors', () => {
    const steps = getBaseTourSteps(true);
    expect(steps.map(s => s.targetId)).toEqual([
      'new-page-button',
      'new-task-button',
      'sync-badge',
      'nav-chat',
    ]);
  });

  it('navigates through tracker, the default workspace, and chat, but not on step 1', () => {
    const steps = getBaseTourSteps(true);
    expect(steps[0].navigateTo).toBeUndefined();
    expect(steps[1].navigateTo).toBe('tracker');
    expect(steps[2].navigateTo).toBe('default-workspace');
    expect(steps[3].navigateTo).toBe('chat');
  });

  it('the chat step explains upgrade for a Free-tier account', () => {
    const steps = getBaseTourSteps(false);
    expect(steps[3].body.toLowerCase()).toContain('upgrade');
  });

  it('the chat step has no upgrade mention for a paid account', () => {
    const steps = getBaseTourSteps(true);
    expect(steps[3].body.toLowerCase()).not.toContain('upgrade');
  });
});

describe('PRO_TOUR_STEPS', () => {
  it('covers Chat then Brain', () => {
    expect(PRO_TOUR_STEPS.map(s => s.targetId)).toEqual(['nav-chat', 'brain-toggle']);
  });
});
