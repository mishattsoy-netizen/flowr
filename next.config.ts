import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    optimizePackageImports: ['lucide-react', 'gsap'],
  },
  output: 'standalone',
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
