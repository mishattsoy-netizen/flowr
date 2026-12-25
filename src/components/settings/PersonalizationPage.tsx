"use client";

import { useEffect, useRef, useState } from "react";
import { LibraryBig, RotateCcw } from "lucide-react";
import { useStore } from "@/data/store";
import { localClient, peekLocalConfigCache } from "@/data/localClient";
import {
  SettingsButton,
  SettingsPage,
  SettingsRow,
  SettingsSection,
  Textarea,
} from "./kit";

/**
 * Settings → Personalization: user-authored instructions the AI always follows.
 * These are saved in flowr.yaml and sent in the stable system-prompt prefix.
 * Memory learning controls live on the Memory page.
 */

function Field({
  id,
  label,
  description,
  value,
  onChange,
  placeholder,
  hint,
}: {
  id: string;
  label: string;
  description: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  hint?: string;
}) {
  return (
    <div className="px-4 py-3.5">
      <label htmlFor={id} className="block text-[14px] font-medium leading-snug text-[var(--bone-100)]">
        {label}
      </label>
      <p className="mt-0.5 text-[12.5px] leading-[1.5] text-[var(--bone-60)]">{description}</p>
      <Textarea
        id={id}
        value={value}
        maxLength={4000}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="mt-2.5 min-h-[92px]"
      />
      {hint ? <div className="mt-1.5 text-right text-[11.5px] text-[var(--bone-35)]">{hint}</div> : null}
    </div>
  );
}

export function PersonalizationPage() {
  // Paint instantly from the session config cache; the fresh base config lands in the background.
  const cached = peekLocalConfigCache()?.personalization;
  const [instructions, setInstructions] = useState(cached?.instructions ?? "");
  const [aboutYou, setAboutYou] = useState(cached?.about_you ?? "");
  const [loaded, setLoaded] = useState(!!cached);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ instructions: cached?.instructions ?? "", aboutYou: cached?.about_you ?? "" });
  /** True while an edit is waiting on the debounce timer — flushed on unmount so a quick close never drops it. */
  const dirty = useRef(false);
  /** True once the user edited during this visit — stops a late background load from overwriting their typing. */
  const touched = useRef(false);

  const closeModal = useStore((s) => s.closeModal);
  const setActiveEntityId = useStore((s) => s.setActiveEntityId);

  useEffect(() => {
    let live = true;
    void localClient
      .getConfig({ base: true })
      .then((cfg) => {
        if (!live) return;
        const ins = cfg.personalization?.instructions ?? "";
        const about = cfg.personalization?.about_you ?? "";
        // Don't stomp on what the user already typed while the base config was in flight.
        if (!touched.current) {
          setInstructions(ins);
          setAboutYou(about);
          latest.current = { instructions: ins, aboutYou: about };
        }
        setLoaded(true);
      })
      .catch(() => {
        if (live) setLoaded(true);
      });
    return () => {
      live = false;
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
      if (dirty.current) {
        dirty.current = false;
        void localClient.patchConfig({ personalization: latest.current }).catch(() => {});
      }
    };
  }, []);

  const scheduleSave = (nextInstructions: string, nextAbout: string) => {
    latest.current = { instructions: nextInstructions, aboutYou: nextAbout };
    touched.current = true;
    dirty.current = true;
    setError(null);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      dirty.current = false;
      void localClient
        .patchConfig({ personalization: latest.current })
        .then(() => setSavedAt(Date.now()))
        .catch((e) => setError(e instanceof Error ? e.message : "Could not save"));
    }, 450);
  };

  const updateInstructions = (v: string) => {
    setInstructions(v);
    scheduleSave(v, latest.current.aboutYou);
  };
  const updateAbout = (v: string) => {
    setAboutYou(v);
    scheduleSave(latest.current.instructions, v);
  };

  const reset = () => {
    setInstructions("");
    setAboutYou("");
    latest.current = { instructions: "", aboutYou: "" };
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    dirty.current = false;
    setError(null);
    void localClient
      .patchConfig({ personalization: { instructions: "", about_you: "" } })
      .then(() => setSavedAt(Date.now()))
      .catch((e) => setError(e instanceof Error ? e.message : "Could not save"));
  };

  const openMemory = () => {
    closeModal();
    setActiveEntityId("brain");
  };

  return (
    <SettingsPage
      title="Personalization"
      lead="Tell Flowr how the AI should behave with you. These words are sent with every chat and agent run."
      actions={
        <SettingsButton variant="ghost" disabled={!instructions && !aboutYou} onClick={reset}>
          <RotateCcw className="h-3.5 w-3.5" strokeWidth={2} />
          Reset
        </SettingsButton>
      }
    >
      <SettingsSection label="Instructions for the AI">
        <Field
          id="perso-instructions"
          label="Custom instructions"
          description="Standing instructions: habits, tone, things the assistant should always or never do."
          value={instructions}
          onChange={updateInstructions}
          placeholder={"e.g. Answer in English and keep it short.\nAlways cite files from my vault before proposing changes."}
          hint={`${instructions.length} / 4000 characters`}
        />
        <Field
          id="perso-about"
          label="About you"
          description="Who you are and what you work on — so answers fit you without repeating yourself."
          value={aboutYou}
          onChange={updateAbout}
          placeholder={"e.g. I work in design and development. I prefer concise answers and practical examples."}
          hint={`${aboutYou.length} / 4000 characters`}
        />
        <div className="min-h-[22px] px-4 pb-3 text-right text-[11.5px] font-normal text-[var(--bone-35)]">
          {error ? (
            <span className="text-[#CC3925]">{error}</span>
          ) : savedAt ? (
            "Saved to flowr.yaml"
          ) : loaded ? (
            "Saved automatically"
          ) : (
            "Loading…"
          )}
        </div>
      </SettingsSection>

      <SettingsSection label="Memory">
        <SettingsRow
          title="Memories Flowr learns"
          description="Preferences, facts and working-style rules Flowr picks up from chats live on the Memory page — with pending proposals, groups, budget and background review settings."
          control={
            <SettingsButton variant="secondary" onClick={openMemory}>
              <LibraryBig className="h-3.5 w-3.5" strokeWidth={2} />
              Open Memory
            </SettingsButton>
          }
        />
        <div className="px-4 pb-3.5 text-[12px] leading-[1.5] text-[var(--bone-60)]">
          “About you” and “Custom instructions” above stay written by you and are shown read-only on the Memory page under “From you”; Flowr never edits them on its own.
        </div>
      </SettingsSection>
    </SettingsPage>
  );
}
