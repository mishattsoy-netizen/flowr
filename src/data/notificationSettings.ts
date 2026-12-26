"use client";

import { localClient, peekLocalConfigCache } from "@/data/localClient";

/**
 * Settings → Notifications (saved in flowr.yaml under `notifications`).
 * Loaded once at app start so task reminders / AI-finish notifications / the test button all
 * read the same live settings without opening Settings.
 */

export type ReminderLeadMin = 0 | 15 | 60 | 1440;

export interface NotificationSettings {
  desktop: boolean;
  task_reminders: boolean;
  reminder_lead_min: ReminderLeadMin;
  /** Chat / agent notifications. */
  notify_on_ai_finish: boolean;
  notify_on_approval: boolean;
  notify_on_error: boolean;
}

export const DEFAULT_NOTIFICATIONS: NotificationSettings = {
  desktop: true,
  task_reminders: true,
  reminder_lead_min: 15,
  notify_on_ai_finish: true,
  notify_on_approval: true,
  notify_on_error: true,
};

export function normalizeNotifications(raw: Partial<NotificationSettings> | undefined | null): NotificationSettings {
  const r = raw ?? {};
  const lead = r.reminder_lead_min;
  return {
    desktop: r.desktop !== false,
    task_reminders: r.task_reminders !== false,
    reminder_lead_min: lead === 0 || lead === 15 || lead === 60 || lead === 1440 ? lead : 15,
    notify_on_ai_finish: r.notify_on_ai_finish !== false,
    notify_on_approval: r.notify_on_approval !== false,
    notify_on_error: r.notify_on_error !== false,
  };
}

let current: NotificationSettings = { ...DEFAULT_NOTIFICATIONS };

export function getNotificationSettings(): NotificationSettings {
  return current;
}

/** Seed from the session config cache (instant) — used before the network load resolves. */
export function seedNotificationsFromCache(): void {
  const cached = peekLocalConfigCache()?.notifications;
  if (cached) current = normalizeNotifications(cached as Partial<NotificationSettings>);
}

export async function loadNotificationSettings(): Promise<NotificationSettings> {
  seedNotificationsFromCache();
  try {
    const cfg = await localClient.getConfig({ base: true });
    current = normalizeNotifications(cfg?.notifications as Partial<NotificationSettings> | undefined);
  } catch {
    /* keep defaults / cache */
  }
  return current;
}

/** Optimistic save used by the Notifications page. */
export async function updateNotificationSettings(patch: Partial<NotificationSettings>): Promise<boolean> {
  const prev = current;
  current = normalizeNotifications({ ...current, ...patch });
  try {
    await localClient.patchConfig({ notifications: patch });
    return true;
  } catch {
    current = prev;
    return false;
  }
}

type DesktopBridge = { notify?: (opts: { title: string; body?: string; silent?: boolean }) => Promise<{ shown?: boolean }> };

/**
 * Show a real OS notification. Uses Electron's native Notification when running in the desktop
 * app; falls back to the Web Notification API in a plain browser. Returns true when shown.
 */
export async function sendDesktopNotification(opts: { title: string; body?: string; silent?: boolean }): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const bridge = (window as unknown as { flowrDesktop?: DesktopBridge }).flowrDesktop;
  if (bridge?.notify) {
    try {
      const res = await bridge.notify(opts);
      return res?.shown !== false;
    } catch {
      return false;
    }
  }
  const N = (window as unknown as { Notification?: typeof Notification }).Notification;
  if (!N) return false;
  try {
    let perm = N.permission;
    if (perm === "default") perm = await N.requestPermission();
    if (perm !== "granted") return false;
    new N(opts.title, { body: opts.body, silent: opts.silent });
    return true;
  } catch {
    return false;
  }
}
