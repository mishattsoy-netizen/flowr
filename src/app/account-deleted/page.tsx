// src/app/account-deleted/page.tsx
'use client'

import Link from 'next/link'

export default function AccountDeletedPage() {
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
          Your account has been deleted
        </h1>
        <p className="mt-4" style={{ fontSize: 15.5, lineHeight: 1.6, color: 'rgba(233,233,226,0.55)' }}>
          Your account and all its cloud data — notes, tasks, canvases, chat history, and settings — have been
          permanently removed. This cannot be undone or recovered.
        </p>

        <Link
          href="/login"
          className="mt-8 flex items-center justify-center w-full hover:opacity-90 transition-opacity"
          style={{
            background: '#2A78D6',
            color: '#fff',
            borderRadius: 10,
            padding: '13px 0',
            fontSize: 14.5,
            fontWeight: 600,
            boxShadow: '0 1px 0 rgba(255,255,255,0.18) inset',
          }}
        >
          Back to sign in
        </Link>
      </div>
    </div>
  )
}
