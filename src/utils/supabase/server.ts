import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { SUPABASE_PROJECT_URL } from '@/lib/urls'

export async function createClient() {
  const cookieStore = await cookies()

  const url = SUPABASE_PROJECT_URL;

  return createServerClient(
    url,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            )
          } catch {}
        },
      },
      cookieOptions: {
        name: 'sb-flowr-auth',
      },
    }
  )
}
