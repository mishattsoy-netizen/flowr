import { KNOWN_KEY_NAMES, maskKey, readEnv } from '@/lib/vault/env';

/** `.flowr/.env` secrets the Providers UI manages (MCP_TOKEN is internal, never listed). */
export type ProviderKeyName = Exclude<(typeof KNOWN_KEY_NAMES)[number], 'MCP_TOKEN'>;
export const PROVIDER_KEY_NAMES = KNOWN_KEY_NAMES.filter((n): n is ProviderKeyName => n !== 'MCP_TOKEN');
export const PROVIDER_KEY_SET: ReadonlySet<string> = new Set(PROVIDER_KEY_NAMES);

export interface KeyState {
  configured: boolean;
  /** Last 4 characters only — the API never returns or exposes raw key values. */
  last4: string | null;
}

/** Masked state of every provider key; safe to send to the browser. */
export function readKeyStates(vaultDir: string): Record<ProviderKeyName, KeyState> {
  const env = readEnv(vaultDir);
  const out = {} as Record<ProviderKeyName, KeyState>;
  for (const name of PROVIDER_KEY_NAMES) {
    const value = env[name];
    out[name] = value ? { configured: true, last4: maskKey(value).last4 || null } : { configured: false, last4: null };
  }
  return out;
}
