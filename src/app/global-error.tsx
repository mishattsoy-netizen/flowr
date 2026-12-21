'use client'

/** Last-resort boundary when the root layout itself fails (Slice 5d.5). */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, background: '#141413', color: '#e9e9e2', fontFamily: 'system-ui, sans-serif' }}>
        <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, padding: 32, textAlign: 'center' }}>
          <p style={{ fontSize: 18, fontWeight: 500 }}>Flowr could not start this window</p>
          <p style={{ maxWidth: 420, fontSize: 13, lineHeight: 1.5, opacity: 0.7 }}>
            Your vault files are safe on disk. Try reloading; if it keeps happening, open Settings → System → Diagnostics after restarting.
          </p>
          <p style={{ maxWidth: 420, fontSize: 11, opacity: 0.45 }}>{error.message}</p>
          <button
            type="button"
            onClick={reset}
            style={{ height: 36, borderRadius: 8, border: 0, padding: '0 16px', background: '#2A78D6', color: '#fff', fontSize: 13, fontWeight: 500, cursor: 'pointer' }}
          >
            Reload Flowr
          </button>
        </div>
      </body>
    </html>
  )
}
