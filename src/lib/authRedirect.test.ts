import { describe, it, expect } from 'vitest'
import { isDesktopOrigin, authCallbackUrl } from './authRedirect'

describe('isDesktopOrigin', () => {
  it('treats 127.0.0.1 origins as desktop regardless of port', () => {
    expect(isDesktopOrigin('http://127.0.0.1:54321')).toBe(true)
    expect(isDesktopOrigin('http://127.0.0.1:8080')).toBe(true)
  })

  it('treats hosted origins as not desktop', () => {
    expect(isDesktopOrigin('https://app.flowr.website')).toBe(false)
  })

  it('treats localhost dev server as not desktop', () => {
    expect(isDesktopOrigin('http://localhost:3000')).toBe(false)
  })

  it('returns false for an empty origin', () => {
    expect(isDesktopOrigin('')).toBe(false)
  })
})

describe('authCallbackUrl', () => {
  it('deep-links back into the app on desktop', () => {
    expect(authCallbackUrl('http://127.0.0.1:54321')).toBe('flowr://auth/callback')
  })

  it('uses the web callback route on hosted origins', () => {
    expect(authCallbackUrl('https://app.flowr.website')).toBe(
      'https://app.flowr.website/auth/callback'
    )
  })

  it('strips a trailing slash before appending the callback path', () => {
    expect(authCallbackUrl('https://app.flowr.website/')).toBe(
      'https://app.flowr.website/auth/callback'
    )
  })
})
