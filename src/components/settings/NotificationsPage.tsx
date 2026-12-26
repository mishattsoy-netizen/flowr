"use client";

import { useEffect, useRef, useState } from "react";
import { SettingsButton, SettingsNote, SettingsPage, SettingsRow, SettingsSection, SettingsToggleRow, Select } from "./kit";
import { useIslandEnabled, setIslandEnabled } from "@/data/islandSettings";
import { localClient, peekLocalConfigCache } from "@/data/localClient";
import {
  DEFAULT_NOTIFICATIONS,
  normalizeNotifications,
  sendDesktopNotification,
  updateNotificationSettings,
  type NotificationSettings,
  type ReminderLeadMin,
} from "@/data/notificationSettings";

/** Settings → Notifications: desktop alerts and task reminders (saved in flowr.yaml). */

export function NotificationsPage() {
  const islandEnabled = useIslandEnabled();
  const cached = peekLocalConfigCache()?.notifications;
  const [settings, setSettings] = useState<NotificationSettings>(() =>
    normalizeNotifications((cached as Partial<NotificationSettings> | undefined) ?? DEFAULT_NOTIFICATIONS),
  );
  const [testState, setTestState] = useState<"idle" | "sent" | "failed">("idle");
  const [saveFailed, setSaveFailed] = useState(false);
  const [sending, setSending] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let alive = true;
    void localClient
      .getConfig({ base: true })
      .then((cfg) => {
        if (!alive) return;
        setSettings(normalizeNotifications(cfg?.notifications as Partial<NotificationSettings> | undefined));
      })
      .catch(() => {});
    return () => {
      alive = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const save = async (patch: Partial<NotificationSettings>) => {
    const prev = settings;
    setSettings(normalizeNotifications({ ...settings, ...patch }));
    setSaveFailed(false);
    const ok = await updateNotificationSettings(patch);
    if (!ok) {
      setSettings(prev);
      setSaveFailed(true);
    }
  };

  const test = async () => {
    if (sending) return;
    setSending(true);
    const shown = await sendDesktopNotification({
      title: "Flowr test notification",
      body: "If you can see this, desktop notifications work on this computer.",
    });
    setSending(false);
    setTestState(shown ? "sent" : "failed");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setTestState("idle"), 4000);
  };

  const {
    desktop,
    task_reminders: taskReminders,
    reminder_lead_min: lead,
    notify_on_ai_finish: aiFinished,
    notify_on_approval: needsApproval,
    notify_on_error: onError,
  } = settings;
  const disabledReason = !desktop ? "Turn on Desktop notifications first." : null;

  return (
    <SettingsPage title="Notifications" lead="When Flowr should get your attention. Saved to this vault.">
      <SettingsSection label="Desktop">
        <SettingsToggleRow
          title="Desktop notifications"
          description="Show a system notification when something needs you. Off = Flowr stays quiet everywhere."
          checked={desktop}
          onChange={(v) => void save({ desktop: v })}
        />
        <SettingsRow
          title="Test notification"
          description={
            testState === "sent"
              ? "Test notification sent — check your system notifications."
              : testState === "failed"
                ? "Could not show a notification on this system."
                : "See how a notification looks on this computer."
          }
          control={
            <SettingsButton variant="secondary" disabled={!desktop || sending} onClick={() => void test()}>
              {sending ? "Sending…" : "Send test"}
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
          description="Notify you about unfinished tasks that have a due date while Flowr is running."
          checked={taskReminders}
          onChange={(v) => void save({ task_reminders: v })}
        />
        <SettingsRow
          title="Remind me"
          description={
            disabledReason ??
            "How early before the due time to remind you. Tasks without a time are due at the end of that day."
          }
          control={
            <Select
              ariaLabel="Remind me"
              value={String(lead)}
              onChange={(v) => {
                const n = Number(v);
                void save({ reminder_lead_min: (n === 0 || n === 60 || n === 1440 ? n : 15) as ReminderLeadMin });
              }}
              disabled={!desktop || !taskReminders}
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
      </SettingsSection>

      <SettingsSection label="Chat & agent">
        <SettingsToggleRow
          title="Reply finished"
          description="Notify when the agent finishes responding while Flowr is in the background."
          checked={aiFinished}
          onChange={(v) => void save({ notify_on_ai_finish: v })}
        />
        <SettingsToggleRow
          title="Needs approval"
          description="Notify when the agent is paused waiting for you to approve a command or answer a question."
          checked={needsApproval}
          onChange={(v) => void save({ notify_on_approval: v })}
        />
        <SettingsToggleRow
          title="Errors and failures"
          description="Notify when a chat run fails, is interrupted or runs out of retries."
          checked={onError}
          onChange={(v) => void save({ notify_on_error: v })}
        />
      </SettingsSection>

      {saveFailed ? (
        <SettingsNote>Could not save notification settings — check that the vault is writable and try again.</SettingsNote>
      ) : (
        <SettingsNote>Task reminders are checked every 30 seconds while Flowr is open. Notifications are only shown while the app is running.</SettingsNote>
      )}
    </SettingsPage>
  );
}
