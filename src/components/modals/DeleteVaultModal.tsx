"use client";

import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { useStore } from "@/data/store";
import { Popup, PopupButton } from "@/components/ui/popup";
import { notifyVaultsChanged, vaultClient } from "@/data/vaultClient";

/**
 * Delete a vault folder. Requires typing the vault name AND ticking the acknowledgement:
 * the whole folder moves to the OS Recycle Bin / Trash (recoverable until the bin is emptied).
 */
export function DeleteVaultModal() {
  const { modal, closeModal } = useStore();
  const [typed, setTyped] = useState("");
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const active = !!modal && modal.kind === "deleteVaultConfirm";
  const path = active ? modal.path : "";
  const name = active ? modal.name : "";

  useEffect(() => {
    if (!active) return;
    setTyped("");
    setUnderstood(false);
    setBusy(false);
    setError(null);
  }, [active, path]);

  if (!active) return null;

  const isMatch = typed.trim() === name;
  const canDelete = isMatch && understood && !busy;

  const handleDelete = async () => {
    if (!canDelete) return;
    setBusy(true);
    setError(null);
    try {
      await vaultClient.deleteVault(path);
      notifyVaultsChanged();
      closeModal();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete the vault folder.");
      setBusy(false);
    }
  };

  return (
    <Popup
      tone="danger"
      icon={<Trash2 className="text-[#CC3925]" strokeWidth={1.75} />}
      title={`Delete vault “${name}”?`}
      description="The whole vault folder — notes, chats, tasks, memories and settings — is moved to your computer's Recycle Bin / Trash and removed from Flowr's vault list."
      onClose={busy ? () => {} : closeModal}
      width={480}
      actions={
        <>
          <PopupButton variant="secondary" onClick={closeModal} disabled={busy}>
            Cancel
          </PopupButton>
          <PopupButton variant="danger" onClick={() => void handleDelete()} disabled={!canDelete}>
            {busy ? "Deleting…" : "Delete vault"}
          </PopupButton>
        </>
      }
    >
      <div className="space-y-4">
        <label className="flex cursor-pointer items-start gap-2.5 text-[13px] leading-[1.5] text-[var(--bone-80)]">
          <input
            type="checkbox"
            checked={understood}
            onChange={(e) => setUnderstood(e.target.checked)}
            disabled={busy}
            className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--brand-blue)]"
          />
          <span>
            I understand this removes <span className="font-semibold text-[var(--bone-100)]">{name}</span> from Flowr&rsquo;s
            vault list and moves its entire folder to the Recycle Bin / Trash. It can be restored from the bin until the bin
            is emptied.
          </span>
        </label>
        <label className="block">
          <span className="mb-2 block text-[13px] text-[var(--bone-60)]">
            Type <span className="select-all font-semibold text-[var(--bone-100)]">{name}</span> to confirm
          </span>
          <input
            type="text"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder={name}
            onKeyDown={(e) => {
              if (e.key === "Enter") void handleDelete();
            }}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            disabled={busy}
            aria-label="Vault name"
            className="h-11 w-full rounded-[12px] border border-[var(--bone-15)] bg-[var(--bone-3)] px-3.5 text-[14px] text-[var(--bone-100)] outline-none transition-colors placeholder:text-[var(--bone-30)] focus:border-[var(--brand-blue)] focus:ring-1 focus:ring-[var(--brand-blue)]"
          />
        </label>
        {error ? <p role="alert" className="text-[13px] text-[#CC3925]">{error}</p> : null}
      </div>
    </Popup>
  );
}
