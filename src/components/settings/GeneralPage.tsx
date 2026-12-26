"use client";

import { useEffect, useState } from "react";
import { useChatStore, type ChatDisplaySettings } from "@/data/chatStore";
import { localClient, peekLocalConfigCache } from "@/data/localClient";
import { setBrowserSearchEngine } from "@/data/browserSearchEngine";
import { setConfirmDeleteSetting, setStartupViewSetting } from "@/data/runtimeSettings";
import { SettingsNote, SettingsPage, SettingsRow, SettingsSection, SettingsToggleRow, Segmented, Select, TextInput } from "./kit";
import { Code, MessageCircle } from "lucide-react";
import { SEARCH_ENGINES, isSearchEngine, type SearchEngineId } from "@/lib/browser/address";

/** Settings → General: name, startup behaviour, delete confirmation + saved chat card preferences. */

const TIMEOUT_OPTIONS = [
  { value: "1", label: "1 minute" },
  { value: "3", label: "3 minutes" },
  { value: "5", label: "5 minutes" },
  { value: "10", label: "10 minutes" },
  { value: "30", label: "30 minutes" },
  { value: "0", label: "Never — keep waiting" },
];

export function GeneralPage() {
  // Paint instantly from the session config cache; the fresh base config lands in the background.
  const cached = peekLocalConfigCache();
  const cachedView = cached?.ui?.startup?.view;
  const cachedEngine = cached?.ui?.browser?.search_engine;
  const [name, setName] = useState(cached?.profile?.name ?? "");
  const [savedName, setSavedName] = useState(cached?.profile?.name ?? "");
  const [onLaunch, setOnLaunch] = useState<"last" | "home">(cachedView === "home" ? "home" : "last");
  const [confirmDelete, setConfirmDelete] = useState(cached?.ui?.confirm_delete !== false);
  const chatSettings = useChatStore((s) => s.chatSettings);
  const setChatSettings = useChatStore((s) => s.setChatSettings);
  const [savingChat, setSavingChat] = useState(false);
  const [searchEngine, setSearchEngine] = useState<SearchEngineId>(isSearchEngine(cachedEngine) ? cachedEngine : "duckduckgo");

  useEffect(() => {
    let alive = true;
    void localClient
      .getConfig({ base: true })
      .then((cfg) => {
        if (!alive) return;
        const se = cfg?.ui?.browser?.search_engine;
        if (isSearchEngine(se)) setSearchEngine(se);
        const n = cfg?.profile?.name ?? "";
        setName(n);
        setSavedName(n);
        const view = cfg?.ui?.startup?.view;
        if (view === "last" || view === "home") setOnLaunch(view);
        if (typeof cfg?.ui?.confirm_delete === "boolean") setConfirmDelete(cfg.ui.confirm_delete);
        setStartupViewSetting(view === "home" ? "home" : "last");
        setConfirmDeleteSetting(cfg?.ui?.confirm_delete !== false);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const saveName = async () => {
    const next = name.trim();
    if (next === savedName) return;
    const prev = savedName;
    setName(next);
    setSavedName(next);
    try {
      await localClient.patchConfig({ profile: { name: next } });
    } catch {
      setSavedName(prev);
    }
  };

  const saveStartup = async (value: string) => {
    const next = value === "home" ? "home" : "last";
    const prev = onLaunch;
    setOnLaunch(next);
    try {
      await localClient.patchConfig({ ui: { startup: { view: next } } });
      setStartupViewSetting(next);
    } catch {
      setOnLaunch(prev);
    }
  };

  const saveConfirmDelete = async (value: boolean) => {
    const prev = confirmDelete;
    setConfirmDelete(value);
    try {
      await localClient.patchConfig({ ui: { confirm_delete: value } });
      setConfirmDeleteSetting(value);
    } catch {
      setConfirmDelete(prev);
    }
  };

  const saveSearchEngine = async (value: string) => {
    const next: SearchEngineId = isSearchEngine(value) ? value : "duckduckgo";
    setSearchEngine(next);
    setBrowserSearchEngine(next);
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
            mode: next.mode,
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
          description="Used when Flowr's AI talks to you — it is added to the assistant's instructions. Not shown in the sidebar."
          control={
            <TextInput
              aria-label="Your name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => void saveName()}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
                if (e.key === "Escape") {
                  setName(savedName);
                  e.currentTarget.blur();
                }
              }}
              placeholder="e.g. Misha"
              className="w-[220px]"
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
              onChange={(v) => void saveStartup(v)}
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
          description="Ask before removing notes, canvases or folders — and before the AI deletes anything."
          checked={confirmDelete}
          onChange={(v) => void saveConfirmDelete(v)}
        />
        {!confirmDelete ? (
          <div className="px-4 pb-3 text-[12px] leading-relaxed text-danger">
            Deletes — including those the AI makes — happen immediately, without asking.
          </div>
        ) : null}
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
          title="Process style"
          description="Chat tucks the steps of a reply into one quiet block. Code shows the same work as a technical log — writes, edits and runs with diffstats, output, time and tokens."
          control={
            <Segmented
              ariaLabel="Process style"
              value={chatSettings.mode}
              onChange={(v) => void saveChat({ mode: v === "code" ? "code" : "chat" })}
              options={[
                { value: "chat", label: "Chat", icon: <MessageCircle className="h-3.5 w-3.5" strokeWidth={2} /> },
                { value: "code", label: "Code", icon: <Code className="h-3.5 w-3.5" strokeWidth={2} /> },
              ]}
            />
          }
        />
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

      <SettingsNote>These preferences are saved with this vault in flowr.yaml.</SettingsNote>
    </SettingsPage>
  );
}
