'use client';

import { useEffect, useState } from 'react';
import type { AttachmentMeta, ModelCapabilities } from '@/lib/attachments/types';
import { localClient } from '@/data/localClient';
import { useChatStore } from '@/data/chatStore';

export async function uploadAttachment(file: File, temp: boolean): Promise<AttachmentMeta> {
  const form = new FormData();
  form.append('file', file, file.name || 'file');
  if (temp) form.append('temp', '1');
  const res = await fetch('/api/vault/attachments', { method: 'POST', body: form });
  const data = (await res.json().catch(() => null)) as { attachment?: AttachmentMeta; error?: string } | null;
  if (!res.ok || !data?.attachment) {
    throw new Error(data?.error || `Upload failed (${res.status})`);
  }
  return data.attachment;
}

const capsCache = new Map<string, { at: number; caps: ModelCapabilities }>();
const CAPS_TTL_MS = 5 * 60 * 1000;

export function clearModelCapabilitiesCache(): void {
  capsCache.clear();
}

export async function getModelCapabilitiesClient(provider: string, model: string): Promise<ModelCapabilities> {
  const key = `${provider}:${model}`;
  const now = Date.now();
  const hit = capsCache.get(key);
  if (hit && now - hit.at < CAPS_TTL_MS) return hit.caps;
  const res = await fetch(`/api/local/capabilities?provider=${encodeURIComponent(provider)}&model=${encodeURIComponent(model)}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`capabilities failed (${res.status})`);
  const caps = (await res.json()) as ModelCapabilities;
  capsCache.set(key, { at: Date.now(), caps });
  return caps;
}

const TEXT_ONLY = (provider: string, model: string): ModelCapabilities => ({
  provider,
  model,
  vision: false,
  video: false,
  pdf: false,
  maxImageCount: 0,
  maxImageBytes: 0,
  unknown: true,
});

/** Current model (per-chat selection, else flowr.yaml default) + its capability metadata. */
export function useModelCapability(): {
  provider: string | null;
  model: string | null;
  capability: ModelCapabilities | null;
  loading: boolean;
} {
  const selection = useChatStore((s) => s.modelSelection);
  const [defaults, setDefaults] = useState<{ provider: string; model: string } | null>(null);
  const [capability, setCapability] = useState<ModelCapabilities | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let live = true;
    void localClient
      .getConfig()
      .then((cfg) => {
        if (live) setDefaults({ provider: cfg.model.provider, model: cfg.model.model });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const provider = selection?.provider ?? defaults?.provider ?? null;
  const model = selection?.model ?? defaults?.model ?? null;

  useEffect(() => {
    if (!provider || !model) {
      setCapability(null);
      return;
    }
    let live = true;
    setLoading(true);
    void getModelCapabilitiesClient(provider, model)
      .then((caps) => {
        if (live) setCapability(caps);
      })
      .catch(() => {
        if (live) setCapability(TEXT_ONLY(provider, model));
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [provider, model]);

  return { provider, model, capability, loading };
}
