import type { NextConfig } from "next";

const SUPABASE_PROJECT_URL =
  process.env.NEXT_PUBLIC_SUPABASE_PROJECT_URL ||
  'https://qmufalwubepttjxehvit.supabase.co';

const nextConfig: NextConfig = {
  experimental: {
    optimizePackageImports: ['lucide-react', 'gsap'],
  },
  output: 'standalone',
  // Next 16 appends an "agent rules" block to CLAUDE.md on every `next dev` start, which leaves
  // the working tree permanently dirty. This project's agent rules live in .agents/ instead.
  agentRules: false,
  async headers() {
    return [
      {
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
        ],
      },
      {
        source: '/manifest.webmanifest',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=3600' },
          { key: 'Content-Type', value: 'application/manifest+json' },
        ],
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: '/auth/v1/:path*',
        destination: `${SUPABASE_PROJECT_URL}/auth/v1/:path*`,
      },
      {
        source: '/rest/v1/:path*',
        destination: `${SUPABASE_PROJECT_URL}/rest/v1/:path*`,
      },
      {
        source: '/storage/v1/:path*',
        destination: `${SUPABASE_PROJECT_URL}/storage/v1/:path*`,
      },
    ];
  },
};

export default nextConfig; // force turbopack cache clear 2026-08-05T04:39
