'use client'

import { useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/components/AuthProvider'
import { clearLegacyInviteCookie } from './actions'

export default function AuthCallbackPage() {
  const { user, loading, session } = useAuth()
  const router = useRouter()
  const processed = useRef(false)

  useEffect(() => {
    if (!loading && user && !processed.current) {
      processed.current = true
      const email = user.email
      if (!email) {
        router.replace('/login?error=auth_failed')
        return
      }

      const finish = async () => {
        const isDesktop = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('desktop') === 'true'

        if (isDesktop && session) {
          // Send session to local API so Electron can retrieve it
          await fetch('/api/auth/desktop-session', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(session)
          })
          router.replace('/auth/callback?success=true')
          return
        }

        const redirect = (() => { try { const url = sessionStorage.getItem('login-redirect'); sessionStorage.removeItem('login-redirect'); return url } catch { return null } })()
        router.replace(redirect || '/app')
      }

      clearLegacyInviteCookie().catch(() => {}).then(finish).catch(() => {
        router.replace('/login?error=auth_failed')
      })
    }
  }, [user, loading, router, session])

  // Supabase reports a failed/expired exchange as error params. Which carrier
  // it uses depends on the flow — the implicit flow puts them in the URL
  // fragment (#error=access_denied&error_code=otp_expired), PKCE puts them in
  // the query string. Check both rather than betting on one.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
    const query = new URLSearchParams(window.location.search)
    const errorCode = hash.get('error_code') ?? query.get('error_code')
    const errorName = hash.get('error') ?? query.get('error')
    if (!errorCode && !errorName) return
    if (errorCode === 'otp_expired' || errorName === 'access_denied') {
      router.replace('/login?error=link_expired')
    } else {
      router.replace('/login?error=auth_failed')
    }
  }, [router])

  useEffect(() => {
    const success = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('success') === 'true'
    if (success) return // Skip fallback timer if login is successfully processed

    const timer = setTimeout(() => {
      if (!user) {
        router.replace('/login?error=auth_failed')
      }
    }, 15000)
    return () => clearTimeout(timer)
  }, [user, router])

  const success = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('success') === 'true'

  if (success) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-4 text-center max-w-sm px-4">
          <div className="w-12 h-12 rounded-full bg-emerald-500/10 flex items-center justify-center text-emerald-500">
            <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <h1 className="text-xl font-bold">Successfully Logged In</h1>
          <p className="text-sm text-muted-foreground">You can now close this browser tab and return to your Flowr desktop application.</p>
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-screen items-center justify-center" style={{ background: '#141413' }}>
      <div className="flex flex-col items-center gap-4 w-[280px]">
        <p className="text-[15px] font-medium" style={{ color: 'rgba(233,233,226,0.55)', fontFamily: 'var(--font-sans)' }}>
          Signing you in…
        </p>
        <div className="w-full h-[3px] rounded-full overflow-hidden" style={{ background: 'rgba(233,233,226,0.10)' }}>
          <div className="h-full rounded-full w-[100px] loading-progress-bar" style={{ background: '#2A78D6' }} />
        </div>
      </div>
      <style dangerouslySetInnerHTML={{
        __html: `
        .loading-progress-bar { animation: indeterminate 1.5s infinite ease-in-out !important; }
        @keyframes indeterminate {
          0% { transform: translateX(-100px); }
          100% { transform: translateX(280px); }
        }
      `}} />
    </div>
  )
}
