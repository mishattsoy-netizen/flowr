import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/utils/supabase/middleware'
import { SUPABASE_PROJECT_URL } from '@/lib/urls'
import { resolveUserTier } from '@/lib/tier'
import { isDesktop } from '@/lib/env'
import { shouldGateToGetTheApp } from '@/lib/platformGate'

export async function middleware(request: NextRequest) {
  const supabaseUrl = SUPABASE_PROJECT_URL
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!supabaseUrl || !supabaseKey) {
    return NextResponse.next()
  }

  const { supabase, supabaseResponse } = await createClient(request)

  const {
    data: { user },
  } = await supabase.auth.getUser()

  const isAdminPath = request.nextUrl.pathname.startsWith('/admin')
  const isLoginPath = request.nextUrl.pathname === '/login'
  const isGuestPath =
    request.nextUrl.searchParams.has('guest') ||
    request.cookies.get('flowr_guest')?.value === '1'
  const isRootOrApp = request.nextUrl.pathname === '/' || request.nextUrl.pathname === '/app' || request.nextUrl.pathname === '/welcome'
  const isAuthCallbackPath = request.nextUrl.pathname === '/auth/callback'

  if (!user && !isLoginPath && !isGuestPath && !isAuthCallbackPath) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    if (!isRootOrApp) {
      url.searchParams.set('redirect', request.nextUrl.pathname)
    }
    return NextResponse.redirect(url)
  }

  if (user && isLoginPath) {
    const url = request.nextUrl.clone()
    url.pathname = '/app'
    return NextResponse.redirect(url)
  }

  if (user && isRootOrApp && !isDesktop()) {
    const tierId = await resolveUserTier(supabase, user.id)
    if (shouldGateToGetTheApp({ hasUser: true, isDesktop: false, tierId })) {
      const url = request.nextUrl.clone()
      url.pathname = '/get-the-app'
      return NextResponse.redirect(url)
    }
  }

  // Fail CLOSED: without the service key we cannot verify admin status, so
  // deny rather than skip. Previously a missing key bypassed this check
  // entirely, which is the opposite of what a security gate should do.
  if (user && isAdminPath) {
    if (!serviceKey) {
      const url = request.nextUrl.clone()
      url.pathname = '/app'
      return NextResponse.redirect(url)
    }
    const { createClient: createAdminClient } = await import('@supabase/supabase-js')
    const adminClient = createAdminClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false },
    })
    const { data: adminData } = await adminClient
      .from('admins')
      .select('email')
      .eq('email', user.email)
      .single()

    if (!adminData) {
      const url = request.nextUrl.clone()
      url.pathname = '/app'
      return NextResponse.redirect(url)
    }
  }

  return supabaseResponse
}

export const config = {
  matcher: ['/admin/:path*', '/login', '/', '/app', '/welcome'],
}
