"use client";

import { useEffect, useState } from "react";
import { Check, Cloud, FolderSync, GitBranch, Monitor } from "lucide-react";
import { vaultClient } from "@/data/vaultClient";
import { Tooltip } from "@/components/layout/Tooltip";
import { SettingsButton, SettingsNote, SettingsPage, SettingsRow, SettingsSection } from "./kit";

/**
 * Settings → Machines: keep the same vault in sync across computers.
 * Nothing is wired yet — this page is the layout for Git sync and synced folders.
 */

export function MachinesPage() {
  const [vaultPath, setVaultPath] = useState<string | null>(null);

  useEffect(() => {
    vaultClient
      .bootstrap()
      .then((b) => setVaultPath(b.vault.path))
      .catch(() => setVaultPath(null));
  }, []);

  return (
    <SettingsPage
      title="Machines"
      lead="Keep one vault in sync across all your computers, so a note written on one shows up on the others."
      actions={
        <Tooltip content="Sync is coming in a later build" delay={200} position="bottom" ignoreSuppression>
          <span className="inline-flex">
            <SettingsButton variant="primary" disabled>
              Set up sync
            </SettingsButton>
          </span>
        </Tooltip>
      }
    >
      <SettingsSection label="Your computers">
        <div className="flex items-center gap-3 px-4 py-3.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-[var(--bone-6)] text-[var(--bone-90)]">
            <Monitor className="h-4 w-4" strokeWidth={1.75} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="text-[14px] leading-snug text-[var(--bone-100)]">This computer</span>
              <span className="inline-flex items-center gap-1 rounded-full border border-[var(--tone-green-border)] px-2 py-[2px] text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#22C55E]">
                <Check className="h-2.5 w-2.5" strokeWidth={2.5} />
                Active
              </span>
            </div>
            <div className="mt-0.5 break-all font-mono text-[11.5px] leading-[1.5] text-[var(--bone-60)]">{vaultPath ?? "…"}</div>
          </div>
        </div>
        <div className="flex items-center gap-3 px-4 py-4">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] border border-dashed border-[var(--bone-12)] text-[var(--bone-35)]">
            <Monitor className="h-4 w-4" strokeWidth={1.75} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[14px] leading-snug text-[var(--bone-90)]">No other computers yet</div>
            <div className="mt-0.5 text-[12.5px] leading-[1.5] text-[var(--bone-60)]">
              Once sync is set up, your other machines appear here with their last activity.
            </div>
          </div>
        </div>
      </SettingsSection>

      <div>
        <div className="mb-2 px-4 text-[15px] font-semibold text-[var(--bone-90)]">Sync methods</div>
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-[16px] border border-[var(--bone-10)] bg-[var(--bone-2)] p-4">
            <div className="flex items-start justify-between gap-2">
              <span className="flex h-9 w-9 items-center justify-center rounded-[8px] bg-[var(--bone-6)] text-[var(--bone-90)]">
                <GitBranch className="h-4 w-4" strokeWidth={1.75} />
              </span>
              <span className="rounded-full border border-[var(--bone-12)] px-2 py-[3px] text-[10.5px] font-medium uppercase tracking-[0.06em] text-[var(--bone-60)]">
                Recommended
              </span>
            </div>
            <div className="mt-3 text-[14px] leading-snug text-[var(--bone-100)]">Git repository</div>
            <p className="mt-1 text-[12.5px] leading-[1.55] text-[var(--bone-60)]">
              Version your vault with a private repo on GitHub, Codeberg or any remote. Every change is a commit you can undo.
            </p>
            <div className="mt-3 text-[11.5px] font-medium text-[var(--bone-35)]">Coming soon</div>
          </div>
          <div className="rounded-[16px] border border-[var(--bone-10)] bg-[var(--bone-2)] p-4">
            <div className="flex items-start justify-between gap-2">
              <span className="flex h-9 w-9 items-center justify-center rounded-[8px] bg-[var(--bone-6)] text-[var(--bone-90)]">
                <Cloud className="h-4 w-4" strokeWidth={1.75} />
              </span>
            </div>
            <div className="mt-3 text-[14px] leading-snug text-[var(--bone-100)]">Synced folder</div>
            <p className="mt-1 text-[12.5px] leading-[1.55] text-[var(--bone-60)]">
              Keep the vault inside iCloud Drive, Dropbox or OneDrive. Simple, but conflicts can happen when two computers edit at once.
            </p>
            <div className="mt-3 flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--bone-35)]">
              <FolderSync className="h-3 w-3" strokeWidth={1.75} />
              Coming soon
            </div>
          </div>
        </div>
      </div>

      <SettingsSection label="How it works">
        <SettingsRow
          title="The vault stays plain files"
          description="Sync only moves the same markdown, JSON and canvas files you already have on disk. No database, no lock-in."
        />
        <SettingsRow
          title="Works without Flowr running"
          description="Because sync is just Git or a synced folder, your files stay safe even when the app is closed."
        />
      </SettingsSection>

      <SettingsNote>Machine sync is not available in this build yet.</SettingsNote>
    </SettingsPage>
  );
}