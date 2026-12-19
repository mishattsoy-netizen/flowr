import { describe, it, expect } from 'vitest'
import { isAllowedOrigin } from './urls'

describe('isAllowedOrigin', () => {
  it('allows the configured app origin', () => {
    expect(isAllowedOrigin('https://app.flowr.website')).toBe(true)
  })

  it('allows any localhost port (dev server, Electron picks random ports)', () => {
    expect(isAllowedOrigin('http://localhost:3000')).toBe(true)
    expect(isAllowedOrigin('http://localhost:54321')).toBe(true)
    expect(isAllowedOrigin('http://127.0.0.1:3000')).toBe(true)
  })

  it('allows the Electron app:// scheme', () => {
    expect(isAllowedOrigin('app://.')).toBe(true)
  })

  it('rejects the marketing site — it has no chat feature', () => {
    expect(isAllowedOrigin('https://flowr.website')).toBe(false)
    expect(isAllowedOrigin('https://www.flowr.website')).toBe(false)
  })

  it('rejects an unrelated origin', () => {
    expect(isAllowedOrigin('https://evil.example.com')).toBe(false)
  })

  it('rejects a lookalike that merely contains the app domain', () => {
    expect(isAllowedOrigin('https://app.flowr.website.evil.com')).toBe(false)
  })
})
