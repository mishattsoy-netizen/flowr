// src/app/get-the-app/page.tsx
'use client'

import { useAuth } from '@/components/AuthProvider'

const DOWNLOAD_URL = 'https://flowr.website/download'
const PRICING_URL = 'https://flowr.website/pricing'

export default function GetTheAppPage() {
  const { signOut } = useAuth()

  return (
    <div
      className="relative min-h-screen flex flex-col items-center justify-center overflow-hidden px-6"
      style={{ background: '#141413', color: '#eeeee8', letterSpacing: '0.04em', fontFamily: 'var(--font-sans)' }}
    >
      <div className="w-full max-w-[480px] flex flex-col items-center text-center">
        <img
          src="/Main brand icons/Logo-header.svg"
          alt="Flowr"
          draggable={false}
          className="select-none mb-10"
          style={{ height: 38, width: 'auto' }}
        />

        <h1
          className="m-0"
          style={{ fontFamily: 'var(--font-display)', letterSpacing: '-0.02em', fontWeight: 400, fontSize: 38, lineHeight: 1.1 }}
        >
          Flowr Free is a desktop app
        </h1>
        <p className="mt-4" style={{ fontSize: 15.5, lineHeight: 1.6, color: 'rgba(233,233,226,0.55)' }}>
          Your notes stay on your device, in a real local database — not browser storage.
          Download the app to keep using your free account, or upgrade to Pro for cloud
          sync and access from any browser.
        </p>

        <div
          className="mt-8 w-full flex flex-col"
          style={{ gap: 12 }}
        >
          <a
            href={DOWNLOAD_URL}
            className="flex items-center justify-center w-full hover:opacity-90 transition-opacity"
            style={{
              gap: 8,
              background: '#232322',
              border: '1px solid rgba(233,233,226,0.10)',
              borderRadius: 10,
              padding: '13px 0',
              fontSize: 14.5,
              fontWeight: 500,
              color: '#eeeee8',
            }}
          >
            Download Flowr
          </a>

          <a
            href={PRICING_URL}
            target="_blank"
            rel="noopener noreferrer"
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
            }}
          >
            Upgrade to Pro
          </a>
        </div>

        <button
          onClick={() => signOut()}
          className="mt-8"
          style={{ fontSize: 12.5, color: 'rgba(233,233,226,0.4)', textDecoration: 'underline', textUnderlineOffset: 2 }}
        >
          Sign out and use a different account
        </button>
      </div>
    </div>
  )
}
