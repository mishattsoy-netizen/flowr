import { createBrowserClient } from '@supabase/ssr'
import { SUPABASE_PROJECT_URL, SUPABASE_REALTIME_URL } from '@/lib/urls'

const ProxyWebSocket = (typeof window !== 'undefined' && window.WebSocket
  ? class extends WebSocket {
      constructor(url: string | URL, protocols?: string | string[]) {
        const realUrl = url.toString().replace(
          /^(ws|wss):\/\/[^\/]+/,
          SUPABASE_REALTIME_URL
        );
        super(realUrl, protocols);
      }
    }
  : undefined) as any;

export function createClient() {
  const isServer = typeof window === 'undefined';
  const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  let url = rawUrl;
  if (isServer) {
    url = SUPABASE_PROJECT_URL;
  } else {
    try {
      const parsed = new URL(rawUrl);
      url = `${window.location.origin}${parsed.pathname === '/' ? '' : parsed.pathname}`;
    } catch {
      url = `${window.location.origin}`;
    }
  }

  return createBrowserClient(
    url,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      realtime: {
        transport: ProxyWebSocket,
      },
      cookieOptions: {
        name: 'sb-flowr-auth',
      },
    }
  )
}
