"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, ChevronDown, FolderInput, FolderOpen, FolderPlus, Plus } from "lucide-react";
import { useStore } from "@/data/store";
import { notifyVaultsChanged, vaultClient } from "@/data/vaultClient";
import { Popup, PopupButton } from "@/components/ui/popup";
import { cn } from "@/lib/utils";

/**
 * Two vault dialogs built on the shared Flowr Popup:
 *  - `addVault`  → browse to an existing Flowr vault folder and add it to the vault list;
 *  - `newVault`  → create a brand-new vault in a new/empty folder and open it.
 * A folder that is not a usable Flowr vault is never added: the dialog switches
 * to an explanation popup saying why.
 */

interface PickFolderResult {
  canceled: boolean;
  path: string | null;
}
type PickFolderFn = (opts?: { title?: string; defaultPath?: string }) => Promise<PickFolderResult>;

function getPickFolder(): PickFolderFn | undefined {
  if (typeof window === "undefined") return undefined;
  const desk = (window as unknown as { flowrDesktop?: { pickFolder?: PickFolderFn } }).flowrDesktop;
  return typeof desk?.pickFolder === "function" ? desk.pickFolder.bind(desk) : undefined;
}

function errorText(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/failed to fetch|networkerror|load failed/i.test(msg)) return "Couldn't reach Flowr's local server. Make sure the app is still running, then try again.";
  return msg || "Something went wrong.";
}

export function VaultDialog() {
  const modal = useStore((s) => s.modal);
  const closeModal = useStore((s) => s.closeModal);
  const openModal = useStore((s) => s.openModal);

  const mode: "add" | "new" | null = modal?.kind === "addVault" ? "add" : modal?.kind === "newVault" ? "new" : null;
  const fromSettings = (modal?.kind === "addVault" || modal?.kind === "newVault") && modal.fromSettings === true;

  const [pathValue, setPathValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [hasPicker, setHasPicker] = useState(false);
  const [rejection, setRejection] = useState<string | null>(null);

  useEffect(() => {
    if (!mode) return;
    setHasPicker(Boolean(getPickFolder()));
    setPathValue("");
    setRejection(null);
    setBusy(false);
  }, [mode]);

  if (!mode) return null;

  const close = () => {
    if (fromSettings) openModal({ kind: "settings", tab: "system" });
    else closeModal();
  };

  const browse = async () => {
    const pick = getPickFolder();
    if (!pick) return;
    try {
      const res = await pick({
        title: mode === "add" ? "Choose a Flowr vault folder" : "Choose a folder for the new vault",
        defaultPath: pathValue.trim() || undefined,
      });
      if (!res.canceled && res.path) setPathValue(res.path);
    } catch {
      /* dialog cancelled — keep the typed path */
    }
  };

  const submit = async () => {
    const wanted = pathValue.trim();
    if (!wanted || busy) return;
    setBusy(true);
    setRejection(null);
    try {
      if (mode === "add") {
        await vaultClient.addVault(wanted);
        notifyVaultsChanged();
        close();
      } else {
        await vaultClient.createVault(wanted);
        // The new vault is active now — reload into it.
        window.location.reload();
      }
    } catch (err) {
      setRejection(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  // ── Rejected folder: explain why and do not add it ────────────────────────
  if (rejection) {
    return (
      <Popup
        icon={<AlertTriangle className="text-[#913021]" strokeWidth={1.75} />}
      iconTone="danger"
        title={mode === "add" ? "Can’t add this folder" : "Can’t create a vault here"}
        description={rejection}
        onClose={close}
        width={440}
        actions={
          <>
            <PopupButton variant="secondary" onClick={close}>
              Close
            </PopupButton>
            <PopupButton variant="primary" onClick={() => setRejection(null)}>
              Try another folder
            </PopupButton>
          </>
        }
      />
    );
  }

  const isAdd = mode === "add";

  return (
    <Popup
      icon={isAdd ? <FolderInput strokeWidth={1.75} /> : <FolderPlus strokeWidth={1.75} />}
      title={isAdd ? "Add existing vault" : "New vault"}
      description={
        isAdd
          ? "Pick a Flowr vault folder that already exists on this computer. Flowr only remembers where it is — nothing is copied or moved."
          : "Create a separate Flowr vault folder with its own notes, tasks, chats and settings. Pick an empty folder or a new one — Flowr sets it up for you."
      }
      onClose={close}
      width={470}
      actions={
        <>
          <PopupButton variant="secondary" onClick={close} disabled={busy}>
            Cancel
          </PopupButton>
          <PopupButton variant="primary" onClick={() => void submit()} disabled={busy || !pathValue.trim()}>
            {busy ? (isAdd ? "Adding…" : "Creating…") : (
              <>
                {isAdd ? "Add vault" : "Create vault"}
                <Plus className="h-4 w-4" strokeWidth={2} />
              </>
            )}
          </PopupButton>
        </>
      }
    >
      <div className="relative">
        <FolderOpen
          className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--bone-60)]"
          strokeWidth={1.75}
        />
        <input
          value={pathValue}
          onChange={(e) => setPathValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void submit();
          }}
          onClick={hasPicker ? () => void browse() : undefined}
          readOnly={hasPicker}
          title={hasPicker ? "Click to choose a folder" : undefined}
          spellCheck={false}
          autoComplete="off"
          autoFocus={!hasPicker}
          placeholder={hasPicker ? "Click to choose a folder…" : isAdd ? "C:\\Users\\you\\Flowr" : "C:\\Users\\you\\Flowr 2"}
          aria-label={isAdd ? "Existing vault folder" : "New vault folder"}
          className={cn(
            "h-12 w-full rounded-[14px] border border-[var(--bone-15)] bg-[var(--bone-3)] pl-10 font-mono text-[13px] text-[var(--bone-100)] outline-none transition-colors placeholder:text-[var(--bone-30)] focus:border-[var(--brand-blue)] focus:ring-1 focus:ring-[var(--brand-blue)]",
            hasPicker ? "cursor-pointer pr-10 hover:border-[var(--bone-30)]" : "pr-3.5",
          )}
        />
        {hasPicker ? (
          <ChevronDown
            className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--bone-60)]"
            strokeWidth={1.75}
          />
        ) : null}
      </div>
      <p className="mt-3 text-[12.5px] leading-relaxed text-[var(--bone-60)]">
        {hasPicker
          ? "Click the path to pick a folder in Explorer."
          : isAdd
            ? "Paste the full path to a Flowr vault folder (it contains flowr.yaml)."
            : "Paste the full path of a folder that doesn’t exist yet, or an empty one."}
      </p>
    </Popup>
  );
}
