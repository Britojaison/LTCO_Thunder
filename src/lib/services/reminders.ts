import "server-only";
import { z } from "zod";
import type { Db } from "@/lib/supabase/server";
import { ServiceError, fromDb } from "./errors";
import { getMemberRole } from "./imports";
import { loadCreatorCardImages } from "./influencers";
import {
  countDueAndOverdueReminders,
  type ReminderItem,
  type ReminderPriority,
  type ReminderStatus,
  type RemindersPayload,
} from "@/lib/reminders-types";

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

function one<T>(v: T | T[] | null | undefined): T | undefined {
  return Array.isArray(v) ? v[0] : (v ?? undefined);
}

type RawReminderRow = {
  id: string;
  workspace_id: string;
  created_by: string | null;
  assigned_to: string | null;
  item_type: string;
  title: string;
  notes: string | null;
  influencer_id?: string | null;
  campaign_id: string | null;
  due_date: string | null;
  due_time: string | null;
  scheduled_at?: string | null;
  priority: string;
  status: string;
  completed_at?: string | null;
  created_at: string;
  updated_at: string;
  influencer?:
    | { id: string; name: string; handle: string | null }
    | Array<{ id: string; name: string; handle: string | null }>
    | null;
  campaign?:
    | { id: string; name: string }
    | Array<{ id: string; name: string }>
    | null;
};

/**
 * Loads personal and assigned reminders/notes for `userId` in `workspaceId`,
 * enforcing workspace membership and personal-note privacy.
 */
export async function listMyReminders(
  db: Db,
  workspaceId: string,
  userId: string,
): Promise<RemindersPayload> {
  const role = await getMemberRole(db, workspaceId, userId).catch(() => "viewer" as const);
  const canEdit = role !== "viewer";

  const fullCols =
    "id, workspace_id, created_by, assigned_to, item_type, title, notes, influencer_id, campaign_id, due_date, due_time, scheduled_at, priority, status, completed_at, created_at, updated_at, influencer:influencers_thunder(id, name, handle), campaign:campaigns_thunder(id, name)";
  const legacyCols =
    "id, workspace_id, created_by, assigned_to, item_type, title, notes, campaign_id, due_date, due_time, priority, status, created_at, updated_at, campaign:campaigns_thunder(id, name)";

  const [membersRes, campaignsRes, influencersRes] = await Promise.all([
    db
      .from("workspace_members_thunder")
      .select("user_id, full_name, email")
      .eq("workspace_id", workspaceId)
      .order("joined_at"),
    db
      .from("campaigns_thunder")
      .select("id, name")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .neq("status", "archived")
      .order("created_at", { ascending: false })
      .limit(100),
    db
      .from("influencers_thunder")
      .select("id, name, handle")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("name")
      .limit(120),
  ]);

  fromDb(membersRes.error, "Loading workspace members");
  fromDb(campaignsRes.error, "Loading campaigns");
  fromDb(influencersRes.error, "Loading influencers");

  const runItemsQuery = (cols: string, types: string[]) =>
    db
      .from("calendar_items_thunder")
      .select(cols)
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .in("item_type", types)
      .or(`created_by.eq.${userId},assigned_to.eq.${userId}`)
      .order("due_date", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: false })
      .limit(150);

  const firstRes = await runItemsQuery(fullCols, ["reminder", "note", "todo"]);
  let itemsData = firstRes.data as unknown as RawReminderRow[] | null;
  let itemsError = firstRes.error;

  if (itemsError && /column .* does not exist/i.test(itemsError.message ?? "")) {
    const fallbackRes = await runItemsQuery(legacyCols, ["todo"]);
    itemsData = fallbackRes.data as unknown as RawReminderRow[] | null;
    itemsError = fallbackRes.error;
  }

  let tableMissing = false;
  let rawRows: RawReminderRow[] = [];
  if (itemsError) {
    if (isMissingCalendarTable(itemsError)) {
      console.error("[reminders] Missing calendar_items_thunder table/columns:", itemsError);
      tableMissing = true;
    } else {
      fromDb(itemsError, "Loading reminders");
    }
  } else {
    rawRows = itemsData ?? [];
  }

  const members = (
    (membersRes.data ?? []) as Array<{ user_id: string; full_name: string | null; email: string }>
  ).map((m) => ({
    userId: m.user_id,
    name: m.full_name?.trim() || m.email.split("@")[0] || "Team member",
  }));
  const memberMap = new Map(members.map((m) => [m.userId, m.name]));

  const infRows = (influencersRes.data ?? []) as Array<{
    id: string;
    name: string;
    handle: string | null;
  }>;
  const infIds = [
    ...new Set([
      ...infRows.map((i) => i.id),
      ...rawRows.map((r) => r.influencer_id).filter((id): id is string => Boolean(id)),
    ]),
  ];
  const images = infIds.length
    ? await loadCreatorCardImages(db, workspaceId, infIds).catch(() => ({} as Record<string, { portrait?: string; instagram?: string }>))
    : ({} as Record<string, { portrait?: string; instagram?: string }>);

  const items: ReminderItem[] = rawRows.map((r) => {
    const inf = one(r.influencer);
    const camp = one(r.campaign);
    const infId = r.influencer_id ?? inf?.id ?? null;
    const img = infId ? images[infId] : undefined;
    return {
      id: r.id,
      workspaceId: r.workspace_id,
      createdBy: r.created_by,
      createdByName: r.created_by ? memberMap.get(r.created_by) ?? null : null,
      assignedTo: r.assigned_to,
      assignedToName: r.assigned_to ? memberMap.get(r.assigned_to) ?? null : null,
      itemType:
        r.item_type === "note"
          ? "note"
          : r.item_type === "todo"
            ? "todo"
            : "reminder",
      title: r.title,
      description: r.notes,
      influencerId: infId,
      influencerName: inf?.name ?? null,
      influencerHandle: inf?.handle ?? null,
      influencerAvatar: img?.portrait || img?.instagram || null,
      campaignId: r.campaign_id ?? camp?.id ?? null,
      campaignName: camp?.name ?? null,
      dueDate: r.due_date,
      dueTime: r.due_time,
      scheduledAt: r.scheduled_at ?? null,
      priority: (r.priority as ReminderPriority) || "medium",
      status: (r.status as ReminderStatus) || "pending",
      completedAt: r.completed_at ?? null,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  });

  const badgeCount = countDueAndOverdueReminders(items);

  return {
    items,
    badgeCount,
    currentUserId: userId,
    canEdit,
    influencers: infRows.map((i) => ({
      id: i.id,
      name: i.name,
      handle: i.handle,
      avatarUrl: images[i.id]?.portrait || images[i.id]?.instagram || null,
    })),
    campaigns: (campaignsRes.data ?? []) as Array<{ id: string; name: string }>,
    members,
    tableMissing,
  };
}

export const createReminderSchema = z
  .object({
    mode: z.enum(["reminder", "note"]).default("reminder"),
    title: z.string().trim().min(1, "Title is required").max(160),
    description: z.preprocess(
      (v) => (v === "" || v === undefined ? null : v),
      z.string().trim().max(2000).nullable(),
    ).optional().default(null),
    due_date: z.preprocess(
      (v) => (v === "" || v === undefined ? null : v),
      z.iso.date().nullable(),
    ).optional().default(null),
    due_time: z.preprocess(
      (v) => (v === "" || v === undefined ? null : v),
      z.string().regex(/^\d{2}:\d{2}$/, "Time must be HH:MM").nullable(),
    ).optional().default(null),
    scheduled_at: z.preprocess(
      (v) => (v === "" || v === undefined ? null : v),
      z.string().nullable(),
    ).optional().default(null),
    influencer_id: z.preprocess(
      (v) => (v === "" || v === undefined ? null : v),
      z.uuid().nullable(),
    ).optional().default(null),
    campaign_id: z.preprocess(
      (v) => (v === "" || v === undefined ? null : v),
      z.uuid().nullable(),
    ).optional().default(null),
    assigned_to: z.preprocess(
      (v) => (v === "" || v === undefined ? null : v),
      z.uuid().nullable(),
    ).optional().default(null),
    priority: z.enum(["low", "medium", "high"]).default("medium"),
  })
  .refine((v) => v.mode === "note" || Boolean(v.due_date || v.scheduled_at), {
    message: "Select a reminder date and time, or save as a note.",
    path: ["due_date"],
  });

export const updateReminderSchema = z.object({
  mode: z.enum(["reminder", "note"]).optional(),
  title: z.string().trim().min(1, "Title is required").max(160).optional(),
  description: z.preprocess((v) => (v === "" ? null : v), z.string().trim().max(2000).nullable()).optional(),
  due_date: z.preprocess((v) => (v === "" ? null : v), z.iso.date().nullable()).optional(),
  due_time: z.preprocess((v) => (v === "" ? null : v), z.string().regex(/^\d{2}:\d{2}$/).nullable()).optional(),
  scheduled_at: z.preprocess((v) => (v === "" ? null : v), z.string().nullable()).optional(),
  influencer_id: z.preprocess((v) => (v === "" ? null : v), z.uuid().nullable()).optional(),
  campaign_id: z.preprocess((v) => (v === "" ? null : v), z.uuid().nullable()).optional(),
  assigned_to: z.preprocess((v) => (v === "" ? null : v), z.uuid().nullable()).optional(),
  priority: z.enum(["low", "medium", "high"]).optional(),
  status: z.enum(["pending", "in_progress", "completed"]).optional(),
});

async function assertWorkspaceEntities(
  db: Db,
  workspaceId: string,
  refs: { assignedTo?: string | null; influencerId?: string | null; campaignId?: string | null },
) {
  if (refs.assignedTo) {
    const { data, error } = await db
      .from("workspace_members_thunder")
      .select("user_id")
      .eq("workspace_id", workspaceId)
      .eq("user_id", refs.assignedTo)
      .maybeSingle();
    fromDb(error, "Validating assignee");
    if (!data) throw new ServiceError("Assigned team member does not belong to this workspace.", "validation");
  }
  if (refs.influencerId) {
    const { data, error } = await db
      .from("influencers_thunder")
      .select("id")
      .eq("workspace_id", workspaceId)
      .eq("id", refs.influencerId)
      .is("deleted_at", null)
      .maybeSingle();
    fromDb(error, "Validating influencer");
    if (!data) throw new ServiceError("Selected influencer does not belong to this workspace.", "validation");
  }
  if (refs.campaignId) {
    const { data, error } = await db
      .from("campaigns_thunder")
      .select("id")
      .eq("workspace_id", workspaceId)
      .eq("id", refs.campaignId)
      .is("deleted_at", null)
      .maybeSingle();
    fromDb(error, "Validating campaign");
    if (!data) throw new ServiceError("Selected campaign does not belong to this workspace.", "validation");
  }
}

export async function createReminder(
  db: Db,
  workspaceId: string,
  userId: string,
  rawInput: unknown,
): Promise<string> {
  const role = await getMemberRole(db, workspaceId, userId);
  if (role === "viewer") {
    throw new ServiceError("Viewers cannot create reminders or notes.", "forbidden");
  }

  const parsed = createReminderSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ServiceError(parsed.error.issues[0].message, "validation");
  }

  const v = parsed.data;
  await assertWorkspaceEntities(db, workspaceId, {
    assignedTo: v.assigned_to,
    influencerId: v.influencer_id,
    campaignId: v.campaign_id,
  });

  const isNote = v.mode === "note";
  const scheduledAt =
    isNote
      ? null
      : v.scheduled_at ??
        (v.due_date ? new Date(`${v.due_date}T${v.due_time ?? "10:00"}:00`).toISOString() : null);

  const { data, error } = await db
    .from("calendar_items_thunder")
    .insert({
      workspace_id: workspaceId,
      created_by: userId,
      assigned_to: v.assigned_to ?? userId,
      item_type: isNote ? "note" : "reminder",
      title: v.title,
      notes: v.description,
      influencer_id: v.influencer_id,
      campaign_id: v.campaign_id,
      due_date: isNote ? null : v.due_date,
      due_time: isNote ? null : v.due_time,
      scheduled_at: scheduledAt,
      priority: v.priority,
      status: "pending",
    })
    .select("id")
    .single();

  if (error && isMissingCalendarTable(error)) {
    console.error("[reminders] Missing calendar_items_thunder table during create:", error);
    throw new ServiceError(
      "Reminders are temporarily unavailable. Please try again.",
      "db",
    );
  }
  fromDb(error, "Saving reminder");
  return data!.id as string;
}

export async function updateReminder(
  db: Db,
  workspaceId: string,
  userId: string,
  id: string,
  rawInput: unknown,
): Promise<void> {
  const role = await getMemberRole(db, workspaceId, userId);
  if (role === "viewer") {
    throw new ServiceError("Viewers cannot modify reminders or notes.", "forbidden");
  }
  if (!z.uuid().safeParse(id).success) {
    throw new ServiceError("Reminder not found", "not_found");
  }

  const parsed = updateReminderSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ServiceError(parsed.error.issues[0].message, "validation");
  }

  const { data: existing, error: fetchErr } = await db
    .from("calendar_items_thunder")
    .select("id, created_by, assigned_to, item_type")
    .eq("workspace_id", workspaceId)
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle();
  fromDb(fetchErr, "Loading reminder");
  if (!existing) throw new ServiceError("Reminder not found", "not_found");
  if (existing.created_by !== userId && existing.assigned_to !== userId) {
    throw new ServiceError("You do not have permission to edit this reminder.", "forbidden");
  }

  const v = parsed.data;
  await assertWorkspaceEntities(db, workspaceId, {
    assignedTo: v.assigned_to,
    influencerId: v.influencer_id,
    campaignId: v.campaign_id,
  });

  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (v.mode !== undefined) patch.item_type = v.mode === "note" ? "note" : "reminder";
  if (v.title !== undefined) patch.title = v.title;
  if (v.description !== undefined) patch.notes = v.description;
  if (v.influencer_id !== undefined) patch.influencer_id = v.influencer_id;
  if (v.campaign_id !== undefined) patch.campaign_id = v.campaign_id;
  if (v.assigned_to !== undefined) patch.assigned_to = v.assigned_to;
  if (v.priority !== undefined) patch.priority = v.priority;
  if (v.due_date !== undefined) patch.due_date = v.due_date;
  if (v.due_time !== undefined) patch.due_time = v.due_time;
  if (v.scheduled_at !== undefined) patch.scheduled_at = v.scheduled_at;
  if (v.status !== undefined) {
    patch.status = v.status;
    patch.completed_at = v.status === "completed" ? new Date().toISOString() : null;
  }

  const { error } = await db
    .from("calendar_items_thunder")
    .update(patch)
    .eq("workspace_id", workspaceId)
    .eq("id", id)
    .is("deleted_at", null);

  fromDb(error, "Updating reminder");
}

export async function deleteReminder(
  db: Db,
  workspaceId: string,
  userId: string,
  id: string,
): Promise<void> {
  const role = await getMemberRole(db, workspaceId, userId);
  if (role === "viewer") {
    throw new ServiceError("Viewers cannot delete reminders or notes.", "forbidden");
  }
  if (!z.uuid().safeParse(id).success) {
    throw new ServiceError("Reminder not found", "not_found");
  }

  const { data: existing, error: fetchErr } = await db
    .from("calendar_items_thunder")
    .select("id, created_by, assigned_to")
    .eq("workspace_id", workspaceId)
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle();
  fromDb(fetchErr, "Loading reminder");
  if (!existing) throw new ServiceError("Reminder not found", "not_found");
  if (existing.created_by !== userId && existing.assigned_to !== userId) {
    throw new ServiceError("You do not have permission to delete this reminder.", "forbidden");
  }

  const { error } = await db
    .from("calendar_items_thunder")
    .update({ deleted_at: new Date().toISOString() })
    .eq("workspace_id", workspaceId)
    .eq("id", id)
    .is("deleted_at", null);

  fromDb(error, "Deleting reminder");
}
