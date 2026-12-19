'use client'

import { Suspense, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { useAuth } from '@/components/AuthProvider'

type Phase = 'idle' | 'sending' | 'sent' | 'expired'



function LoadingFrame() {
  return (
    <div className="flex h-screen items-center justify-center" style={{ background: '#141413' }}>
      <div className="flex flex-col items-center gap-4 w-[280px]">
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

function LoginPageInner() {
  const { user, loading, signInWithGoogle, signInWithEmail } = useAuth()
  const router = useRouter()
  const searchParams = useSearchParams()

  const [email, setEmail] = useState('')
  const [phase, setPhase] = useState<Phase>('idle')
  const [error, setError] = useState<string | null>(null)
  const [signedOut, setSignedOut] = useState(false)

  useEffect(() => {
    const err = searchParams.get('error')
    if (err === 'auth_failed') setError('Something went wrong signing you in. Please try again.')
    if (err === 'link_expired') {
      setError(null)
      setPhase('expired')
    }
    if (searchParams.get('signedOut') === 'true') setSignedOut(true)
  }, [searchParams])

  // Auto-dismiss the signed-out banner.
  useEffect(() => {
    if (!signedOut) return
    const t = setTimeout(() => setSignedOut(false), 5000)
    return () => clearTimeout(t)
  }, [signedOut])

  useEffect(() => {
    if (!loading && user) {
      const redirect = (() => { try { return sessionStorage.getItem('login-redirect') } catch { return null } })()
      sessionStorage.removeItem('login-redirect')
      router.replace(redirect || '/app')
    }
  }, [user, loading, router])

  const rememberRedirect = () => {
    const redirect = searchParams.get('redirect') || '/app'
    try { sessionStorage.setItem('login-redirect', redirect) } catch { }
  }

  const submitEmail = async () => {
    const trimmed = email.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError('Enter a valid email address.')
      return
    }
    setError(null)
    setPhase('sending')
    rememberRedirect()
    const { error: sendError } = await signInWithEmail(trimmed)
    if (sendError) {
      setError(sendError)
      setPhase('idle')
      return
    }
    setPhase('sent')
  }

  if (loading) return <LoadingFrame />

  const headline =
    phase === 'sent' ? 'Check your inbox'
      : phase === 'expired' ? 'That link expired'
        : 'Your quiet workspace'

  const lede =
    phase === 'sent' ? `We sent a sign-in link to ${email.trim()}. It works once and expires in 15 minutes.`
      : phase === 'expired' ? 'Sign-in links last 15 minutes. Send yourself a fresh one, or continue with Google.'
        : 'Sign in or create your workspace — notes, canvas, tasks and a personal AI, all in one quiet app.'

  return (
    <div
      className="relative min-h-screen flex flex-col overflow-hidden"
      style={{ background: '#141413', color: '#eeeee8', letterSpacing: '0.04em', fontFamily: 'var(--font-sans)' }}
    >

      {signedOut && (
        <div
          className="relative z-10 w-full text-center py-3 text-[13px]"
          style={{ background: 'rgba(59,168,106,0.12)', borderBottom: '1px solid rgba(59,168,106,0.30)', color: '#3ba86a' }}
        >
          You&apos;ve been signed out.
        </div>
      )}

      <header className="relative z-[2] flex items-center justify-between" style={{ padding: '26px 44px' }}>
        <Link href="/" className="inline-block select-none" style={{ userSelect: 'none', WebkitUserSelect: 'none' }}>
          <img
            src="/Main brand icons/Logo-header.svg"
            alt="Flowr"
            draggable={false}
            className="select-none"
            style={{ height: 38, width: 'auto', userSelect: 'none', WebkitUserSelect: 'none' }}
          />
        </Link>
      </header>

      <div className="relative z-[2] flex-1 max-w-[1440px] w-full mx-auto flex flex-col lg:flex-row items-center justify-center gap-10 lg:gap-[100px] px-6 pb-10 lg:pb-11">
        {/* LEFT — same-sized transparent container as right artwork panel */}
        <div
          className="relative w-full lg:w-[660px] shrink-0 mx-auto flex flex-col items-center justify-center text-center px-6 lg:px-12 py-10"
          style={{
            height: 'min(780px, 82vh)',
          }}
        >
          <div className="w-full max-w-[440px] flex flex-col items-center text-center">
            <h1
              className="m-0 whitespace-pre-line text-[38px] lg:text-[54px]"
              style={{ fontFamily: 'var(--font-display)', letterSpacing: '-0.02em', fontWeight: 400, lineHeight: 1.05 }}
            >
              {headline}
            </h1>
            <p className="mt-4 max-w-[380px]" style={{ fontSize: 16, lineHeight: 1.55, color: 'rgba(233,233,226,0.55)' }}>
              {lede}
            </p>

          <div
            className="self-stretch box-border flex flex-col"
            style={{
              marginTop: 38,
              background: 'rgba(27,27,26,0.82)',
              backdropFilter: 'blur(8px)',
              border: '1px solid rgba(233,233,226,0.10)',
              borderRadius: 16,
              padding: 22,
              gap: 14,
            }}
          >
            {error && (
              <div
                className="text-[13px] text-left"
                style={{
                  background: 'rgba(224,101,106,0.10)',
                  border: '1px solid rgba(224,101,106,0.30)',
                  borderRadius: 10,
                  padding: '10px 12px',
                  color: '#f0b8ba',
                }}
              >
                {error}
              </div>
            )}

            {phase === 'sent' ? (
              <>
                <div
                  className="flex items-center gap-3 text-left"
                  style={{ background: '#141413', border: '1px solid rgba(233,233,226,0.12)', borderRadius: 12, padding: '12px 14px' }}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="rgba(233,233,226,0.55)" strokeWidth="1.7">
                    <rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3.5 7 8.5 6 8.5-6" />
                  </svg>
                  <span className="text-[14.5px]">{email.trim()}</span>
                </div>
                <button
                  onClick={() => { setPhase('idle'); setError(null) }}
                  className="w-full text-[13px]"
                  style={{ color: 'rgba(233,233,226,0.55)', textDecoration: 'underline', textUnderlineOffset: 2 }}
                >
                  Use a different email
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={() => { rememberRedirect(); signInWithGoogle() }}
                  className="flex items-center justify-center w-full hover:opacity-90 transition-opacity"
                  style={{
                    gap: 10,
                    background: '#232322',
                    border: '1px solid rgba(233,233,226,0.10)',
                    borderRadius: 10,
                    padding: '13px 0',
                    fontSize: 14.5,
                    fontWeight: 500,
                  }}
                >
                  <svg width="17" height="17" viewBox="0 0 48 48">
                    <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.6 30.2 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.8 6.1C12.3 13.2 17.6 9.5 24 9.5z" />
                    <path fill="#4285F4" d="M46.1 24.6c0-1.6-.1-3.2-.4-4.6H24v9.1h12.4c-.5 2.9-2.1 5.3-4.5 7l7.6 5.9c4.4-4.1 6.6-10.1 6.6-17.4z" />
                    <path fill="#FBBC05" d="M10.4 28.7a14.5 14.5 0 0 1 0-9.4l-7.8-6.1a24 24 0 0 0 0 21.6l7.8-6.1z" />
                    <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.8 2.3-8.3 2.3-6.4 0-11.7-3.7-13.6-9.9l-7.8 6.1C6.5 42.6 14.6 48 24 48z" />
                  </svg>
                  Continue with Google
                </button>

                <div
                  className="flex items-center"
                  style={{ gap: 12, color: 'rgba(233,233,226,0.25)', fontFamily: 'var(--font-mono)', fontSize: 10, letterSpacing: '0.16em' }}
                >
                  <span className="flex-1" style={{ height: 1, background: 'rgba(233,233,226,0.10)' }} />
                  OR
                  <span className="flex-1" style={{ height: 1, background: 'rgba(233,233,226,0.10)' }} />
                </div>

                <div className="flex flex-col" style={{ gap: 10 }}>
                  <div
                    className="flex items-center"
                    style={{
                      gap: 10,
                      background: '#141413',
                      border: error ? '1px solid rgba(224,101,106,0.45)' : '1px solid rgba(233,233,226,0.12)',
                      boxShadow: error ? '0 0 0 3px rgba(224,101,106,0.10)' : undefined,
                      borderRadius: 10,
                      padding: '13px 14px',
                    }}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="rgba(233,233,226,0.38)" strokeWidth="1.7">
                      <rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3.5 7 8.5 6 8.5-6" />
                    </svg>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') submitEmail() }}
                      placeholder="you@studio.com"
                      disabled={phase === 'sending'}
                      className="flex-1 bg-transparent outline-none text-[14.5px]"
                      style={{ color: '#eeeee8' }}
                    />
                  </div>

                  <button
                    onClick={submitEmail}
                    disabled={phase === 'sending'}
                    className="flex items-center justify-center w-full hover:opacity-90 transition-opacity"
                    style={{
                      gap: 8,
                      background: '#2A78D6',
                      color: '#fff',
                      borderRadius: 10,
                      padding: '13px 0',
                      fontSize: 14.5,
                      fontWeight: 600,
                      boxShadow: '0 1px 0 rgba(255,255,255,0.18) inset',
                      opacity: phase === 'sending' ? 0.5 : 1,
                    }}
                  >
                    {phase === 'sending' ? 'Sending…' : phase === 'expired' ? 'Send a new link' : 'Continue with email'}
                    {phase !== 'sending' && (
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M5 12h13M13 6l6 6-6 6" />
                      </svg>
                    )}
                  </button>
                </div>

                <div style={{ fontSize: 11.5, lineHeight: 1.55, color: 'rgba(233,233,226,0.35)', textAlign: 'center' }}>
                  New here? The same link creates your account — no password to remember. If you signed up with Google, use that button instead.
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const secure = window.location.protocol === 'https:' ? '; Secure' : ''
                    document.cookie = `flowr_guest=1; path=/; max-age=34560000${secure}`
                    router.push('/app?guest=1')
                  }}
                  className="text-[12px] text-center"
                  style={{ color: 'rgba(233,233,226,0.4)', textDecoration: 'underline', textUnderlineOffset: 2 }}
                >
                  Try without an account
                </button>
              </>
            )}
          </div>
        </div>
        </div>

        {/* RIGHT — cinematic panel, hidden on mobile per handoff frame 1b */}
        <div className="relative hidden lg:flex items-center justify-center shrink-0" style={{ width: 660, height: 'min(780px, 82vh)' }}>
          <div
            className="w-full h-full relative"
            style={{
              borderRadius: 30,
              overflow: 'hidden',
              background: '#161615',
            }}
          >
            <img
              src="/clean_analog_cozy_desk.png"
              alt="Flowr workspace"
              className="w-full h-full object-cover"
            />
          </div>
        </div>
      </div>
    </div>
  )
}

export default function LoginPage() {
  return (
    <Suspense fallback={<LoadingFrame />}>
      <LoginPageInner />
    </Suspense>
  )
}
