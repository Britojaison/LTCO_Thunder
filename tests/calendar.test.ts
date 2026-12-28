import { describe, expect, it, vi } from "vitest";
import {
  buildCalendarEvents,
  computePaymentTimelineStatus,
  createCalendarItem,
  getMonthGridRange,
  loadCalendarData,
  type CalendarActivityInput,
  type CalendarCampaignInput,
  type CalendarDealInput,
  type CalendarItemInputRow,
} from "@/lib/services/calendar";
import type { Db } from "@/lib/supabase/server";

vi.mock("server-only", () => ({}));

describe("Calendar module", () => {
  it("builds a Monday-to-Sunday 7-column grid range for a month", () => {
    const grid = getMonthGridRange(2026, 12);
    expect(grid.monthKey).toBe("2026-12");
    expect(grid.days.length % 7).toBe(0);
    expect(grid.startDate).toBe("2026-11-30"); // Monday
    expect(grid.endDate).toBe("2027-01-03"); // Sunday
  });

  it("projects campaigns, transitions, deliverables, payments, and overdue to-dos without influencer addition/removal events", () => {
    const campaigns: CalendarCampaignInput[] = [
      {
        id: "c-live",
        name: "Winter Glow",
        status: "live",
        start_date: "2026-12-05",
        end_date: "2026-12-20",
        created_at: "2026-12-01T09:00:00.000Z",
        brand_id: "b-1",
        poc_id: "u-1",
        brand: { name: "GlowCo" },
      },
      {
        id: "c-arch",
        name: "Old Campaign",
        status: "archived",
        start_date: "2026-12-01",
        end_date: "2026-12-10",
        brand_id: "b-1",
        poc_id: "u-1",
      },
    ];

    const activities: CalendarActivityInput[] = [
      {
        at: "2026-12-07T10:15:00.000Z",
        action: "update",
        record_id: "c-live",
        before: { status: "planning" },
        after: { status: "live" },
      },
    ];

    const deals: CalendarDealInput[] = [
      {
        id: "d-1",
        campaign_id: "c-live",
        owner_id: "u-1",
        due_date: "2026-12-12",
        created_at: "2026-12-08T11:00:00.000Z",
        payment_due_date: "2026-12-24",
        payment_status: "partly_paid",
        paid_on: null,
        payout: 40_000,
        amount_paid: 15_000,
        influencer: { name: "Asha", handle: "asha" },
        stage: { kind: "open", name: "In progress" },
      },
      {
        id: "d-2",
        campaign_id: "c-live",
        owner_id: "u-1",
        due_date: null,
        created_at: "2026-12-08T14:00:00.000Z",
        payment_due_date: null,
        payment_status: "paid",
        paid_on: "2026-12-19",
        payout: 30_000,
        amount_paid: 30_000,
        influencer: { name: "Rohan", handle: "rohan" },
        stage: { kind: "done", name: "Done" },
      },
      {
        id: "d-dropped",
        campaign_id: "c-live",
        owner_id: "u-1",
        due_date: "2026-12-14",
        created_at: "2026-12-08T15:00:00.000Z",
        payment_due_date: "2026-12-25",
        payment_status: "pending",
        paid_on: null,
        payout: 20_000,
        amount_paid: 0,
        influencer: { name: "Dropped", handle: "drop" },
        stage: { kind: "dropped", name: "Dropped" },
      },
    ];

    const items: CalendarItemInputRow[] = [
      {
        id: "t-1",
        campaign_id: "c-live",
        deal_id: null,
        assigned_to: "u-1",
        item_type: "todo",
        title: "Approve reel script",
        due_date: "2026-12-18",
        end_date: null,
        due_time: "14:30",
        priority: "high",
        status: "pending",
        notes: "Check brand guidelines",
      },
    ];

    const memberMap = new Map([["u-1", "Ibrahim"]]);

    const authorizedEvents = buildCalendarEvents({
      workspaceId: "ws-1",
      campaigns,
      deals,
      items,
      activities,
      memberMap,
      rangeStart: "2026-11-30",
      rangeEnd: "2027-01-03",
      today: "2026-12-24",
      includeFinancialAmounts: true,
    });

    // Archived campaign, dropped deal, and influencer addition/removal events are excluded
    expect(authorizedEvents.some((e) => e.title.includes("Old Campaign"))).toBe(false);
    expect(authorizedEvents.some((e) => e.title.includes("Dropped"))).toBe(false);
    expect(authorizedEvents.some((e) => e.title.includes("added"))).toBe(false);

    // Campaign created + scheduled start/end + actual live transition
    expect(authorizedEvents.find((e) => e.id === "camp-created-c-live")?.classification).toBe("actual");
    expect(authorizedEvents.find((e) => e.id === "camp-start-c-live")?.type).toBe("campaign_start");
    expect(authorizedEvents.find((e) => e.id === "camp-end-c-live")?.type).toBe("pending_closure");
    expect(authorizedEvents.find((e) => e.id === "camp-trans-c-live-live-2026-12-07")?.classification).toBe("actual");

    // Content deadline supported
    expect(authorizedEvents.find((e) => e.id === "deliv-d-1")?.type).toBe("content_deadline");

    // Expected payment (d-1 unpaid = 25k, partly_paid + due today) & actual completed payment (d-2 paid 30k)
    const payExpected = authorizedEvents.find((e) => e.id === "pay-expected-d-1");
    expect(payExpected?.type).toBe("payment_due");
    expect(payExpected?.statusLabel).toBe("Partially paid · Due today");
    expect(payExpected?.amount).toBe(25_000);

    const payActual = authorizedEvents.find((e) => e.id === "pay-actual-d-2");
    expect(payActual?.type).toBe("completed");
    expect(payActual?.classification).toBe("actual");
    expect(payActual?.amount).toBe(30_000);

    // Overdue to-do (due 2026-12-18 < today 2026-12-24)
    const todoEv = authorizedEvents.find((e) => e.id === "item-t-1");
    expect(todoEv?.overdue).toBe(true);
    expect(todoEv?.statusLabel).toBe("Overdue");

    // Unauthorized (viewer) hides financial amounts
    const restrictedEvents = buildCalendarEvents({
      workspaceId: "ws-1",
      campaigns,
      deals,
      items,
      activities,
      memberMap,
      rangeStart: "2026-11-30",
      rangeEnd: "2027-01-03",
      today: "2026-12-24",
      includeFinancialAmounts: false,
    });
    expect(restrictedEvents.find((e) => e.id === "pay-expected-d-1")?.amount).toBeNull();
    expect(restrictedEvents.find((e) => e.id === "pay-actual-d-2")?.amount).toBeNull();
  });

  it("computes payment completion and due-date statuses independently", () => {
    expect(computePaymentTimelineStatus({ paymentStatus: "paid", paymentDueDate: "2026-12-20", paidOn: "2026-12-19", today: "2026-12-24" })).toBe("Paid");
    expect(computePaymentTimelineStatus({ paymentStatus: "pending", paymentDueDate: "2026-12-20", paidOn: null, today: "2026-12-24" })).toBe("Overdue");
    expect(computePaymentTimelineStatus({ paymentStatus: "partly_paid", paymentDueDate: "2026-12-20", paidOn: null, today: "2026-12-24" })).toBe("Partially paid · Overdue");
    expect(computePaymentTimelineStatus({ paymentStatus: "pending", paymentDueDate: "2026-12-24", paidOn: null, today: "2026-12-24" })).toBe("Due today");
    expect(computePaymentTimelineStatus({ paymentStatus: "partly_paid", paymentDueDate: "2026-12-24", paidOn: null, today: "2026-12-24" })).toBe("Partially paid · Due today");
    expect(computePaymentTimelineStatus({ paymentStatus: "partly_paid", paymentDueDate: "2026-12-28", paidOn: null, today: "2026-12-24" })).toBe("Partially paid");
    expect(computePaymentTimelineStatus({ paymentStatus: "pending", paymentDueDate: "2026-12-28", paidOn: null, today: "2026-12-24" })).toBe("Upcoming");
    expect(computePaymentTimelineStatus({ paymentStatus: "pending", paymentDueDate: null, paidOn: null, today: "2026-12-24" })).toBe("Unscheduled");
  });

  it("enforces viewer restrictions on loadCalendarData and createCalendarItem", async () => {
    let dealCols = "";
    const makeQuery = (table: string) => {
      const chain = {
        select: vi.fn((cols: string) => {
          if (table === "deals_thunder") dealCols = cols;
          return chain;
        }),
        eq: vi.fn().mockReturnThis(),
        is: vi.fn().mockReturnThis(),
        not: vi.fn().mockReturnThis(),
        neq: vi.fn().mockReturnThis(),
        gte: vi.fn().mockReturnThis(),
        lte: vi.fn().mockReturnThis(),
        or: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: { role: "viewer" }, error: null }),
        then: (resolve: (v: unknown) => void) => Promise.resolve({ data: [], error: null }).then(resolve),
      };
      return chain;
    };

    const db = { from: vi.fn((t: string) => makeQuery(t)) } as unknown as Db;
    const data = await loadCalendarData(db, "ws-1", "user-1", "2026-12", "2026-12-24");

    expect(dealCols).not.toContain("payout");
    expect(dealCols).not.toContain("amount_paid");
    expect(data.canViewFinancials).toBe(false);
    expect(data.canEdit).toBe(false);
    expect(data.dealsForPayment).toEqual([]);

    await expect(
      createCalendarItem(db, "ws-1", "user-1", {
        title: "Test",
        due_date: "2026-12-24",
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
  });

  it("validates end_date >= due_date when creating a calendar item", async () => {
    const db = {
      from: vi.fn(() => ({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: { role: "admin" }, error: null }),
      })),
    } as unknown as Db;

    await expect(
      createCalendarItem(db, "ws-1", "user-1", {
        item_type: "planning",
        title: "Planning phase",
        due_date: "2026-12-20",
        end_date: "2026-12-10",
      }),
    ).rejects.toMatchObject({ code: "validation" });
  });
});
