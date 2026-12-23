"use client";

import { useEffect, useState } from "react";
import { useChatStore, type ChatDisplaySettings } from "@/data/chatStore";
import { localClient } from "@/data/localClient";
import { SettingsNote, SettingsPage, SettingsRow, SettingsSection, SettingsToggleRow, Select, TextInput } from "./kit";
import { SEARCH_ENGINES, isSearchEngine, type SearchEngineId } from "@/lib/browser/address";

/** Settings → General: name, language, startup behaviour + saved chat card preferences. */

const TIMEOUT_OPTIONS = [
  { value: "1", label: "1 minute" },
  { value: "3", label: "3 minutes" },
  { value: "5", label: "5 minutes" },
  { value: "10", label: "10 minutes" },
  { value: "30", label: "30 minutes" },
  { value: "0", label: "Never — keep waiting" },
];

export function GeneralPage() {
  const [name, setName] = useState("");
  const [language, setLanguage] = useState("en");
  const [onLaunch, setOnLaunch] = useState("last");
  const [confirmDelete, setConfirmDelete] = useState(true);
  const chatSettings = useChatStore((s) => s.chatSettings);
  const setChatSettings = useChatStore((s) => s.setChatSettings);
  const [savingChat, setSavingChat] = useState(false);
  const [searchEngine, setSearchEngine] = useState<SearchEngineId>("duckduckgo");

  useEffect(() => {
    let alive = true;
    void localClient
      .getConfig()
      .then((cfg) => {
        const se = cfg?.ui?.browser?.search_engine;
        if (alive && isSearchEngine(se)) setSearchEngine(se);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const saveSearchEngine = async (value: string) => {
    const next: SearchEngineId = isSearchEngine(value) ? value : "duckduckgo";
    setSearchEngine(next);
    try {
      await localClient.patchConfig({ ui: { browser: { search_engine: next } } });
    } catch {
      /* the choice still applies for this session */
    }
  };

  const saveChat = async (patch: Partial<ChatDisplaySettings>) => {
    const next = { ...chatSettings, ...patch };
    setChatSettings(patch);
    setSavingChat(true);
    try {
      await localClient.patchConfig({
        ui: {
          chat: {
            tool_cards: next.toolCards,
            tool_card_timeout_min: next.toolCardTimeoutMin,
          },
        },
      });
    } catch {
      /* the store value still applies for this session */
    } finally {
      setSavingChat(false);
    }
  };

  const timeoutValue = String(chatSettings.toolCardTimeoutMin);
  const timeoutOptions = TIMEOUT_OPTIONS.some((o) => o.value === timeoutValue)
    ? TIMEOUT_OPTIONS
    : [...TIMEOUT_OPTIONS, { value: timeoutValue, label: `${timeoutValue} minutes` }];

  return (
    <SettingsPage title="General" lead="Basic preferences for Flowr on this computer.">
      <SettingsSection label="Profile">
        <SettingsRow
          title="Your name"
          description="Shown in the sidebar and used when Flowr talks to you."
          control={
            <TextInput
              aria-label="Your name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Misha"
              className="w-[220px]"
            />
          }
        />
        <SettingsRow
          title="Language"
          description="Language of the app interface."
          control={
            <Select
              ariaLabel="Language"
              value={language}
              onChange={setLanguage}
              options={[{ value: "en", label: "English" }]}
              className="w-[180px]"
            />
          }
        />
      </SettingsSection>

      <SettingsSection label="Everyday">
        <SettingsRow
          title="When Flowr opens"
          description="What you see first when the app starts."
          control={
            <Select
              ariaLabel="When Flowr opens"
              value={onLaunch}
              onChange={setOnLaunch}
              options={[
                { value: "last", label: "Last opened note" },
                { value: "home", label: "Home" },
              ]}
              className="w-[190px]"
            />
          }
        />
        <SettingsToggleRow
          title="Confirm before deleting"
          description="Ask before removing notes, canvases, groups or workspaces."
          checked={confirmDelete}
          onChange={setConfirmDelete}
        />
      </SettingsSection>

      <SettingsSection label="Browser">
        <SettingsRow
          title="Search engine"
          description="Where the browser column sends what you type when it isn't a web address, e.g. “prague weather”."
          control={
            <Select
              ariaLabel="Search engine"
              value={searchEngine}
              onChange={(v) => void saveSearchEngine(v)}
              options={Object.entries(SEARCH_ENGINES).map(([value, e]) => ({ value, label: e.label }))}
              className="w-[190px]"
            />
          }
        />
      </SettingsSection>

      <SettingsSection label="Chat">
        <SettingsRow
          title="Resolved tool cards in chat"
          description="After you answer questions or confirm a deletion, keep a compact expandable summary in history or hide the card automatically once it is handled."
          control={
            <Select
              ariaLabel="Resolved tool cards in chat"
              value={chatSettings.toolCards}
              onChange={(v) => void saveChat({ toolCards: v === "hide" ? "hide" : "keep" })}
              options={[
                { value: "keep", label: "Keep compact summary" },
                { value: "hide", label: "Hide automatically" },
              ]}
              className="w-[230px]"
            />
          }
        />
        <SettingsRow
          title="Cancel unanswered cards after"
          description="Questions, delete confirmations and command approvals waiting on you are cancelled after this time — nothing is deleted or run. Choose Never to keep waiting across restarts."
          control={
            <Select
              ariaLabel="Cancel unanswered cards after"
              value={timeoutValue}
              onChange={(v) => void saveChat({ toolCardTimeoutMin: Math.max(0, Math.round(Number(v) || 0)) })}
              options={timeoutOptions}
              className="w-[210px]"
            />
          }
        />
        {savingChat ? <div className="px-4 pb-3 text-[11.5px] text-[var(--bone-35)]">Saving chat preferences…</div> : null}
      </SettingsSection>

      <SettingsNote>Chat preferences are saved with this vault. Profile and startup options above are a preview.</SettingsNote>
    </SettingsPage>
  );
}
