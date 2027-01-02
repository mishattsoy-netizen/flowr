"use client";

import { useEffect, useState } from "react";
import { localClient } from "@/data/localClient";
import { SettingsButton, SettingsNote, SettingsRow, SettingsSection, TextInput } from "./kit";

type ShareKey = "CLOUDFLARE_ACCOUNT_ID" | "CLOUDFLARE_API_TOKEN" | "CLOUDFLARE_PAGES_PROJECT";

const FIELDS: Array<{
  key: ShareKey;
  title: string;
  description: string;
  placeholder: string;
  type?: string;
}> = [
  {
    key: "CLOUDFLARE_ACCOUNT_ID",
    title: "Cloudflare account ID",
    description: "Cloudflare dashboard → Workers & Pages → your account ID is in the right-hand sidebar.",
    placeholder: "Account ID",
  },
  {
    key: "CLOUDFLARE_API_TOKEN",
    title: "Cloudflare API token",
    description: "Create a Custom Token with Account · Cloudflare Pages · Edit.",
    placeholder: "API token",
    type: "password",
  },
  {
    key: "CLOUDFLARE_PAGES_PROJECT",
    title: "Pages project",
    description: "Created automatically on the first publish if it doesn't exist yet.",
    placeholder: "flowr-share",
  },
];

type KeyStates = Partial<Record<ShareKey, { configured: boolean; last4: string | null }>>;

/**
 * Settings → System → Share links: Cloudflare Pages credentials for publishing an
 * interactive page as a public URL (page menu → Share link…). Values live in
 * `.flowr/.env` next to the other keys; only the last 4 characters come back here.
 */
export function ShareLinksSection() {
  const [states, setStates] = useState<KeyStates>({});
  const [drafts, setDrafts] = useState<Partial<Record<ShareKey, string>>>({});
  const [busy, setBusy] = useState<ShareKey | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    localClient
      .getConfig({ base: true })
      .then((cfg) => {
        if (alive) setStates((cfg.keys ?? {}) as KeyStates);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const save = async (key: ShareKey) => {
    const value = (drafts[key] ?? "").trim();
    if (!value || busy) return;
    setBusy(key);
    setError(null);
    try {
      const res = await localClient.saveKeys({ setKeys: { [key]: value } });
      setStates((res.keys ?? {}) as KeyStates);
      setDrafts((d) => ({ ...d, [key]: "" }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <SettingsSection
      label="Share links"
      description="Publish interactive pages as public links on Cloudflare Pages (page menu → Share link…)."
    >
      {FIELDS.map((f) => {
        const st = states[f.key];
        return (
          <SettingsRow
            key={f.key}
            title={f.title}
            description={
              st?.configured && st.last4 ? `${f.description} Saved ····${st.last4}` : f.description
            }
            control={
              <div className="flex items-center gap-2">
                <TextInput
                  type={f.type ?? "text"}
                  value={drafts[f.key] ?? ""}
                  onChange={(e) => setDrafts((d) => ({ ...d, [f.key]: e.target.value }))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void save(f.key);
                  }}
                  placeholder={f.placeholder}
                  className="w-[260px]"
                  aria-label={f.title}
                />
                <SettingsButton disabled={!drafts[f.key]?.trim() || busy === f.key} onClick={() => void save(f.key)}>
                  {busy === f.key ? "Saving…" : "Save"}
                </SettingsButton>
              </div>
            }
          />
        );
      })}
      {error ? <SettingsNote>{error}</SettingsNote> : null}
      <SettingsNote>
        Create the token at{" "}
        <a
          href="https://dash.cloudflare.com/?to=/:account/api-tokens"
          target="_blank"
          rel="noopener noreferrer"
          className="text-[var(--bone-70)] underline underline-offset-2 hover:text-[var(--bone-100)]"
        >
          Cloudflare → Account API tokens
        </a>
        . Published pages are only reachable by their link (no listing, noindex).
      </SettingsNote>
    </SettingsSection>
  );
}
