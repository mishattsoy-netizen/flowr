"use client";

import { useState } from "react";
import { SettingsNote, SettingsPage, SettingsRow, SettingsSection, SettingsToggleRow, Select, TextInput } from "./kit";

/** Settings → General: name, language, startup behaviour. */

export function GeneralPage() {
  const [name, setName] = useState("");
  const [language, setLanguage] = useState("en");
  const [onLaunch, setOnLaunch] = useState("last");
  const [confirmDelete, setConfirmDelete] = useState(true);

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

      <SettingsNote>These preferences are a preview — they are not saved yet.</SettingsNote>
    </SettingsPage>
  );
}
