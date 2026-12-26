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

  // Chat / agent events: reply finished, approval needed, run failed — only when Flowr is in the background.
  useEffect(() => {
    const unsub = useChatStore.subscribe((state, prev) => {
      const settings = getNotificationSettings();
      if (!settings.desktop) return;
      if (typeof document !== "undefined" && document.hasFocus()) return;
      const titleFor = (chatId: string | null | undefined): string => {
        const id = chatId || state.activeChatId;
        const chat = id ? state.conversations.find((c) => c.id === id) : undefined;
        return chat?.title || "Chat";
      };
      const keys = new Set([...Object.keys(state.sessions || {}), ...Object.keys(prev.sessions || {})]);
      for (const k of keys) {
        const cur = state.sessions?.[k];
        const before = prev.sessions?.[k];
        if (!cur) continue;
        const chatId = cur.chatId || null;
        const was = before || null;
        // Needs approval / answer (approval or question card waiting).
        if (settings.notify_on_approval && cur.waitingApproval && !was?.waitingApproval) {
          void sendDesktopNotification({
            title: "Flowr needs your approval",
            body: `${titleFor(chatId)} — open Flowr to review it.`,
          });
          continue;
        }
        // Run failed.
        if (settings.notify_on_error && cur.error && !was?.error) {
          void sendDesktopNotification({
            title: "Flowr ran into an error",
            body: `${titleFor(chatId)} — ${String(cur.error.message || "something went wrong.").slice(0, 160)}`,
          });
          continue;
        }
        // Reply finished (not when it ended in an error — that has its own alert above).
        if (
          settings.notify_on_ai_finish &&
          cur.isStreaming === false &&
          was?.isStreaming === true &&
          !cur.error
        ) {
          void sendDesktopNotification({
            title: "Flowr finished responding",
            body: titleFor(chatId),
          });
        }
      }
    });
    return () => unsub();
  }, []);

  return null;
}
