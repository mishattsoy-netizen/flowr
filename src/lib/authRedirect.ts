// Where Supabase should send the user back to after authenticating.
//
// The packaged desktop app serves its UI from a random 127.0.0.1 port, so an
// http callback URL cannot be registered ahead of time — it deep-links back
// through the flowr:// protocol handler instead. The dev server also runs on
// localhost but is a normal web context, so it must NOT be treated as desktop.

export function isDesktopOrigin(origin: string): boolean {
  return origin.includes('127.0.0.1')
}

export function authCallbackUrl(origin: string): string {
  if (isDesktopOrigin(origin)) return 'flowr://auth/callback'
  return `${origin.replace(/\/$/, '')}/auth/callback`
}
