export type ReminderBucket = "today" | "upcoming" | "overdue" | "completed" | "notes";

export type ReminderPriority = "low" | "medium" | "high";

export type ReminderStatus = "pending" | "in_progress" | "completed";

export type ReminderQuickPreset =
  | "later_today"
  | "tomorrow"
  | "in_2_days"
  | "in_3_days"
  | "next_week"
  | "custom"
  | "note";

export type SnoozePreset = "30m" | "1h" | "tomorrow" | "in_2_days" | "next_week" | "custom";

export type ReminderItem = {
  id: string;
  workspaceId: string;
  createdBy: string | null;
  createdByName: string | null;
  assignedTo: string | null;
  assignedToName: string | null;
  itemType: "reminder" | "note" | "todo";
  title: string;
  description: string | null;
  influencerId: string | null;
  influencerName: string | null;
  influencerHandle: string | null;
  influencerAvatar: string | null;
  campaignId: string | null;
  campaignName: string | null;
  dueDate: string | null;
  dueTime: string | null;
  scheduledAt: string | null;
  priority: ReminderPriority;
  status: ReminderStatus;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ReminderInfluencerOption = {
  id: string;
  name: string;
  handle: string | null;
  avatarUrl: string | null;
};

export type ReminderCampaignOption = {
  id: string;
  name: string;
};

export type ReminderMemberOption = {
  userId: string;
  name: string;
};

export type RemindersPayload = {
  items: ReminderItem[];
  badgeCount: number;
  currentUserId: string;
  canEdit: boolean;
  influencers: ReminderInfluencerOption[];
  campaigns: ReminderCampaignOption[];
  members: ReminderMemberOption[];
  tableMissing: boolean;
};

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function toLocalDateString(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function toLocalTimeString(d: Date): string {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function resolveScheduledDate(item: Pick<ReminderItem, "scheduledAt" | "dueDate" | "dueTime">): Date | null {
  if (item.scheduledAt) {
    const parsed = new Date(item.scheduledAt);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  if (item.dueDate) {
    const time = item.dueTime ?? "23:59";
    const parsed = new Date(`${item.dueDate}T${time}:00`);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return null;
}

export function classifyReminder(
  item: Pick<ReminderItem, "itemType" | "status" | "scheduledAt" | "dueDate" | "dueTime">,
  now: Date = new Date(),
): { bucket: ReminderBucket; isDueNow: boolean } {
  if (item.status === "completed") {
    return { bucket: "completed", isDueNow: false };
  }
  if (item.itemType === "note" || (!item.scheduledAt && !item.dueDate)) {
    return { bucket: "notes", isDueNow: false };
  }

  const scheduled = resolveScheduledDate(item);
  if (!scheduled) {
    return { bucket: "notes", isDueNow: false };
  }

  const todayStr = toLocalDateString(now);
  const schedStr = toLocalDateString(scheduled);
  const isDueNow = scheduled.getTime() <= now.getTime();

  if (schedStr < todayStr) {
    return { bucket: "overdue", isDueNow: true };
  }
  if (schedStr === todayStr) {
    return { bucket: isDueNow ? "overdue" : "today", isDueNow };
  }
  return { bucket: "upcoming", isDueNow: false };
}

export function countDueAndOverdueReminders(
  items: ReminderItem[],
  now: Date = new Date(),
): number {
  let count = 0;
  for (const item of items) {
    if (item.status === "completed") continue;
    const { bucket, isDueNow } = classifyReminder(item, now);
    if (bucket === "overdue" || (bucket === "today" && isDueNow)) {
      count++;
    }
  }
  return count;
}

export function computeQuickSchedule(
  preset: Exclude<ReminderQuickPreset, "custom" | "note">,
  now: Date = new Date(),
): { dueDate: string; dueTime: string; scheduledAt: string } {
  const target = new Date(now);
  if (preset === "later_today") {
    target.setHours(Math.min(22, Math.max(now.getHours() + 2, 17)), 0, 0, 0);
    if (target.getTime() <= now.getTime()) {
      target.setTime(now.getTime() + 60 * 60 * 1000);
    }
  } else if (preset === "tomorrow") {
    target.setDate(target.getDate() + 1);
    target.setHours(10, 0, 0, 0);
  } else if (preset === "in_2_days") {
    target.setDate(target.getDate() + 2);
    target.setHours(10, 0, 0, 0);
  } else if (preset === "in_3_days") {
    target.setDate(target.getDate() + 3);
    target.setHours(10, 0, 0, 0);
  } else if (preset === "next_week") {
    target.setDate(target.getDate() + 7);
    target.setHours(10, 0, 0, 0);
  }

  return {
    dueDate: toLocalDateString(target),
    dueTime: toLocalTimeString(target),
    scheduledAt: target.toISOString(),
  };
}

export function computeSnoozeSchedule(
  preset: Exclude<SnoozePreset, "custom">,
  now: Date = new Date(),
): { dueDate: string; dueTime: string; scheduledAt: string } {
  const target = new Date(now);
  if (preset === "30m") {
    target.setMinutes(target.getMinutes() + 30);
  } else if (preset === "1h") {
    target.setHours(target.getHours() + 1);
  } else if (preset === "tomorrow") {
    target.setDate(target.getDate() + 1);
    target.setHours(10, 0, 0, 0);
  } else if (preset === "in_2_days") {
    target.setDate(target.getDate() + 2);
    target.setHours(10, 0, 0, 0);
  } else if (preset === "next_week") {
    target.setDate(target.getDate() + 7);
    target.setHours(10, 0, 0, 0);
  }

  return {
    dueDate: toLocalDateString(target),
    dueTime: toLocalTimeString(target),
    scheduledAt: target.toISOString(),
  };
}
