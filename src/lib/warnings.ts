import { inr } from "@/lib/format";

export type NavbarWarningItem = {
  key: string;
  label: string;
  value: string;
  href: string;
  severity: "red" | "amber";
};

export type AttentionSummaryInput = {
  overdueDeliverables: number;
  overdueHref: string;
  pendingPayoutCount: number;
  pendingPayoutAmount: number | null;
  campaignsAwaitingClosure: number;
  overdueTasksCount?: number;
  overduePaymentsCount?: number;
  pendingRemindersCount?: number;
};

export function buildNavbarWarnings(attention: AttentionSummaryInput): NavbarWarningItem[] {
  const items: NavbarWarningItem[] = [];

  if (attention.overdueDeliverables > 0) {
    items.push({
      key: "overdue",
      label: "Overdue deliverables",
      value: String(attention.overdueDeliverables),
      href: attention.overdueHref,
      severity: "red",
    });
  }

  if (attention.pendingPayoutCount > 0) {
    items.push({
      key: "payouts",
      label: "Pending payouts",
      value:
        attention.pendingPayoutAmount !== null
          ? inr(attention.pendingPayoutAmount)
          : `${attention.pendingPayoutCount} ${attention.pendingPayoutCount === 1 ? "deal" : "deals"}`,
      href: "/campaigns",
      severity: "amber",
    });
  }

  if (attention.campaignsAwaitingClosure > 0) {
    items.push({
      key: "closure",
      label: "Campaigns awaiting closure",
      value: String(attention.campaignsAwaitingClosure),
      href: "/campaigns?status=pending_closure",
      severity: "amber",
    });
  }

  if ((attention.overdueTasksCount ?? 0) > 0) {
    items.push({
      key: "tasks",
      label: "Overdue tasks",
      value: String(attention.overdueTasksCount),
      href: "/calendar",
      severity: "red",
    });
  }

  if ((attention.overduePaymentsCount ?? 0) > 0) {
    items.push({
      key: "overdue_payments",
      label: "Overdue payments",
      value: String(attention.overduePaymentsCount),
      href: "/calendar",
      severity: "red",
    });
  }

  if ((attention.pendingRemindersCount ?? 0) > 0) {
    items.push({
      key: "reminders",
      label: "Pending reminders",
      value: String(attention.pendingRemindersCount),
      href: "/calendar",
      severity: "amber",
    });
  }

  return items;
}
