import { describe, expect, it, vi } from "vitest";
import {
  classifyReminder,
  computeQuickSchedule,
  computeSnoozeSchedule,
  countDueAndOverdueReminders,
  type ReminderItem,
} from "@/lib/reminders-types";
import { createReminder, deleteReminder, updateReminder } from "@/lib/services/reminders";
import { buildCalendarEvents } from "@/lib/services/calendar";
import type { Db } from "@/lib/supabase/server";

vi.mock("server-only", () => ({}));

function makeItem(overrides: Partial<ReminderItem> = {}): ReminderItem {
  return {
    id: "rem-1",
    workspaceId: "ws-1",
    createdBy: "user-1",
    createdByName: "Ibrahim",
    assignedTo: "user-1",
    assignedToName: "Ibrahim",
    itemType: "reminder",
    title: "Contact Nishita",
    description: "Follow up regarding reel pricing.",
    influencerId: "inf-1",
    influencerName: "Nishita",
    influencerHandle: "nishita",
    influencerAvatar: null,
    campaignId: null,
    campaignName: null,
    dueDate: "2026-12-24",
    dueTime: "10:00",
    scheduledAt: "2026-12-24T10:00:00",
    priority: "medium",
    status: "pending",
    completedAt: null,
    createdAt: "2026-12-22T09:00:00Z",
    updatedAt: "2026-12-22T09:00:00Z",
    ...overrides,
  };
}

describe("Notes & Reminders", () => {
  it("computes quick schedules and snooze schedules accurately", () => {
    const base = new Date(2026, 11, 24, 9, 0, 0); // Dec 24, 2026 09:00 local
    const inTwoDays = computeQuickSchedule("in_2_days", base);
    expect(inTwoDays.dueDate).toBe("2026-12-26");
    expect(inTwoDays.dueTime).toBe("10:00");

    const snoozed30m = computeSnoozeSchedule("30m", base);
    expect(snoozed30m.dueDate).toBe("2026-12-24");
    expect(snoozed30m.dueTime).toBe("09:30");

    const snoozedTomorrow = computeSnoozeSchedule("tomorrow", base);
    expect(snoozedTomorrow.dueDate).toBe("2026-12-25");
  });

  it("classifies Today, Upcoming, Overdue, Completed, and Notes and computes badge counts", () => {
    const now = new Date(2026, 11, 24, 14, 0, 0); // Dec 24, 2026 14:00 local

    const overdue = makeItem({
      id: "r-overdue",
      dueDate: "2026-12-23",
      dueTime: "10:00",
      scheduledAt: new Date(2026, 11, 23, 10, 0, 0).toISOString(),
    });
    const dueLaterToday = makeItem({
      id: "r-today",
      dueDate: "2026-12-24",
      dueTime: "17:00",
      scheduledAt: new Date(2026, 11, 24, 17, 0, 0).toISOString(),
    });
    const upcoming = makeItem({
      id: "r-upcoming",
      dueDate: "2026-12-26",
      dueTime: "10:00",
      scheduledAt: new Date(2026, 11, 26, 10, 0, 0).toISOString(),
    });
    const completed = makeItem({
      id: "r-done",
      status: "completed",
      dueDate: "2026-12-23",
      scheduledAt: new Date(2026, 11, 23, 10, 0, 0).toISOString(),
    });
    const note = makeItem({
      id: "r-note",
      itemType: "note",
      dueDate: null,
      dueTime: null,
      scheduledAt: null,
    });

    expect(classifyReminder(overdue, now).bucket).toBe("overdue");
    expect(classifyReminder(dueLaterToday, now)).toEqual({ bucket: "today", isDueNow: false });
    expect(classifyReminder(upcoming, now).bucket).toBe("upcoming");
    expect(classifyReminder(completed, now).bucket).toBe("completed");
    expect(classifyReminder(note, now).bucket).toBe("notes");

    expect(countDueAndOverdueReminders([overdue, dueLaterToday, upcoming, completed, note], now)).toBe(1);
  });

  it("synchronizes dated reminders to Calendar while excluding undated notes", () => {
    const events = buildCalendarEvents({
      workspaceId: "ws-1",
      campaigns: [],
      deals: [],
      items: [
        {
          id: "rem-1",
          campaign_id: null,
          deal_id: null,
          assigned_to: "user-1",
          item_type: "reminder",
          title: "Contact Nishita",
          due_date: "2026-12-26",
          end_date: null,
          due_time: "10:00",
          priority: "medium",
          status: "pending",
          notes: "Follow up regarding reel pricing.",
        },
        {
          id: "note-1",
          campaign_id: null,
          deal_id: null,
          assigned_to: "user-1",
          item_type: "note",
          title: "Scratchpad note",
          due_date: null,
          end_date: null,
          due_time: null,
          priority: "low",
          status: "pending",
          notes: null,
        },
      ],
      memberMap: new Map([["user-1", "Ibrahim"]]),
      rangeStart: "2026-11-30",
      rangeEnd: "2027-01-03",
      today: "2026-12-24",
      includeFinancialAmounts: true,
    });

    expect(events.some((e) => e.sourceId === "rem-1" && e.type === "todo")).toBe(true);
    expect(events.some((e) => e.sourceId === "note-1")).toBe(false);
  });

  it("enforces personal privacy and viewer permissions on reminder mutations", async () => {
    const viewerDb = {
      from: vi.fn(() => ({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: { role: "viewer" }, error: null }),
      })),
    } as unknown as Db;

    await expect(
      createReminder(viewerDb, "ws-1", "user-1", { mode: "note", title: "Private note" }),
    ).rejects.toMatchObject({ code: "forbidden" });

    // Non-owner / non-assignee cannot update or delete another user's private reminder
    const otherUserDb = {
      from: vi.fn((table: string) => ({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        is: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue(
          table === "workspace_members_thunder"
            ? { data: { role: "admin" }, error: null }
            : { data: { id: "rem-1", created_by: "other-user", assigned_to: "other-user", item_type: "note" }, error: null },
        ),
      })),
    } as unknown as Db;

    await expect(
      updateReminder(otherUserDb, "ws-1", "user-1", "11111111-1111-4111-8111-111111111111", {
        status: "completed",
      }),
    ).rejects.toMatchObject({ code: "forbidden" });

    await expect(
      deleteReminder(otherUserDb, "ws-1", "user-1", "11111111-1111-4111-8111-111111111111"),
    ).rejects.toMatchObject({ code: "forbidden" });
  });
});
