// src/components/StoragePersistRequester.tsx
'use client';

import { useEffect } from 'react';

// Requests the browser's "persistent" storage tier so IndexedDB content
// (guest or authenticated) is less likely to be evicted under disk
// pressure. Best-effort: the browser may still say no, and Safari ignores
// this entirely — this only reduces eviction risk, it doesn't guarantee
// durability.
export default function StoragePersistRequester() {
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) return;
    navigator.storage.persist().catch(() => {});
  }, []);

  return null;
}
