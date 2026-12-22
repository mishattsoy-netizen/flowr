"use client";

import { useRef, useState } from "react";
import { SettingsButton, SettingsNote, SettingsPage, SettingsRow, SettingsSection, SettingsToggleRow, Select } from "./kit";
import { useIslandEnabled, setIslandEnabled } from "@/data/islandSettings";

/** Settings → Notifications: desktop alerts and task reminders. */

export function NotificationsPage() {
  const islandEnabled = useIslandEnabled();
  const [desktop, setDesktop] = useState(true);
  const [reminders, setReminders] = useState(true);
  const [lead, setLead] = useState("15");
  const [aiDone, setAiDone] = useState(true);
  const [tested, setTested] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const test = () => {
    setTested(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setTested(false), 2200);
  };

  return (
    <SettingsPage title="Notifications" lead="When Flowr should get your attention.">
      <SettingsSection label="Desktop">
        <SettingsToggleRow
          title="Desktop notifications"
          description="Show a system notification when something needs you."
          checked={desktop}
          onChange={setDesktop}
        />
        <SettingsRow
          title="Test notification"
          description={tested ? "Test notification sent." : "See how a notification looks on this computer."}
          control={
            <SettingsButton variant="secondary" disabled={!desktop} onClick={test}>
              Send test
            </SettingsButton>
          }
        />
      </SettingsSection>

      <SettingsSection label="In the app">
        <SettingsToggleRow
          title="Activity island"
          description="Floating bar above Search and Plugins that shows running chats, approvals, questions and errors."
          checked={islandEnabled}
          onChange={(next) => void setIslandEnabled(next)}
        />
      </SettingsSection>

      <SettingsSection label="Reminders">
        <SettingsToggleRow
          title="Task reminders"
          description="Remind you about tasks that have a due date."
          checked={reminders}
          onChange={setReminders}
        />
        <SettingsRow
          title="Remind me"
          description="How early before the due time to remind you."
          control={
            <Select
              ariaLabel="Remind me"
              value={lead}
              onChange={setLead}
              disabled={!reminders}
              options={[
                { value: "0", label: "At due time" },
                { value: "15", label: "15 minutes before" },
                { value: "60", label: "1 hour before" },
                { value: "1440", label: "1 day before" },
              ]}
              className="w-[180px]"
            />
          }
        />
        <SettingsToggleRow
          title="When an AI task finishes"
          description="Notify you when a long agent run is done, even if Flowr is in the background."
          checked={aiDone}
          onChange={setAiDone}
        />
      </SettingsSection>

      <SettingsNote>Desktop alerts and reminders are a preview — not wired yet. The activity island toggle works today.</SettingsNote>
    </SettingsPage>
  );
}
