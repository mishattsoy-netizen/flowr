"use client";

import { useState } from "react";
import { ExternalLink, RefreshCw } from "lucide-react";
import { APP_VERSION, REPO_URL } from "./catalog";
import { Select, SettingsButton, SettingsNote, SettingsPage, SettingsRow, SettingsSection, SettingsToggleRow } from "./kit";

/**
 * Settings → About: version, updates (UI only for now) and links to the repo.
 */

const LINKS: Array<{ title: string; description: string; href: string }> = [
  { title: "GitHub repository", description: "Source code, issues and releases.", href: REPO_URL },
  { title: "Report a bug", description: "Open a new issue on GitHub.", href: `${REPO_URL}/issues/new` },
  { title: "Documentation", description: "Vault format, architecture and the roadmap.", href: `${REPO_URL}/tree/main/docs` },
  { title: "Licence", description: "MIT — free to use, modify and share.", href: `${REPO_URL}/blob/main/LICENSE` },
];

export function AboutPage() {
  const [autoUpdate, setAutoUpdate] = useState(true);
  const [channel, setChannel] = useState("alpha");
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState(false);

  const check = () => {
    setChecking(true);
    setChecked(false);
    window.setTimeout(() => {
      setChecking(false);
      setChecked(true);
    }, 700);
  };

  return (
    <SettingsPage title="About" lead="Flowr Local — a calm, local-first workspace whose notes, tasks and canvases are plain files you own.">
      <div className="flex items-center gap-5 rounded-[16px] border border-[var(--bone-10)] bg-[var(--bone-2)] px-5 py-5">
        <div className="font-display text-[42px] leading-none tracking-[-0.02em] text-[var(--bone-100)]">flowr</div>
        <div className="min-w-0 flex-1 border-l border-[var(--bone-8)] pl-5">
          <div className="text-[14px] leading-snug text-[var(--bone-100)]">Flowr Local</div>
          <div className="mt-1 text-[12.5px] leading-none text-[var(--bone-60)]">
            Version {APP_VERSION} · MIT licence
          </div>
          <div className="mt-2 text-[12px] leading-[1.5] text-[var(--bone-35)]">Early alpha — built in public.</div>
        </div>
      </div>

      <SettingsSection label="Updates">
        <SettingsRow
          title="Check for updates"
          description={
            checking
              ? "Checking…"
              : checked
                ? `You're up to date on ${APP_VERSION}.`
                : "See if a newer build is available."
          }
          control={
            <SettingsButton variant="secondary" disabled={checking} onClick={check}>
              <RefreshCw className={`h-3.5 w-3.5 ${checking ? "animate-spin" : ""}`} strokeWidth={2} />
              {checking ? "Checking…" : "Check now"}
            </SettingsButton>
          }
        />
        <SettingsToggleRow
          title="Install updates automatically"
          description="Download new versions in the background and apply them on restart."
          checked={autoUpdate}
          onChange={setAutoUpdate}
        />
        <SettingsRow
          title="Update channel"
          description="Alpha gets features first; Stable only gets tested releases."
          control={
            <Select
              ariaLabel="Update channel"
              value={channel}
              onChange={setChannel}
              options={[
                { value: "stable", label: "Stable" },
                { value: "beta", label: "Beta" },
                { value: "alpha", label: "Alpha" },
              ]}
              className="w-[130px]"
            />
          }
        />
      </SettingsSection>

      <SettingsSection label="Links">
        {LINKS.map((l) => (
          <a
            key={l.title}
            href={l.href}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-between gap-6 px-4 py-3.5 transition-colors duration-150 ease-out hover:bg-[var(--bone-3)] focus-visible:bg-[var(--bone-3)] focus-visible:outline-none"
          >
            <div className="min-w-0 flex-1">
              <div className="text-[14px] leading-snug text-[var(--bone-100)]">{l.title}</div>
              <div className="mt-0.5 text-[12.5px] leading-[1.5] text-[var(--bone-60)]">{l.description}</div>
            </div>
            <ExternalLink className="h-4 w-4 shrink-0 text-[var(--bone-35)]" strokeWidth={1.75} />
          </a>
        ))}
      </SettingsSection>

      <SettingsNote>Built with Next.js, Electron and Excalidraw. © 2026 Misha Tsoi.</SettingsNote>
    </SettingsPage>
  );
}
