'use client'

import { createContext, useContext, useEffect, useState, useRef, type ReactNode } from 'react'
import { createClient } from '@/utils/supabase/client'
import type { User, Session } from '@supabase/supabase-js'
import { useRouter, usePathname } from 'next/navigation'
import { authCallbackUrl } from '@/lib/authRedirect'

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`))
  return match ? decodeURIComponent(match[1]) : null
}

function writeCookie(name: string, value: string, maxAgeSeconds: number) {
  if (typeof document === 'undefined') return
  const secure = typeof window !== 'undefined' && window.location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = `${name}=${value}; path=/; max-age=${maxAgeSeconds}${secure}`
}

function clearCookie(name: string) {
  if (typeof document === 'undefined') return
  document.cookie = `${name}=; path=/; max-age=0`
}

interface AuthContextValue {
  user: User | null
  session: Session | null
  loading: boolean
  isAdmin: boolean
  isAdminLoading: boolean
  tier: string | null
  tierLoading: boolean
  signInWithGoogle: () => Promise<void>
  signInWithEmail: (email: string) => Promise<{ error: string | null }>
  signOut: (redirectTo?: string) => Promise<void>
  updateProfile: (data: { display_name?: string; avatar_url?: string }) => Promise<void>
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  session: null,
  loading: true,
  isAdmin: false,
  isAdminLoading: true,
  tier: null,
  tierLoading: true,
  signInWithGoogle: async () => {},
  signInWithEmail: async () => ({ error: null }),
  signOut: async (_redirectTo?: string) => {},
  updateProfile: async () => {},
})

export function useAuth() {
  return useContext(AuthContext)
}

export default function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [isAdmin, setIsAdmin] = useState(false)
  const [isAdminLoading, setIsAdminLoading] = useState(true)
  const [tier, setTier] = useState<string | null>(null)
  const [tierLoading, setTierLoading] = useState(true)
  const supabase = useRef<ReturnType<typeof createClient> | null>(null)
  try { supabase.current = createClient() } catch {}
  const checkedAdmin = useRef(false)
  const checkedTier = useRef(false)
  const prevUserIdRef = useRef<string | null>(null)
  // Which user id admin/tier have already been fetched for. Supabase re-emits
  // SIGNED_IN on every tab refocus for an already-valid session (GoTrueClient's
  // _recoverAndRefresh), not just on real logins — event name alone can't tell
  // a refocus apart from a login, so identity is the only reliable signal.
  const identityCheckedFor = useRef<string | null>(null)

  const router = useRouter()
  const pathname = usePathname()
  const [isGuest, setIsGuest] = useState(false)

  // Track guest bypass state using a cookie (flowr_guest=1) so middleware,
  // which runs server-side before any client JS, can see it too — a return
  // visit to /app with no ?guest=1 in the URL still needs to pass the
  // server-side auth gate in middleware.ts, which sessionStorage cannot do.
  useEffect(() => {
    if (typeof window !== 'undefined') {
      if (window.location.search.includes('guest=1') || readCookie('flowr_guest') === '1') {
        setIsGuest(true)
        writeCookie('flowr_guest', '1', 34560000)
      }
    }
  }, [])

  const checkAdmin = async (accessToken: string) => {
    if (checkedAdmin.current) return
    checkedAdmin.current = true
    setIsAdminLoading(true)
    try {
      const res = await fetch('/api/admin/verify', {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      const data = await res.json()
      setIsAdmin(data.isAdmin === true)
    } catch {
      setIsAdmin(false)
    } finally {
      setIsAdminLoading(false)
    }
  }

  // Mirrors checkAdmin. This drives the upsell gate only — the server enforces
  // tier independently on /api/ai/chat and /api/ai/user-brain, so a tampered
  // client gets a 403, not free AI.
  const checkTier = async (accessToken: string) => {
    if (checkedTier.current) return
    checkedTier.current = true
    setTierLoading(true)
    try {
      const res = await fetch('/api/usage', {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      const data = await res.json()
      setTier(data?.tier?.id ?? 'free')
    } catch {
      setTier('free')
    } finally {
      setTierLoading(false)
    }
  }

  useEffect(() => {
    const client = supabase.current
    if (!client) {
      setLoading(false)
      setIsAdminLoading(false)
      setTierLoading(false)
      return
    }

    // Wrap getSession in a promise race with a 1.5-second timeout to prevent blocking UI load
    const sessionPromise = client.auth.getSession()
    const timeoutPromise = new Promise<{ data: { session: null } }>((resolve) =>
      setTimeout(() => resolve({ data: { session: null } }), 1500)
    )

    Promise.race([sessionPromise, timeoutPromise])
      .then(({ data: { session: s } }) => {
        setSession(s)
        setUser(s?.user ?? null)
        setLoading(false)
        if (s?.access_token && s.user) {
          identityCheckedFor.current = s.user.id
          checkAdmin(s.access_token)
          checkTier(s.access_token)
        } else {
          setIsAdminLoading(false)
          setTierLoading(false)
        }
      })
      .catch(() => {
        setLoading(false)
        setIsAdminLoading(false)
        setTierLoading(false)
      })

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((_event, s) => {
      // If the auth user changed (different person signed in/out), purge stale
      // localStorage cache and reload to prevent the previous user's in-memory
      // Zustand state from leaking into the new user's session.
      const newUserId = s?.user?.id ?? null
      const prevUserId = prevUserIdRef.current
      prevUserIdRef.current = newUserId
      if (prevUserId && prevUserId !== newUserId && typeof window !== 'undefined') {
        try { localStorage.removeItem('flowr-storage') } catch {}
        window.location.reload()
      }

      setSession(s)
      setUser(s?.user ?? null)

      // Gate admin/tier re-checks on identity, not event name: Supabase
      // re-emits SIGNED_IN for an already-valid session on every tab refocus
      // (see identityCheckedFor's comment above), so event name alone can't
      // distinguish a refocus from a real login. Re-fetching on a refocus
      // reset tierLoading/isAdminLoading and briefly re-showed the loading
      // state — which callers render as the raw, ungated page — over content
      // that was already correctly gated, flickering the Pro gate open.
      if (!newUserId) {
        identityCheckedFor.current = null
        setIsAdmin(false)
        setIsAdminLoading(false)
        checkedAdmin.current = false
        setTier(null)
        setTierLoading(false)
        checkedTier.current = false
      } else if (identityCheckedFor.current !== newUserId && s?.access_token) {
        identityCheckedFor.current = newUserId
        checkedAdmin.current = false
        checkAdmin(s.access_token)
        checkedTier.current = false
        checkTier(s.access_token)
      }
    })

    return () => subscription.unsubscribe()
  }, [])

  // Poll desktop session endpoint inside Electron when not logged in
  useEffect(() => {
    const client = supabase.current
    if (!client || typeof window === 'undefined') return

    const isDesktop = !!(window as any).__FLOWR_DESKTOP__
    if (!isDesktop || user) return

    const intervalId = setInterval(async () => {
      try {
        const res = await fetch('/api/auth/desktop-session')
        const data = await res.json()
        if (data.session) {
          clearInterval(intervalId)
          await client.auth.setSession({
            access_token: data.session.access_token,
            refresh_token: data.session.refresh_token
          })
        }
      } catch (err) {
        console.error('Failed to poll desktop session:', err)
      }
    }, 1000)

    return () => clearInterval(intervalId)
  }, [user])

  const signInWithGoogle = async () => {
    const origin = typeof window !== 'undefined' ? window.location.origin : ''

    await supabase.current!.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: authCallbackUrl(origin),
        queryParams: {
          prompt: 'select_account',
        },
      },
    })
  }

  // Passwordless: Supabase emails a link that both creates the account (if the
  // address is new) and signs in. Link expires in 15 minutes.
  const signInWithEmail = async (email: string) => {
    const origin = typeof window !== 'undefined' ? window.location.origin : ''

    const { error } = await supabase.current!.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo: authCallbackUrl(origin),
      },
    })

    return { error: error?.message ?? null }
  }

  const updateProfile = async (data: { display_name?: string; avatar_url?: string }) => {
    const { data: updated, error } = await supabase.current!.auth.updateUser({
      data,
    })
    if (error) throw error
    if (updated?.user) setUser(updated.user)
  }

  const signOut = async (redirectTo: string = '/login') => {
    if (typeof window !== 'undefined') {
      clearCookie('flowr_guest')
      try { localStorage.removeItem('flowr-storage') } catch {}
    }
    setIsGuest(false)
    await supabase.current!.auth.signOut()
    setUser(null)
    setSession(null)
    setIsAdmin(false)
    setIsAdminLoading(false)
    setTier(null)
    setTierLoading(false)
    router.push(redirectTo)
  }

  const isProtectedPath = pathname === '/' || pathname?.startsWith('/app') || pathname?.startsWith('/admin') || pathname?.startsWith('/welcome')

  useEffect(() => {
    if (!loading && !user && !isGuest && isProtectedPath) {
      router.push('/login')
    }
  }, [loading, user, isGuest, isProtectedPath, router])

  // Instantly hide the app if they log out or are not authenticated on a protected path
  if (!loading && !user && !isGuest && isProtectedPath) {
    return <div className="h-screen w-screen bg-background" />
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        loading,
        isAdmin,
        isAdminLoading,
        tier,
        tierLoading,
        signInWithGoogle,
        signInWithEmail,
        signOut,
        updateProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}
