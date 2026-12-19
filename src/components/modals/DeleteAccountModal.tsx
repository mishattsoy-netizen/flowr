// src/components/modals/DeleteAccountModal.tsx
"use client";

import { useState } from 'react';
import { AlertTriangle, Trash2, Check } from 'lucide-react';
import { useStore } from '@/data/store';
import { useAuth } from '@/components/AuthProvider';
import { isDesktop } from '@/lib/env';
import { wipeDesktopDatabase } from '@/lib/accountDeletion';

export function DeleteAccountModal() {
  const { modal, closeModal } = useStore();
  const { user, signOut } = useAuth();
  const [inputValue, setInputValue] = useState('');
  const [wipeLocal, setWipeLocal] = useState(true);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!modal || modal.kind !== 'deleteAccountConfirm') return null;

  const email = user?.email ?? '';
  const isMatch = inputValue === email;

  const handleDelete = async () => {
    if (!isMatch) return;
    setIsDeleting(true);
    setError(null);
    try {
      const { supabase } = await import('@/lib/supabase');
      const { data: { session } } = await supabase!.auth.getSession();
      const token = session?.access_token;
      if (!token) throw new Error('No active session');

      const res = await fetch('/api/account/delete', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Deletion failed');

      if (wipeLocal) {
        try { localStorage.removeItem('flowr-storage'); } catch {}
        if (isDesktop() && (window as any).flowrDB) {
          await wipeDesktopDatabase((window as any).flowrDB);
        }
      }

      await signOut('/account-deleted');
    } catch (e: any) {
      setError(e?.message || 'Something went wrong. Please try again.');
      setIsDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-overlay backdrop-blur-sm" onClick={closeModal}>
      <div
        className="bg-[var(--sys-color)] border border-[var(--bone-10)] rounded-[var(--radius-big)] p-6 w-[420px] shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 mb-4">
          <div className="w-11 h-11 rounded-full bg-danger/10 border border-danger/30 flex items-center justify-center flex-shrink-0">
            <AlertTriangle strokeWidth={1.8} className="w-[19px] h-[19px] text-danger" />
          </div>
          <h2 className="font-display font-normal text-[22px] leading-tight text-[var(--bone-100)]">Delete Account</h2>
        </div>

        <p className="text-sm leading-relaxed text-[var(--bone-60)]">
          This permanently deletes your account and all its cloud data — notes, tasks, canvases, chat history, and settings.
        </p>
        <p className="text-sm font-semibold text-[var(--bone-100)] mt-2">This action cannot be undone.</p>

        <div className="mt-5">
          <label className="block text-xs text-[var(--bone-60)] mb-1.5">
            Type <span className="text-[var(--bone-100)] font-semibold select-all">{email}</span> to confirm
          </label>
          <input
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            className="w-full h-10 px-3.5 bg-[var(--app-background)] border border-[var(--bone-15)] rounded-[var(--radius-regular)] text-sm text-[var(--bone-100)] hover:border-[var(--bone-30)] focus:outline-none focus:border-[var(--brand-blue)] transition-colors"
            placeholder={email}
            autoFocus
          />
        </div>

        <div
          onClick={() => setWipeLocal(v => !v)}
          className="flex items-center gap-3 mt-4 cursor-pointer select-none"
        >
          <div className={`w-[18px] h-[18px] rounded-[4px] border flex items-center justify-center flex-shrink-0 transition-colors duration-200 ease-in-out ${wipeLocal ? 'bg-[var(--brand-blue)] border-transparent' : 'bg-[var(--bone-6)] border-[var(--bone-30)] hover:border-[var(--bone-70)] hover:bg-[var(--app-dark)]'}`}>
            {wipeLocal && <Check strokeWidth={3} className="w-[12px] h-[12px] text-white" />}
          </div>
          <span className="text-sm leading-[1.35] text-[var(--bone-70)]">Also delete local data on this device</span>
        </div>

        {error && (
          <p className="text-sm text-danger mt-4">{error}</p>
        )}

        <div className="flex justify-end gap-2.5 mt-6">
          <button
            onClick={closeModal}
            disabled={isDeleting}
            className="px-5 py-2.5 rounded-[var(--radius-regular)] bg-[var(--bone-6)] border border-[var(--bone-15)] text-sm font-semibold text-[var(--bone-100)] hover:bg-[var(--bone-12)] transition-colors disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            onClick={handleDelete}
            disabled={!isMatch || isDeleting}
            className="px-5 py-2.5 rounded-[var(--radius-regular)] bg-danger text-white text-sm font-semibold flex items-center gap-2 transition-all hover:brightness-110 disabled:opacity-50 disabled:cursor-not-allowed"
            style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.15), 0 2px 8px rgba(0,0,0,0.25)' }}
          >
            {isDeleting ? (
              <>Deleting...</>
            ) : (
              <>
                <Trash2 strokeWidth={2} className="w-3.5 h-3.5" />
                Delete Account
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
