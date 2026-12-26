"use client";

import { useEffect } from "react";
import { useStore } from "@/data/store";
import { dueTaskReminders, taskDueAt } from "@/lib/notifications/reminders";
import { useChatStore } from "@/data/chatStore";
import { getNotificationSettings, sendDesktopNotification } from "@/data/notificationSettings";

/**
 * Background notification watchers (mounted once in AppClient):
 *  - Task reminders: tasks with a due date notify once when they enter the "remind me" window
 *    (or become overdue), gated by notifications.desktop + notifications.task_reminders.
 *  - AI finished: when a reply finishes streaming while Flowr is not the focused window, gated by
 *    notifications.desktop + notifications.notify_on_ai_finish.
 */

const REMINDER_POLL_MS = 30_000;
const REMINDER_STORAGE_KEY = "flowr.taskReminders.notified.v1";

function readNotified(): Record<string, string> {
  try {
    const raw = localStorage.getItem(REMINDER_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeNotified(map: Record<string, string>): void {
  try {
    const now = Date.now();
    const pruned: Record<string, string> = {};
    for (const [id, stamp] of Object.entries(map)) {
      const t = Date.parse(stamp);
      if (!Number.isFinite(t) || now - t < 7 * 24 * 60 * 60 * 1000) pruned[id] = stamp;
    }
    localStorage.setItem(REMINDER_STORAGE_KEY, JSON.stringify(pruned));
  } catch {
    /* storage unavailable — reminders just fire once per session */
  }
}

export function NotificationWatchers() {
  // Task reminders (30 s poll + whenever tasks change).
  useEffect(() => {
    let alive = true;
    const check = async () => {
      if (!alive) return;
      const settings = getNotificationSettings();
      if (!settings.desktop || !settings.task_reminders) return;
      const tasks = useStore.getState().tasks ?? [];
      const notified = readNotified();
      const due = dueTaskReminders(tasks, Date.now(), settings.reminder_lead_min, notified);
      if (due.length === 0) return;
      for (const t of due) {
        const dueAt = taskDueAt(t);
        const overdue = dueAt !== null && dueAt < Date.now();
        const shown = await sendDesktopNotification({
          title: overdue ? "Task overdue" : settings.reminder_lead_min === 0 ? "Task due now" : "Task due soon",
          body: t.title,
        });
        if (shown) {
          notified[t.id] = t.dueDate as string;
          writeNotified(notified);
        }
      }
    };
    void check();
    const timer = setInterval(() => void check(), REMINDER_POLL_MS);
    const unsub = useStore.subscribe(() => void check());
    return () => {
      alive = false;
      clearInterval(timer);
      unsub();
    };
  }, []);

  // AI finished while the app is in the background.
  useEffect(() => {
    const unsub = useChatStore.subscribe((state, prev) => {
      if (!prev.isStreaming || state.isStreaming) return;
      const settings = getNotificationSettings();
      if (!settings.desktop || !settings.notify_on_ai_finish) return;
      if (typeof document !== "undefined" && document.hasFocus()) return;
      const id = state.activeChatId;
      const chat = id ? state.conversations.find((c) => c.id === id) : undefined;
      void sendDesktopNotification({
        title: "Flowr finished responding",
        body: chat?.title || "Your reply is ready.",
      });
    });
    return () => unsub();
  }, []);

  return null;
}
