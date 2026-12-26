import { describe, expect, it } from "vitest";
import type { AppTask } from "@/data/store.types";
import { dueTaskReminders, OVERDUE_GRACE_MS, taskDueAt } from "./reminders";

const task = (over: Partial<AppTask>): AppTask =>
  ({
    id: "t1",
    title: "Task",
    completed: false,
    lastModified: 0,
    syncMode: "local",
    ...over,
  }) as AppTask;

const NOW = Date.parse("2026-12-26T10:00:00");

describe("task reminder selection", () => {
  it("treats date-only due dates as due at the end of that day", () => {
    expect(taskDueAt({ dueDate: "2026-12-26" })).toBe(Date.parse("2026-12-26T23:59:59"));
    expect(taskDueAt({ dueDate: "2026-12-26T12:30:00" })).toBe(Date.parse("2026-12-26T12:30:00"));
    expect(taskDueAt({ dueDate: "2026-12-26", includeTime: true })).toBeNull();
    expect(taskDueAt({ dueDate: "garbage" })).toBeNull();
    expect(taskDueAt({})).toBeNull();
  });

  it("fires inside the lead window and stays quiet earlier", () => {
    const soon = task({ id: "a", dueDate: "2026-12-26T10:10:00" });
    const later = task({ id: "b", dueDate: "2026-12-26T12:00:00" });
    expect(dueTaskReminders([soon, later], NOW, 15, {}).map((t) => t.id)).toEqual(["a"]);
    // 0 minutes before = only when due already reached.
    expect(dueTaskReminders([soon], NOW, 0, {}).map((t) => t.id)).toEqual([]);
  });

  it("reminds about overdue tasks once within the grace period", () => {
    const overdue = task({ id: "o", dueDate: "2026-12-26T09:00:00" });
    expect(dueTaskReminders([overdue], NOW, 15, {}).map((t) => t.id)).toEqual(["o"]);
    expect(dueTaskReminders([overdue], NOW, 15, { o: "2026-12-26T09:00:00" })).toEqual([]);
    const ancient = task({ id: "x", dueDate: new Date(NOW - OVERDUE_GRACE_MS - 1000).toISOString() });
    expect(dueTaskReminders([ancient], NOW, 15, {})).toEqual([]);
  });

  it("skips completed and undated tasks", () => {
    const done = task({ id: "d", dueDate: "2026-12-26T10:05:00", completed: true });
    const undated = task({ id: "u" });
    expect(dueTaskReminders([done, undated], NOW, 15, {})).toEqual([]);
  });

  it("honours the 1-day lead", () => {
    const tomorrow = task({ id: "m", dueDate: "2026-12-27T09:00:00" });
    expect(dueTaskReminders([tomorrow], NOW, 1440, {}).map((t) => t.id)).toEqual(["m"]);
    expect(dueTaskReminders([tomorrow], NOW, 60, {})).toEqual([]);
  });
});
