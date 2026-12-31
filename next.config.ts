import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    optimizePackageImports: ['lucide-react', 'gsap'],
  },
  output: 'standalone',
  serverExternalPackages: ['pdfjs-dist', '@napi-rs/canvas'],
  // The desktop dev mode (PORT=3200 npx electron electron/main.js) loads the
  // dev server at http://127.0.0.1:<port>. Next 16 blocks /_next/* dev
  // resources from origins it doesn't know, which left the Electron window on
  // a black screen (chunks 403). Allow the loopback hosts explicitly.
  // Also allow the tailnet hosts so the MacBook (and other tailnet devices) can load the
  // dev server at http://blackout.tailc9aa0d.ts.net:3000 without the JS chunks returning 403.
  allowedDevOrigins: ['127.0.0.1', 'localhost', 'blackout.tailc9aa0d.ts.net', '*.tailc9aa0d.ts.net', '100.102.199.10'],
  // Next 16 appends an "agent rules" block to CLAUDE.md on every `next dev` start,
  // which would leave the working tree dirty. Our rules live in AGENTS.md.
  agentRules: false,
  async headers() {
    return [
      {
        source: '/manifest.webmanifest',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=3600' },
          { key: 'Content-Type', value: 'application/manifest+json' },
        ],
      },
    ];
  },
};

export default nextConfig;
