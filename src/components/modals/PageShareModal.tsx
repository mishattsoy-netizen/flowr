"use client";

import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Share2 } from 'lucide-react';
import { useStore } from '@/data/store';
import { Popup, PopupButton } from '@/components/ui/popup';

interface ShareStatus {
  configured: boolean;
  project: string;
  missing: string[];
}

/**
 * Share link dialog for interactive pages: publishes the page to Cloudflare Pages
 * (POST /api/vault/pages/:id/share) and shows its public URL. Re-publishing updates the
 * same URL.
 */
export function PageShareModal() {
  const { modal, closeModal } = useStore();
  const active = !!modal && modal.kind === 'pageShare';
  const entityId = active && modal.kind === 'pageShare' ? modal.entityId : '';
  const entityTitle = active && modal.kind === 'pageShare' ? modal.entityTitle : '';

  const [status, setStatus] = useState<ShareStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!active) return;
    let alive = true;
    setStatus(null);
    setStatusError(null);
    setError(null);
    setUrl(null);
    setCopied(false);
    fetch('/api/share/status')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`status ${r.status}`))))
      .then((j: ShareStatus) => {
        if (alive) setStatus(j);
      })
      .catch(() => {
        if (alive) setStatusError("Couldn't check sharing settings.");
      });
    return () => {
      alive = false;
    };
  }, [active, entityId]);

  const publish = useCallback(async () => {
    if (!entityId || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/vault/pages/${encodeURIComponent(entityId)}/share`, { method: 'POST' });
      const j = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !j.url) throw new Error(j.error || 'Publishing failed');
      setUrl(j.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [entityId, busy]);

  const copy = useCallback(async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard unavailable — the URL field is selectable */
    }
  }, [url]);

  if (!active) return null;

  const goToConnectors = () => {
    closeModal();
    const st = useStore.getState();
    st.setActiveEntityId('plugins');
    window.dispatchEvent(new CustomEvent('flowr:plugins-tab', { detail: 'connector' }));
  };

  let body: React.ReactNode = null;
  let actions: React.ReactNode = null;

  if (statusError) {
    body = <p className="text-[13px] text-[var(--tone-red)]">{statusError}</p>;
    actions = (
      <PopupButton variant="secondary" onClick={closeModal}>
        Close
      </PopupButton>
    );
  } else if (!status) {
    body = <p className="text-[13px] text-[var(--bone-60)]">Checking…</p>;
  } else if (!status.configured) {
    body = (
      <div className="rounded-[12px] border border-[var(--bone-10)] bg-[var(--bone-3)] px-3.5 py-3 text-[12.5px] leading-relaxed text-[var(--bone-70)]">
        Share links publish to Cloudflare Pages. Connect your Cloudflare account in Plugins → Connectors, then come
        back here.
        {status.missing.length ? (
          <span className="mt-2 block text-[11.5px] text-[var(--bone-60)]">Missing: {status.missing.join(', ')}</span>
        ) : null}
      </div>
    );
    actions = (
      <>
        <PopupButton variant="secondary" onClick={closeModal}>
          Cancel
        </PopupButton>
        <PopupButton variant="primary" onClick={goToConnectors}>
          Open Plugins
        </PopupButton>
      </>
    );
  } else if (url) {
    body = (
      <div>
        <div className="flex h-10 items-center gap-2 rounded-[10px] border border-[var(--bone-12)] bg-[var(--bone-6)] pl-3 pr-1.5">
          <input
            readOnly
            value={url}
            aria-label="Share link"
            onFocus={(e) => e.currentTarget.select()}
            className="min-w-0 flex-1 bg-transparent text-[13px] text-[var(--bone-100)] outline-none"
          />
        </div>
        <p className="mt-2.5 text-[12px] leading-relaxed text-[var(--bone-60)]">
          Anyone with this link can open the page in a browser — it isn't listed anywhere. Publishing again
          updates the same link.
        </p>
      </div>
    );
    actions = (
      <>
        <PopupButton variant="secondary" onClick={() => window.open(url ?? '', '_blank', 'noopener,noreferrer')}>
          <ExternalLink className="h-4 w-4" strokeWidth={2} />
          Open
        </PopupButton>
        <PopupButton variant="primary" onClick={() => void copy()} className={copied ? '!bg-[var(--tone-green)] !text-white' : undefined}>
          {copied ? <Check className="h-4 w-4" strokeWidth={2.2} /> : <Copy className="h-4 w-4" strokeWidth={2} />}
          {copied ? 'Copied' : 'Copy link'}
        </PopupButton>
      </>
    );
  } else {
    body = (
      <div>
        <p className="text-[12.5px] leading-relaxed text-[var(--bone-70)]">
          Publishes this page to <span className="font-medium text-[var(--bone-90)]">{status.project}.pages.dev</span> — one
          self-contained HTML file with its own local state. Anyone with the link can open it in a browser.
        </p>
        {error ? (
          <div className="mt-3 rounded-[10px] border border-[var(--tone-red-border)] bg-[var(--tone-red-soft)] px-3 py-2 text-[12.5px] text-[var(--tone-red)]">
            {error}
          </div>
        ) : null}
      </div>
    );
    actions = (
      <>
        <PopupButton variant="secondary" onClick={closeModal} disabled={busy}>
          Cancel
        </PopupButton>
        <PopupButton variant="primary" onClick={() => void publish()} disabled={busy}>
          {busy ? 'Publishing…' : 'Publish'}
        </PopupButton>
      </>
    );
  }

  return (
    <Popup
      icon={<Share2 strokeWidth={2} />}
      title="Share link"
      description={entityTitle ? `Public link for “${entityTitle}”.` : undefined}
      onClose={busy ? undefined : closeModal}
      dismissible={!busy}
      actions={actions}
    >
      {body}
    </Popup>
  );
}
