'use client'

import { useAuth } from '@/components/AuthProvider'
import { useState } from 'react'
import { LogOut } from 'lucide-react'

export default function SignOutDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { signOut } = useAuth()
  const [busy, setBusy] = useState(false)

  if (!open) return null

  const confirm = async () => {
    setBusy(true)
    await signOut()
    window.location.href = '/login?signedOut=true'
  }

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-overlay backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-[var(--sys-color)] border border-[var(--bone-10)] rounded-[var(--radius-big)] w-full max-w-[380px] mx-4 p-6 shadow-2xl"
      >
        <div className="flex items-center gap-3 mb-4">
          <div className="w-11 h-11 rounded-full bg-[var(--bone-10)] border border-[var(--bone-15)] flex items-center justify-center flex-shrink-0">
            <LogOut strokeWidth={1.8} className="w-[19px] h-[19px] text-[var(--bone-90)]" />
          </div>
          <h2 className="font-display font-normal text-[22px] leading-tight text-[var(--bone-100)]">
            Sign out of Flowr?
          </h2>
        </div>
        <p className="text-sm leading-relaxed text-[var(--bone-60)]">
          You&apos;ll need to sign in again to reach your synced workspace.
        </p>
        <div className="flex gap-2.5 mt-6">
          <button
            onClick={onClose}
            disabled={busy}
            className="flex-1 py-2.5 rounded-[var(--radius-regular)] bg-[var(--bone-6)] border border-[var(--bone-15)] text-sm font-semibold text-[var(--bone-100)] hover:bg-[var(--bone-12)] transition-colors disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            onClick={confirm}
            disabled={busy}
            className="flex-1 py-2.5 rounded-[var(--radius-regular)] bg-danger text-white text-sm font-semibold transition-all hover:brightness-110 disabled:opacity-50"
            style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.15), 0 2px 8px rgba(0,0,0,0.25)' }}
          >
            {busy ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      </div>
    </div>
  )
}
