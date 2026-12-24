import "server-only";
import { z } from "zod";
import type { Db } from "@/lib/supabase/server";
import { ServiceError, fromDb } from "./errors";
import { getMemberRole } from "./imports";
import {
  EVENT_TYPE_META,
  type CalendarEvent,
  type CalendarEventSource,
  type CalendarEventType,
  type CalendarFilterCategory,
  type CalendarPageData,
} from "@/lib/calendar-types";

export {
  EVENT_TYPE_META,
  type CalendarEvent,
  type CalendarEventSource,
  type CalendarEventType,
  type CalendarFilterCategory,
  type CalendarPageData,
};

function isMissingCalendarTable(
  error: { code?: string | null; message?: string | null } | null | undefined,
): boolean {
  if (!error) return false;
  return (
    error.code === "PGRST205" ||
    error.code === "42P01" ||
    /could not find the table.*calendar_items_thunder|relation .*calendar_items_thunder.* does not exist/i.test(
      error.message ?? "",
    )
  );
}

export type CalendarCampaignInput = {
  id: string;
  name: string;
  status: string;
  start_date: string | null;
  end_date: string | null;
  created_at?: string | null;
  brand_id: string | null;
  poc_id: string | null;
  brand?: { name?: string | null } | Array<{ name?: string | null }> | null;
  poc?:
    | { full_name?: string | null; email?: string | null }
    | Array<{ full_name?: string | null; email?: string | null }>
    | null;
};

export type CalendarDealInput = {
  id: string;
  campaign_id: string;
  owner_id: string | null;
  due_date: string | null;
  created_at?: string | null;
  payment_due_date: string | null;
  payment_status: string | null;
  paid_on: string | null;
  payout?: number | null;
  amount_paid?: number | null;
  influencer?:
    | { name?: string | null; handle?: string | null }
    | Array<{ name?: string | null; handle?: string | null }>
    | null;
  stage?:
    | { kind?: string | null; name?: string | null }
    | Array<{ kind?: string | null; name?: string | null }>
    | null;
  owner?:
    | { full_name?: string | null; email?: string | null }
    | Array<{ full_name?: string | null; email?: string | null }>
    | null;
};

export type CalendarActivityInput = {
  at: string;
  action: string;
  record_id: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
};

export type CalendarItemInputRow = {
  id: string;
  campaign_id: string | null;
  deal_id: string | null;
  assigned_to: string | null;
  item_type: "todo" | "planning" | "content_deadline" | "campaign_event" | "note" | "reminder";
  title: string;
  due_date: string | null;
  end_date: string | null;
  due_time: string | null;
  priority: "low" | "medium" | "high";
  status: "pending" | "in_progress" | "completed";
  notes: string | null;
};

export type PaymentTimelineStatus =
  | "Upcoming"
  | "Due today"
  | "Overdue"
  | "Partially paid"
  | "Partially paid · Due today"
  | "Partially paid · Overdue"
  | "Paid"
  | "Unscheduled";

export function computePaymentTimelineStatus(input: {
  paymentStatus: string | null | undefined;
  paymentDueDate: string | null;
  paidOn: string | null;
  today: string;
}): PaymentTimelineStatus {
  if (input.paymentStatus === "paid") return "Paid";
  const isPartly = input.paymentStatus === "partly_paid";
  if (!input.paymentDueDate) {
    return isPartly ? "Partially paid" : "Unscheduled";
  }
  if (input.paymentDueDate < input.today) {
    return isPartly ? "Partially paid · Overdue" : "Overdue";
  }
  if (input.paymentDueDate === input.today) {
    return isPartly ? "Partially paid · Due today" : "Due today";
  }
  return isPartly ? "Partially paid" : "Upcoming";
}

function one<T>(v: T | T[] | null | undefined): T | undefined {
  return Array.isArray(v) ? v[0] : (v ?? undefined);
}

function personName(p: { full_name?: string | null; email?: string | null } | undefined): string | null {
  if (!p) return null;
  return p.full_name?.trim() || p.email?.split("@")[0] || null;
}

/**
 * Returns the Monday-to-Sunday 6-week (or 5-week) date grid covering `year`-`month` (1-indexed).
 */
export function getMonthGridRange(year: number, month: number): {
  monthKey: string;
  startDate: string;
  endDate: string;
  days: string[];
} {
  const firstOfMonth = new Date(Date.UTC(year, month - 1, 1));
  const lastOfMonth = new Date(Date.UTC(year, month, 0));
  const startDow = (firstOfMonth.getUTCDay() + 6) % 7;
  const endDow = (lastOfMonth.getUTCDay() + 6) % 7;

  const gridStart = new Date(firstOfMonth);
  gridStart.setUTCDate(firstOfMonth.getUTCDate() - startDow);

  const gridEnd = new Date(lastOfMonth);
  gridEnd.setUTCDate(lastOfMonth.getUTCDate() + (6 - endDow));

  const days: string[] = [];
  const cur = new Date(gridStart);
  while (cur <= gridEnd) {
    days.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }

  return {
    monthKey: `${year}-${String(month).padStart(2, "0")}`,
    startDate: days[0],
    endDate: days[days.length - 1],
    days,
  };
}

export function parseMonthParam(raw: string | undefined, fallbackToday: string): { year: number; month: number } {
  if (raw && /^\d{4}-\d{2}$/.test(raw)) {
    const [y, m] = raw.split("-").map(Number);
    if (y >= 2000 && y <= 2100 && m >= 1 && m <= 12) return { year: y, month: m };
  }
  const [y, m] = fallbackToday.split("-").map(Number);
  return { year: y, month: m };
}

function overlapsRange(start: string, end: string, rangeStart: string, rangeEnd: string): boolean {
  return start <= rangeEnd && end >= rangeStart;
}

/**
 * Centralized Calendar Event Aggregation Service.
 * Derives normalized events directly from campaigns, campaign activity transitions,
 * grouped influencer assignments, deliverable deadlines, payment schedules/completions,
 * and calendar to-do items without duplicating source records.
 */
export function buildCalendarEvents(input: {
  workspaceId?: string;
  campaigns: CalendarCampaignInput[];
  deals: CalendarDealInput[];
  items: CalendarItemInputRow[];
  activities?: CalendarActivityInput[];
  memberMap: Map<string, string>;
  rangeStart: string;
  rangeEnd: string;
  today?: string;
  includeFinancialAmounts: boolean;
}): CalendarEvent[] {
  const {
    workspaceId = "",
    campaigns,
    deals,
    items,
    activities = [],
    memberMap,
    rangeStart,
    rangeEnd,
    today = new Date().toISOString().slice(0, 10),
    includeFinancialAmounts,
  } = input;

  const events: CalendarEvent[] = [];
  const seenIds = new Set<string>();
  const pushUnique = (ev: CalendarEvent) => {
    if (seenIds.has(ev.id)) return;
    seenIds.add(ev.id);
    events.push(ev);
  };

  const campaignMap = new Map<
    string,
    {
      name: string;
      status: string;
      brandId: string | null;
      brandName: string | null;
      pocId: string | null;
      pocName: string | null;
    }
  >();

  // 1. Scheduled Campaign Events (never invented when start_date/end_date are absent)
  for (const c of campaigns) {
    if (c.status === "archived") continue;
    const brandName = one(c.brand)?.name?.trim() || null;
    const pocName = personName(one(c.poc)) ?? (c.poc_id ? memberMap.get(c.poc_id) ?? null : null);
    campaignMap.set(c.id, {
      name: c.name,
      status: c.status,
      brandId: c.brand_id,
      brandName,
      pocId: c.poc_id,
      pocName,
    });

    const start = c.start_date;
    const end = c.end_date;
    const awaitingClosure = c.status === "live" && end !== null && end < today;
    const baseCats: CalendarEvent["categories"] = ["campaigns"];
    if (c.status === "planning") baseCats.push("planning");
    if (c.status === "live" && !awaitingClosure) baseCats.push("live");
    if (awaitingClosure) baseCats.push("pending_closure");
    if (c.status === "completed") baseCats.push("completed_campaigns");

    if (start && end && end >= start) {
      if (overlapsRange(start, end, rangeStart, rangeEnd)) {
        const spanType: CalendarEventType =
          c.status === "completed"
            ? "completed"
            : awaitingClosure
              ? "pending_closure"
              : c.status === "planning"
                ? "campaign_planning"
                : "live_campaign";

        pushUnique({
          id: `camp-span-${c.id}`,
          workspaceId,
          source: "campaign",
          sourceId: c.id,
          relatedRecordId: c.id,
          type: spanType,
          categories: baseCats,
          classification: "scheduled",
          title: c.name,
          startDate: start,
          endDate: end,
          isSpan: start !== end,
          dueTime: null,
          statusLabel: awaitingClosure
            ? "Pending closure / Review"
            : c.status.charAt(0).toUpperCase() + c.status.slice(1),
          completed: c.status === "completed",
          overdue: false,
          priority: null,
          notes: null,
          campaignId: c.id,
          campaignName: c.name,
          brandId: c.brand_id,
          brandName,
          assignedToId: c.poc_id,
          assignedToName: pocName,
          amount: null,
          href: `/campaigns/${c.id}`,
          itemType: null,
          itemStatus: null,
        });
      }

      if (overlapsRange(start, start, rangeStart, rangeEnd)) {
        pushUnique({
          id: `camp-start-${c.id}`,
          workspaceId,
          source: "campaign",
          sourceId: c.id,
          relatedRecordId: c.id,
          type: c.status === "completed" ? "completed" : "campaign_start",
          categories: [...baseCats, "campaign_start"],
          classification: "scheduled",
          title: `${c.name} starts`,
          startDate: start,
          endDate: start,
          isSpan: false,
          dueTime: null,
          statusLabel: c.status.charAt(0).toUpperCase() + c.status.slice(1),
          completed: c.status === "completed",
          overdue: false,
          priority: null,
          notes: null,
          campaignId: c.id,
          campaignName: c.name,
          brandId: c.brand_id,
          brandName,
          assignedToId: c.poc_id,
          assignedToName: pocName,
          amount: null,
          href: `/campaigns/${c.id}`,
          itemType: null,
          itemStatus: null,
        });
      }

      if (end !== start && overlapsRange(end, end, rangeStart, rangeEnd)) {
        pushUnique({
          id: `camp-end-${c.id}`,
          workspaceId,
          source: "campaign",
          sourceId: c.id,
          relatedRecordId: c.id,
          type: c.status === "completed"
            ? "completed"
            : awaitingClosure
              ? "pending_closure"
              : "campaign_end",
          categories: [...baseCats, "campaign_end"],
          classification: "scheduled",
          title: awaitingClosure ? `${c.name} pending closure` : `${c.name} ends`,
          startDate: end,
          endDate: end,
          isSpan: false,
          dueTime: null,
          statusLabel: awaitingClosure
            ? "Pending closure / Review"
            : c.status.charAt(0).toUpperCase() + c.status.slice(1),
          completed: c.status === "completed",
          overdue: awaitingClosure,
          priority: null,
          notes: null,
          campaignId: c.id,
          campaignName: c.name,
          brandId: c.brand_id,
          brandName,
          assignedToId: c.poc_id,
          assignedToName: pocName,
          amount: null,
          href: `/campaigns/${c.id}`,
          itemType: null,
          itemStatus: null,
        });
      }
    } else if (start && overlapsRange(start, start, rangeStart, rangeEnd)) {
      pushUnique({
        id: `camp-start-${c.id}`,
        workspaceId,
        source: "campaign",
        sourceId: c.id,
        relatedRecordId: c.id,
        type: c.status === "completed" ? "completed" : "campaign_start",
        categories: [...baseCats, "campaign_start"],
        classification: "scheduled",
        title: `${c.name} starts`,
        startDate: start,
        endDate: start,
        isSpan: false,
        dueTime: null,
        statusLabel: c.status.charAt(0).toUpperCase() + c.status.slice(1),
        completed: c.status === "completed",
        overdue: false,
        priority: null,
        notes: null,
        campaignId: c.id,
        campaignName: c.name,
        brandId: c.brand_id,
        brandName,
        assignedToId: c.poc_id,
        assignedToName: pocName,
        amount: null,
        href: `/campaigns/${c.id}`,
        itemType: null,
        itemStatus: null,
      });
    } else if (end && overlapsRange(end, end, rangeStart, rangeEnd)) {
      pushUnique({
        id: `camp-end-${c.id}`,
        workspaceId,
        source: "campaign",
        sourceId: c.id,
        relatedRecordId: c.id,
        type: c.status === "completed"
          ? "completed"
          : awaitingClosure
            ? "pending_closure"
            : "campaign_end",
        categories: [...baseCats, "campaign_end"],
        classification: "scheduled",
        title: awaitingClosure ? `${c.name} pending closure` : `${c.name} ends`,
        startDate: end,
        endDate: end,
        isSpan: false,
        dueTime: null,
        statusLabel: awaitingClosure
          ? "Pending closure / Review"
          : c.status.charAt(0).toUpperCase() + c.status.slice(1),
        completed: c.status === "completed",
        overdue: awaitingClosure,
        priority: null,
        notes: null,
        campaignId: c.id,
        campaignName: c.name,
        brandId: c.brand_id,
        brandName,
        assignedToId: c.poc_id,
        assignedToName: pocName,
        amount: null,
        href: `/campaigns/${c.id}`,
        itemType: null,
        itemStatus: null,
      });
    }

    // Campaign created actual event (only if no explicit insert activity row exists for this date)
    const createdDate = c.created_at ? c.created_at.slice(0, 10) : null;
    if (createdDate && overlapsRange(createdDate, createdDate, rangeStart, rangeEnd)) {
      pushUnique({
        id: `camp-created-${c.id}`,
        workspaceId,
        source: "campaign_activity",
        sourceId: c.id,
        relatedRecordId: c.id,
        type: "campaign_created",
        categories: ["campaigns"],
        classification: "actual",
        title: `${c.name} created`,
        startDate: createdDate,
        endDate: createdDate,
        isSpan: false,
        dueTime: null,
        statusLabel: "Created",
        completed: false,
        overdue: false,
        priority: null,
        notes: null,
        campaignId: c.id,
        campaignName: c.name,
        brandId: c.brand_id,
        brandName,
        assignedToId: c.poc_id,
        assignedToName: pocName,
        amount: null,
        href: `/campaigns/${c.id}`,
        itemType: null,
        itemStatus: null,
      });
    }
  }

  // 2. Actual Campaign Status Transition Events from activity_log_thunder
  for (const act of activities) {
    const camp = campaignMap.get(act.record_id);
    if (!camp) continue;
    const actDate = act.at.slice(0, 10);
    if (!overlapsRange(actDate, actDate, rangeStart, rangeEnd)) continue;

    const beforeStatus = typeof act.before?.status === "string" ? act.before.status : null;
    const afterStatus = typeof act.after?.status === "string" ? act.after.status : null;
    if (act.action !== "update" || !afterStatus || beforeStatus === afterStatus) continue;

    const transitionType: CalendarEventType =
      afterStatus === "live"
        ? "live_campaign"
        : afterStatus === "completed"
          ? "completed"
          : "campaign_planning";

    const cats: CalendarEvent["categories"] = ["campaigns"];
    if (afterStatus === "planning") cats.push("planning");
    if (afterStatus === "live") cats.push("live");
    if (afterStatus === "completed") cats.push("completed_campaigns");

    pushUnique({
      id: `camp-trans-${act.record_id}-${afterStatus}-${actDate}`,
      workspaceId,
      source: "campaign_activity",
      sourceId: act.record_id,
      relatedRecordId: act.record_id,
      type: transitionType,
      categories: cats,
      classification: "actual",
      title: `${camp.name} moved to ${afterStatus.charAt(0).toUpperCase() + afterStatus.slice(1)}`,
      startDate: actDate,
      endDate: actDate,
      isSpan: false,
      dueTime: act.at.slice(11, 16),
      statusLabel: `Transitioned to ${afterStatus}`,
      completed: afterStatus === "completed",
      overdue: false,
      priority: null,
      notes: null,
      campaignId: act.record_id,
      campaignName: camp.name,
      brandId: camp.brandId,
      brandName: camp.brandName,
      assignedToId: camp.pocId,
      assignedToName: camp.pocName,
      amount: null,
      href: `/campaigns/${act.record_id}`,
      itemType: null,
      itemStatus: null,
    });
  }

  // 3. Content Deliverables & Payment Schedules/Completions (influencer additions/removals excluded)
  for (const d of deals) {
    const camp = campaignMap.get(d.campaign_id);
    if (!camp) continue;
    const stage = one(d.stage);
    if (stage?.kind === "dropped") continue;

    const inf = one(d.influencer);
    const creatorLabel = inf?.name?.trim() || (inf?.handle ? `@${inf.handle}` : "Creator");
    const ownerName = personName(one(d.owner)) ?? (d.owner_id ? memberMap.get(d.owner_id) ?? null : null);

    // 3a. Content deliverable deadline
    if (d.due_date && overlapsRange(d.due_date, d.due_date, rangeStart, rangeEnd)) {
      const isDone = stage?.kind === "done";
      const isOverdue = !isDone && d.due_date < today;
      pushUnique({
        id: `deliv-${d.id}`,
        workspaceId,
        source: "deal_deliverable",
        sourceId: d.id,
        relatedRecordId: d.id,
        type: isDone ? "completed" : "content_deadline",
        categories: ["content_deadlines"],
        classification: isDone ? "actual" : "scheduled",
        title: `${creatorLabel} deliverable`,
        startDate: d.due_date,
        endDate: d.due_date,
        isSpan: false,
        dueTime: null,
        statusLabel: isOverdue
          ? "Overdue"
          : stage?.name?.trim() || (isDone ? "Completed" : "Scheduled"),
        completed: isDone,
        overdue: isOverdue,
        priority: null,
        notes: null,
        campaignId: d.campaign_id,
        campaignName: camp.name,
        brandId: camp.brandId,
        brandName: camp.brandName,
        assignedToId: d.owner_id,
        assignedToName: ownerName,
        amount: null,
        href: `/campaigns/${d.campaign_id}/deals/${d.id}`,
        itemType: null,
        itemStatus: null,
      });
    }

    // 3b. Payment events: separate expected (scheduled) vs actual (completed) dates
    const isPaid = d.payment_status === "paid";
    const paymentStatusLabel = computePaymentTimelineStatus({
      paymentStatus: d.payment_status,
      paymentDueDate: d.payment_due_date,
      paidOn: d.paid_on,
      today,
    });

    if (isPaid && d.paid_on && overlapsRange(d.paid_on, d.paid_on, rangeStart, rangeEnd)) {
      const amount =
        includeFinancialAmounts && d.payout !== null && d.payout !== undefined
          ? Number(d.payout)
          : null;

      pushUnique({
        id: `pay-actual-${d.id}`,
        workspaceId,
        source: "deal_payment",
        sourceId: d.id,
        relatedRecordId: d.id,
        type: "completed",
        categories: ["completed_payments"],
        classification: "actual",
        title: `${creatorLabel} paid`,
        startDate: d.paid_on,
        endDate: d.paid_on,
        isSpan: false,
        dueTime: null,
        statusLabel: "Paid",
        completed: true,
        overdue: false,
        priority: null,
        notes: null,
        campaignId: d.campaign_id,
        campaignName: camp.name,
        brandId: camp.brandId,
        brandName: camp.brandName,
        assignedToId: d.owner_id,
        assignedToName: ownerName,
        amount,
        href: `/campaigns/${d.campaign_id}/deals/${d.id}`,
        itemType: null,
        itemStatus: null,
      });
    } else if (!isPaid && d.payment_due_date && overlapsRange(d.payment_due_date, d.payment_due_date, rangeStart, rangeEnd)) {
      let amount: number | null = null;
      if (includeFinancialAmounts && d.payout !== null && d.payout !== undefined) {
        const payoutVal = Number(d.payout);
        const paidVal = d.amount_paid === null || d.amount_paid === undefined ? 0 : Number(d.amount_paid);
        amount = Math.max(0, payoutVal - paidVal);
      }
      const isPayOverdue = d.payment_due_date < today;
      const payCats: CalendarEvent["categories"] = isPayOverdue
        ? ["expected_payments", "overdue_payments"]
        : ["expected_payments"];

      pushUnique({
        id: `pay-expected-${d.id}`,
        workspaceId,
        source: "deal_payment",
        sourceId: d.id,
        relatedRecordId: d.id,
        type: "payment_due",
        categories: payCats,
        classification: "scheduled",
        title: `${creatorLabel} payment due`,
        startDate: d.payment_due_date,
        endDate: d.payment_due_date,
        isSpan: false,
        dueTime: null,
        statusLabel: paymentStatusLabel,
        completed: false,
        overdue: isPayOverdue,
        priority: null,
        notes: null,
        campaignId: d.campaign_id,
        campaignName: camp.name,
        brandId: camp.brandId,
        brandName: camp.brandName,
        assignedToId: d.owner_id,
        assignedToName: ownerName,
        amount,
        href: `/campaigns/${d.campaign_id}/deals/${d.id}`,
        itemType: null,
        itemStatus: null,
      });
    }
  }

  // 4. Calendar To-do, Reminder & Custom Scheduled Items (notes without due_date are excluded)
  for (const item of items) {
    if (item.item_type === "note" || !item.due_date) continue;
    const start = item.due_date;
    const end = item.end_date && item.end_date >= start ? item.end_date : start;
    if (!overlapsRange(start, end, rangeStart, rangeEnd)) continue;

    const camp = item.campaign_id ? campaignMap.get(item.campaign_id) : undefined;
    const isCompleted = item.status === "completed";
    const isOverdue = !isCompleted && end < today;
    const type: CalendarEventType = isCompleted
      ? "completed"
      : item.item_type === "planning"
        ? "campaign_planning"
        : item.item_type === "content_deadline"
          ? "content_deadline"
          : item.item_type === "campaign_event"
            ? "live_campaign"
            : "todo";

    const categories: CalendarEvent["categories"] =
      item.item_type === "planning"
        ? ["planning", "campaigns"]
        : item.item_type === "campaign_event"
          ? ["campaigns"]
          : item.item_type === "content_deadline"
            ? ["content_deadlines"]
            : ["todos"];

    const statusLabel = isCompleted
      ? "Completed"
      : isOverdue
        ? "Overdue"
        : item.status === "in_progress"
          ? "In progress"
          : "Pending";

    pushUnique({
      id: `item-${item.id}`,
      workspaceId,
      source: "calendar_item",
      sourceId: item.id,
      relatedRecordId: item.id,
      type,
      categories,
      classification: isCompleted ? "actual" : "scheduled",
      title: item.title,
      startDate: start,
      endDate: end,
      isSpan: end !== start,
      dueTime: item.due_time,
      statusLabel,
      completed: isCompleted,
      overdue: isOverdue,
      priority: item.priority,
      notes: item.notes,
      campaignId: item.campaign_id,
      campaignName: camp?.name ?? null,
      brandId: camp?.brandId ?? null,
      brandName: camp?.brandName ?? null,
      assignedToId: item.assigned_to,
      assignedToName: item.assigned_to ? memberMap.get(item.assigned_to) ?? null : null,
      amount: null,
      href: item.campaign_id ? `/campaigns/${item.campaign_id}` : null,
      itemType:
        item.item_type === "planning" ||
        item.item_type === "content_deadline" ||
        item.item_type === "campaign_event"
          ? item.item_type
          : "todo",
      itemStatus: item.status,
    });
  }

  return events;
}

export async function loadCalendarData(
  db: Db,
  workspaceId: string,
  userId: string,
  monthParam?: string,
  todayOverride?: string,
): Promise<CalendarPageData> {
  const today = todayOverride ?? new Date().toISOString().slice(0, 10);
  const { year, month } = parseMonthParam(monthParam, today);
  const { monthKey, startDate, endDate, days } = getMonthGridRange(year, month);

  const role = await getMemberRole(db, workspaceId, userId).catch(() => "viewer" as const);
  const canViewFinancials = role !== "viewer";
  const canEdit = role !== "viewer";

  const dealCols = canViewFinancials
    ? "id, campaign_id, owner_id, due_date, created_at, payment_due_date, payment_status, paid_on, payout, amount_paid, influencer:influencers_thunder(name, handle), stage:pipeline_stages_thunder(kind, name), owner:workspace_members_thunder(full_name, email)"
    : "id, campaign_id, owner_id, due_date, created_at, payment_due_date, payment_status, paid_on, influencer:influencers_thunder(name, handle), stage:pipeline_stages_thunder(kind, name), owner:workspace_members_thunder(full_name, email)";

  const [campaignsRes, dealsRes, membersRes, itemsRes, activityRes] = await Promise.all([
    db
      .from("campaigns_thunder")
      .select("id, name, status, start_date, end_date, created_at, brand_id, poc_id, brand:brands_thunder(name), poc:workspace_members_thunder(full_name, email)")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .neq("status", "archived")
      .order("start_date", { ascending: true, nullsFirst: false }),
    db
      .from("deals_thunder")
      .select(dealCols)
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null),
    db
      .from("workspace_members_thunder")
      .select("user_id, full_name, email")
      .eq("workspace_id", workspaceId)
      .order("joined_at"),
    db
      .from("calendar_items_thunder")
      .select("id, campaign_id, deal_id, assigned_to, item_type, title, due_date, end_date, due_time, priority, status, notes")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .not("due_date", "is", null)
      .neq("item_type", "note")
      .or(`created_by.eq.${userId},assigned_to.eq.${userId}`)
      .lte("due_date", endDate)
      .or(`end_date.gte.${startDate},and(end_date.is.null,due_date.gte.${startDate})`),
    db
      .from("activity_log_thunder")
      .select("at, action, record_id, before, after")
      .eq("workspace_id", workspaceId)
      .eq("table_name", "campaigns_thunder")
      .gte("at", `${startDate}T00:00:00.000Z`)
      .lte("at", `${endDate}T23:59:59.999Z`),
  ]);

  fromDb(campaignsRes.error, "Loading campaigns");
  fromDb(dealsRes.error, "Loading deals");
  fromDb(membersRes.error, "Loading workspace members");

  let todoTableMissing = false;
  let items: CalendarItemInputRow[] = [];
  if (itemsRes.error) {
    if (isMissingCalendarTable(itemsRes.error)) {
      console.error("[calendar] Missing calendar_items_thunder table:", itemsRes.error);
      todoTableMissing = true;
    } else {
      fromDb(itemsRes.error, "Loading calendar items");
    }
  } else {
    items = (itemsRes.data ?? []) as unknown as CalendarItemInputRow[];
  }

  const activities = activityRes.error
    ? []
    : ((activityRes.data ?? []) as unknown as CalendarActivityInput[]);

  const members = ((membersRes.data ?? []) as Array<{ user_id: string; full_name: string | null; email: string }>).map((m) => ({
    userId: m.user_id,
    name: m.full_name?.trim() || m.email.split("@")[0] || "Team member",
  }));
  const memberMap = new Map(members.map((m) => [m.userId, m.name]));

  const campaigns = (campaignsRes.data ?? []) as unknown as CalendarCampaignInput[];
  const deals = (dealsRes.data ?? []) as unknown as CalendarDealInput[];

  const events = buildCalendarEvents({
    workspaceId,
    campaigns,
    deals,
    items,
    activities,
    memberMap,
    rangeStart: startDate,
    rangeEnd: endDate,
    today,
    includeFinancialAmounts: canViewFinancials,
  });

  const campaignOptions = campaigns.map((c) => ({
    id: c.id,
    name: c.name,
    brandId: c.brand_id,
    brandName: one(c.brand)?.name?.trim() || null,
  }));

  const brandMap = new Map<string, string>();
  for (const c of campaignOptions) {
    if (c.brandId && c.brandName) brandMap.set(c.brandId, c.brandName);
  }
  const brands = Array.from(brandMap.entries())
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const campaignNameMap = new Map(campaignOptions.map((c) => [c.id, c.name]));
  const dealsForPayment = canEdit
    ? deals
        .filter((d) => {
          const st = one(d.stage);
          return st?.kind !== "dropped" && campaignNameMap.has(d.campaign_id);
        })
        .map((d) => {
          const inf = one(d.influencer);
          const creator = inf?.name?.trim() || (inf?.handle ? `@${inf.handle}` : "Creator");
          const campName = campaignNameMap.get(d.campaign_id) ?? "Campaign";
          return {
            id: d.id,
            label: `${creator} — ${campName}`,
            campaignId: d.campaign_id,
            paymentDueDate: d.payment_due_date,
            paymentStatus: d.payment_status ?? "pending",
          };
        })
    : [];

  return {
    monthKey,
    rangeStart: startDate,
    rangeEnd: endDate,
    days,
    today,
    events,
    campaigns: campaignOptions,
    brands,
    members,
    dealsForPayment,
    canViewFinancials,
    canEdit,
    todoTableMissing,
  };
}

export const calendarItemCreateSchema = z
  .object({
    item_type: z.enum(["todo", "planning", "content_deadline", "campaign_event"]).default("todo"),
    title: z.string().trim().min(1, "Title is required").max(160),
    due_date: z.iso.date("Valid start date is required"),
    end_date: z.preprocess((v) => (v === "" || v === undefined ? null : v), z.iso.date().nullable()).optional().default(null),
    due_time: z.preprocess((v) => (v === "" || v === undefined ? null : v), z.string().regex(/^\d{2}:\d{2}$/, "Time must be HH:MM").nullable()).optional().default(null),
    priority: z.enum(["low", "medium", "high"]).default("medium"),
    status: z.enum(["pending", "in_progress", "completed"]).default("pending"),
    campaign_id: z.preprocess((v) => (v === "" || v === undefined ? null : v), z.uuid().nullable()).optional().default(null),
    assigned_to: z.preprocess((v) => (v === "" || v === undefined ? null : v), z.uuid().nullable()).optional().default(null),
    notes: z.preprocess((v) => (v === "" || v === undefined ? null : v), z.string().trim().max(1000).nullable()).optional().default(null),
  })
  .refine((v) => !v.end_date || v.end_date >= v.due_date, {
    message: "End date must be on or after start date",
    path: ["end_date"],
  });

export const calendarItemUpdateSchema = z
  .object({
    item_type: z.enum(["todo", "planning", "content_deadline", "campaign_event"]).optional(),
    title: z.string().trim().min(1, "Title is required").max(160).optional(),
    due_date: z.iso.date().optional(),
    end_date: z.preprocess((v) => (v === "" ? null : v), z.iso.date().nullable()).optional(),
    due_time: z.preprocess((v) => (v === "" ? null : v), z.string().regex(/^\d{2}:\d{2}$/, "Time must be HH:MM").nullable()).optional(),
    priority: z.enum(["low", "medium", "high"]).optional(),
    status: z.enum(["pending", "in_progress", "completed"]).optional(),
    campaign_id: z.preprocess((v) => (v === "" ? null : v), z.uuid().nullable()).optional(),
    assigned_to: z.preprocess((v) => (v === "" ? null : v), z.uuid().nullable()).optional(),
    notes: z.preprocess((v) => (v === "" ? null : v), z.string().trim().max(1000).nullable()).optional(),
  })
  .refine((v) => !v.due_date || !v.end_date || v.end_date >= v.due_date, {
    message: "End date must be on or after start date",
    path: ["end_date"],
  });

export async function createCalendarItem(
  db: Db,
  workspaceId: string,
  userId: string,
  rawInput: unknown,
) {
  const role = await getMemberRole(db, workspaceId, userId);
  if (role === "viewer") {
    throw new ServiceError("Viewers cannot create calendar tasks or events.", "forbidden");
  }

  const parsed = calendarItemCreateSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ServiceError(parsed.error.issues[0].message, "validation");
  }

  const { data, error } = await db
    .from("calendar_items_thunder")
    .insert({
      workspace_id: workspaceId,
      created_by: userId,
      ...parsed.data,
    })
    .select("id")
    .single();

  if (error && isMissingCalendarTable(error)) {
    console.error("[calendar] Missing calendar_items_thunder table on create:", error);
    throw new ServiceError("Calendar tasks are temporarily unavailable. Please try again.", "db");
  }
  fromDb(error, "Creating calendar item");
  return data!.id as string;
}

export async function updateCalendarItem(
  db: Db,
  workspaceId: string,
  userId: string,
  itemId: string,
  rawInput: unknown,
) {
  const role = await getMemberRole(db, workspaceId, userId);
  if (role === "viewer") {
    throw new ServiceError("Viewers cannot modify calendar tasks or events.", "forbidden");
  }
  if (!z.uuid().safeParse(itemId).success) {
    throw new ServiceError("Calendar item not found", "not_found");
  }

  const parsed = calendarItemUpdateSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ServiceError(parsed.error.issues[0].message, "validation");
  }

  const { error } = await db
    .from("calendar_items_thunder")
    .update({ ...parsed.data, updated_at: new Date().toISOString() })
    .eq("workspace_id", workspaceId)
    .eq("id", itemId)
    .is("deleted_at", null);

  if (error && isMissingCalendarTable(error)) {
    console.error("[calendar] Missing calendar_items_thunder table on update/delete:", error);
    throw new ServiceError("Calendar tasks are temporarily unavailable. Please try again.", "db");
  }
  fromDb(error, "Updating calendar item");
}

export async function deleteCalendarItem(
  db: Db,
  workspaceId: string,
  userId: string,
  itemId: string,
) {
  const role = await getMemberRole(db, workspaceId, userId);
  if (role === "viewer") {
    throw new ServiceError("Viewers cannot delete calendar tasks or events.", "forbidden");
  }
  if (!z.uuid().safeParse(itemId).success) {
    throw new ServiceError("Calendar item not found", "not_found");
  }

  const { error } = await db
    .from("calendar_items_thunder")
    .update({ deleted_at: new Date().toISOString() })
    .eq("workspace_id", workspaceId)
    .eq("id", itemId)
    .is("deleted_at", null);

  if (error && isMissingCalendarTable(error)) {
    console.error("[calendar] Missing calendar_items_thunder table on update/delete:", error);
    throw new ServiceError("Calendar tasks are temporarily unavailable. Please try again.", "db");
  }
  fromDb(error, "Deleting calendar item");
}

export async function updateDealPaymentDeadline(
  db: Db,
  workspaceId: string,
  userId: string,
  rawInput: unknown,
) {
  const role = await getMemberRole(db, workspaceId, userId);
  if (role === "viewer") {
    throw new ServiceError("Viewers cannot edit payment deadlines.", "forbidden");
  }

  const schema = z.object({
    deal_id: z.uuid("Select a valid deal"),
    payment_due_date: z.iso.date("Enter a valid payment due date"),
  });
  const parsed = schema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ServiceError(parsed.error.issues[0].message, "validation");
  }

  const { error } = await db
    .from("deals_thunder")
    .update({ payment_due_date: parsed.data.payment_due_date })
    .eq("workspace_id", workspaceId)
    .eq("id", parsed.data.deal_id)
    .is("deleted_at", null);

  fromDb(error, "Updating payment deadline");
}
