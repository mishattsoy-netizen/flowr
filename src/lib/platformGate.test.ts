// src/lib/platformGate.test.ts
import { describe, it, expect } from 'vitest'
import { shouldGateToGetTheApp } from './platformGate'

describe('shouldGateToGetTheApp', () => {
  it('gates an authenticated free-tier user off desktop', () => {
    expect(shouldGateToGetTheApp({ hasUser: true, isDesktop: false, tierId: 'free' })).toBe(true)
  })

  it('does not gate an authenticated free-tier user on desktop', () => {
    expect(shouldGateToGetTheApp({ hasUser: true, isDesktop: true, tierId: 'free' })).toBe(false)
  })

  it('does not gate a paid-tier user off desktop', () => {
    expect(shouldGateToGetTheApp({ hasUser: true, isDesktop: false, tierId: 'pro' })).toBe(false)
    expect(shouldGateToGetTheApp({ hasUser: true, isDesktop: false, tierId: 'max' })).toBe(false)
  })

  it('does not gate a paid-tier user on desktop', () => {
    expect(shouldGateToGetTheApp({ hasUser: true, isDesktop: true, tierId: 'pro' })).toBe(false)
  })

  it('does not gate when there is no user at all (guest sessions, or the not-logged-in path)', () => {
    expect(shouldGateToGetTheApp({ hasUser: false, isDesktop: false, tierId: 'free' })).toBe(false)
  })

  it('treats an unrecognized tier id as free (deny-by-default, matching isPaidTier)', () => {
    expect(shouldGateToGetTheApp({ hasUser: true, isDesktop: false, tierId: 'nonsense' })).toBe(true)
  })
})
