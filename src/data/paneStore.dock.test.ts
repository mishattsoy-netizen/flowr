import { describe, expect, it } from 'vitest'
import { clampDock, DOCK_DEFAULTS } from './paneStore'

describe('dock clamp (docks collapse-only; workspace keeps >= 50% of the column)', () => {
  it('keeps the defaults valid: 15% + 35% = 50% of the column', () => {
    const d = clampDock(DOCK_DEFAULTS)
    expect(d.terminal.fraction + d.plan.fraction).toBeCloseTo(0.5)
  })

  it('cannot grow one dock past the remaining budget while the other is expanded', () => {
    const d = clampDock({
      plan: { open: true, fraction: 0.15 },
      terminal: { open: true, fraction: 0.8 },
    })
    expect(d.terminal.fraction).toBeCloseTo(0.35)
    expect(d.terminal.fraction + d.plan.fraction).toBeLessThanOrEqual(0.5 + 1e-9)
  })

  it('allows a single expanded dock to use the whole dock budget when the other is collapsed', () => {
    const d = clampDock({
      plan: { open: false, fraction: 0.15 },
      terminal: { open: true, fraction: 0.9 },
    })
    expect(d.terminal.fraction).toBeCloseTo(0.5)
    expect(d.plan.fraction).toBeCloseTo(0.15)
  })

  it('re-opening a collapsed dock shrinks the taller one so the workspace never drops below 50%', () => {
    const d = clampDock({
      plan: { open: true, fraction: 0.15 },
      terminal: { open: true, fraction: 0.5 },
    })
    expect(d.terminal.fraction + d.plan.fraction).toBeLessThanOrEqual(0.5 + 1e-9)
    expect(d.plan.fraction).toBeGreaterThanOrEqual(0.12)
    expect(d.terminal.fraction).toBeGreaterThanOrEqual(0.12)
  })

  it('never goes below the 12% minimum', () => {
    const d = clampDock({
      plan: { open: true, fraction: 0.01 },
      terminal: { open: true, fraction: 0.02 },
    })
    expect(d.plan.fraction).toBeCloseTo(0.12)
    expect(d.terminal.fraction).toBeCloseTo(0.12)
  })
})
