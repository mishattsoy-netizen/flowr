import { createClient } from '@supabase/supabase-js';
import { createBrowserClient } from '@supabase/ssr';
import { SUPABASE_PROJECT_URL, SUPABASE_REALTIME_URL, APP_URL } from './urls';

const isServer = typeof window === 'undefined';
const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

const hostOf = (u: string): string => {
  try {
    return new URL(u).hostname;
  } catch {
    return '';
  }
};

const getSupabaseUrl = () => {
  if (!rawUrl) return '';
  const rawHost = hostOf(rawUrl);
  const appHost = hostOf(APP_URL);
  const pointsAtThisApp =
    rawHost === appHost || rawHost === 'localhost' || rawHost === '127.0.0.1';

  if (isServer) {
    if (rawHost === 'localhost' && process.env.PORT) {
      return `http://127.0.0.1:${process.env.PORT}`;
    }
    return pointsAtThisApp ? SUPABASE_PROJECT_URL : rawUrl;
  }
  // Client-side: dynamically match active browser origin to bypass CORS preflight redirect blocks
  // and support random Electron ports.
  if (pointsAtThisApp) {
    try {
      const parsed = new URL(rawUrl);
      return `${window.location.origin}${parsed.pathname}`;
    } catch {
      return `${window.location.origin}`;
    }
  }
  return rawUrl;
};
export const supabaseUrl = getSupabaseUrl();
export const supabaseAnonKey = key;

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

export const supabase = supabaseUrl && supabaseAnonKey 
  ? createBrowserClient(supabaseUrl, supabaseAnonKey, {
      realtime: {
        transport: ProxyWebSocket,
      },
      cookieOptions: {
        name: 'sb-flowr-auth',
      },
    })
  : (null as any);

export const isSupabaseEnabled = !!(supabaseUrl && supabaseAnonKey);

// Admin client must use the REAL Supabase URL, not the proxied localhost URL,
// so storage uploads go directly to Supabase instead of through Next.js rewrites
export const supabaseAdmin = supabaseUrl && process.env.SUPABASE_SERVICE_ROLE_KEY
  ? createClient(SUPABASE_PROJECT_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
  : (null as any);
