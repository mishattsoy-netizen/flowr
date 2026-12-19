"use client";

import { useState } from "react";
import { Brain, RotateCcw } from "lucide-react";
import { useStore } from "@/data/store";
import {
  Segmented,
  SettingsButton,
  SettingsNote,
  SettingsPage,
  SettingsRow,
  SettingsSection,
  SettingsToggleRow,
  Textarea,
} from "./kit";

/**
 * Settings → Personalization: standing instructions for the AI, a short
 * "about you" note, and how eagerly Flowr saves memories (which live as .md
 * files in the Brain).
 */

type MemoryMode = "off" | "low" | "default" | "often";

const MEMORY_MODES: Array<{ value: MemoryMode; label: string; text: string }> = [
  { value: "off", label: "Off", text: "Flowr never saves memories on its own." },
  { value: "low", label: "Low", text: "Only saves a memory when you ask it to." },
  { value: "default", label: "Default", text: "Saves useful facts quietly as you work together." },
  { value: "often", label: "Often", text: "Saves as much as it can and keeps memories up to date." },
];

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
      <Textarea id={id} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="mt-2.5 min-h-[92px]" />
      {hint ? <div className="mt-1.5 text-right text-[11.5px] text-[var(--bone-35)]">{hint}</div> : null}
    </div>
  );
}

export function PersonalizationPage() {
  const [instructions, setInstructions] = useState("");
  const [aboutYou, setAboutYou] = useState("");
  const [memory, setMemory] = useState<MemoryMode>("default");
  const [askBefore, setAskBefore] = useState(false);
  const [suggest, setSuggest] = useState(true);

  const closeModal = useStore((s) => s.closeModal);
  const setActiveEntityId = useStore((s) => s.setActiveEntityId);

  const memoryOff = memory === "off";
  const activeMode = MEMORY_MODES.find((m) => m.value === memory)!;
  const dirty = instructions.trim() !== "" || aboutYou.trim() !== "" || memory !== "default" || askBefore || !suggest;

  const reset = () => {
    setInstructions("");
    setAboutYou("");
    setMemory("default");
    setAskBefore(false);
    setSuggest(true);
  };

  const openBrain = () => {
    closeModal();
    setActiveEntityId("brain");
  };

  return (
    <SettingsPage
      title="Personalization"
      lead="Tell Flowr how the AI should behave with you, and how much it should remember."
      actions={
        <SettingsButton variant="ghost" disabled={!dirty} onClick={reset}>
          <RotateCcw className="h-3.5 w-3.5" strokeWidth={2} />
          Reset
        </SettingsButton>
      }
    >
      <SettingsSection label="Instructions for the AI">
        <Field
          id="perso-instructions"
          label="Custom instructions"
          description="Sent with every chat and agent run. Habits, tone, things it should always or never do."
          value={instructions}
          onChange={setInstructions}
          placeholder={"e.g. Answer in English and keep it short.\nAlways cite files from my vault before proposing changes."}
          hint={`${instructions.length} characters`}
        />
        <Field
          id="perso-about"
          label="About you"
          description="Who you are and what you work on — so answers fit you without repeating yourself."
          value={aboutYou}
          onChange={setAboutYou}
          placeholder={"e.g. I'm Misha, a self-taught designer and developer. I'm building Flowr and study business in Prague."}
          hint={`${aboutYou.length} characters`}
        />
      </SettingsSection>

      <SettingsSection label="Memory">
        <div className="px-4 py-3.5">
          <div className="text-[14px] leading-snug text-[var(--bone-100)]">Memory saving</div>
          <p className="mt-0.5 text-[12.5px] leading-[1.5] text-[var(--bone-60)]">{activeMode.text}</p>
          <div className="mt-3">
            <Segmented<MemoryMode>
              ariaLabel="Memory saving"
              value={memory}
              onChange={setMemory}
              options={MEMORY_MODES.map((m) => ({ value: m.value, label: m.label }))}
            />
          </div>
        </div>
        <SettingsToggleRow
          title="Ask before saving a memory"
          description="Flowr proposes a memory and waits for your yes."
          checked={askBefore && !memoryOff}
          onChange={setAskBefore}
          disabled={memoryOff}
        />
        <SettingsToggleRow
          title="Suggest related memories"
          description="Bring up things you saved earlier when they are relevant to the current chat."
          checked={suggest && !memoryOff}
          onChange={setSuggest}
          disabled={memoryOff}
        />
        <SettingsRow
          title="Brain"
          description="Memories are plain markdown files in your vault's brain folder — open the Brain to read, rename or delete them."
          control={
            <SettingsButton variant="secondary" onClick={openBrain}>
              <Brain className="h-3.5 w-3.5" strokeWidth={1.75} />
              Open Brain
            </SettingsButton>
          }
        />
      </SettingsSection>

      <SettingsNote>These options are a preview — they are not sent to the AI yet.</SettingsNote>
    </SettingsPage>
  );
}