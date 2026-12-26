import type { AppTask } from "@/data/store.types";

/** Task due timestamp: date-only values are due at the end of that day (unless includeTime is set). */
export function taskDueAt(task: Pick<AppTask, "dueDate" | "includeTime">): number | null {
  const raw = task.dueDate;
  if (!raw) return null;
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(raw);
  if (dateOnly && task.includeTime) return null;
  const iso = dateOnly ? `${raw}T23:59:59` : raw;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
}

export const OVERDUE_GRACE_MS = 12 * 60 * 60 * 1000;

/**
 * Tasks that should fire a reminder notification right now:
 * unfinished, has a due date, inside the "remind me N minutes before" window (or overdue within
 * the grace period), and not already notified for this due date.
 */
export function dueTaskReminders(
  tasks: AppTask[],
  now: number,
  leadMin: number,
  notified: Record<string, string>,
): AppTask[] {
  const leadMs = leadMin * 60_000;
  const out: AppTask[] = [];
  for (const t of tasks) {
    if (!t || t.completed) continue;
    const due = taskDueAt(t);
    if (due === null) continue;
    if (notified[t.id] === t.dueDate) continue;
    if (due - now > leadMs) continue;
    if (now - due > OVERDUE_GRACE_MS) continue;
    out.push(t);
  }
  return out;
}
