import { z } from "zod";
import { computeRowFinancials } from "@/lib/import/financial-calc";
import { isValidInvoiceUrl } from "@/lib/import/payment-status";
import type { Db } from "@/lib/supabase/server";
import { ServiceError, fromDb } from "./errors";
import { loadCreatorCardImages } from "./influencers";
import { BUCKET } from "./storage";

/** Deal services: one deal = one influencer in one campaign. Holds the money. */

const one = <T,>(v: T | T[] | null | undefined): T | undefined => (Array.isArray(v) ? v[0] : v ?? undefined);
const money = z.preprocess(
  (v) => (v === "" || v === null || v === undefined ? null : Number(String(v).replace(/[₹, ]/g, ""))),
  z.number().nonnegative("Amounts can't be negative").max(1e10).nullable(),
);
const optDate = z.preprocess((v) => (v === "" || v === undefined ? null : v), z.iso.date().nullable());
const count = z.coerce.number().int().min(0).max(1000).default(0);

export type RateStats = Partial<Record<"reel" | "story" | "carousel" | "collab", { latest: number; on: string; deals: number }>> & { all?: { latest_payout: number; on: string; deals: number } };

export const PAYMENT_STATUSES = ["pending", "partly_paid", "paid"] as const;
export const CONTACT_CHANNELS = ["call", "whatsapp", "email", "instagram_dm", "other"] as const;

export type DealRow = {
  id: string; stage_id: string | null; position: number; owner_id: string | null;
  deliverables: { format: string; count: number }[]; product: string | null;
  client_price: number | null; payout: number | null; margin: number | null; margin_pct: number | null;
  due_date: string | null; posting_date: string | null; payment_status: string; payment_due_date: string | null;
  invoice_path: string | null;
  influencer: { id: string; name: string; handle: string; followers: number | null; city: string | null } | undefined;
  owner: { full_name: string | null; email: string } | undefined;
};

const DEAL_LIST = `id, stage_id, position, owner_id, deliverables, product, client_price, payout, margin, margin_pct, due_date, posting_date,
  payment_status, payment_due_date, invoice_path,
  influencer:influencers_thunder(id, name, handle, followers, city),
  owner:workspace_members_thunder(full_name, email)`;

function shapeDeal(d: Record<string, unknown>): DealRow {
  return {
    ...(d as unknown as DealRow),
    deliverables: z.array(z.object({ format: z.string(), count: z.number() })).catch([]).parse(d.deliverables),
    influencer: one(d.influencer as DealRow["influencer"] | DealRow["influencer"][]),
    owner: one(d.owner as DealRow["owner"] | DealRow["owner"][]),
  };
}

export const MAX_PIPELINE_BOARDS = 8;

export type Stage = { id: string; name: string; position: number; kind: "open" | "done" | "dropped" };

export async function listStages(db: Db, workspaceId: string) {
  const { data, error } = await db.from("pipeline_stages_thunder").select("id, name, position, kind")
    .eq("workspace_id", workspaceId).is("deleted_at", null).order("position");
  fromDb(error, "Loading stages");
  const stages = (data ?? []) as Stage[];
  if (stages.length > MAX_PIPELINE_BOARDS) {
    const negotiating = stages.find((s) => s.name === "Negotiating");
    if (negotiating) {
      const fallback = stages.find((s) => s.name === "Contacted") ?? stages.find((s) => s.id !== negotiating.id);
      if (fallback) {
        const { error: moveErr } = await db.from("deals_thunder")
          .update({ stage_id: fallback.id })
          .eq("workspace_id", workspaceId)
          .eq("stage_id", negotiating.id)
          .is("deleted_at", null);
        fromDb(moveErr, "Moving creators from Negotiating stage");
        const { error: delErr } = await db.from("pipeline_stages_thunder")
          .update({ deleted_at: new Date().toISOString() })
          .eq("workspace_id", workspaceId)
          .eq("id", negotiating.id)
          .is("deleted_at", null);
        fromDb(delErr, "Removing Negotiating stage");
        return stages.filter((s) => s.id !== negotiating.id);
      }
    }
  }
  return stages;
}

export type PipelineCreator = { id: string; name: string; handle: string; followers: number | null; avatarUrl?: string };

export async function listPipelineCreators(db: Db, workspaceId: string, extraIds: string[] = []): Promise<{
  creators: PipelineCreator[];
  avatarUrls: Record<string, string>;
}> {
  const { data, error } = await db.from("influencers_thunder")
    .select("id, name, handle, followers")
    .eq("workspace_id", workspaceId)
    .eq("is_blacklisted", false)
    .is("deleted_at", null)
    .order("followers", { ascending: false, nullsFirst: false })
    .order("name")
    .limit(80);
  fromDb(error, "Loading creators");
  const rows = (data ?? []) as { id: string; name: string; handle: string; followers: number | null }[];
  const allIds = [...new Set([...rows.map((r) => r.id), ...extraIds.filter(Boolean)])];
  const images = await loadCreatorCardImages(db, workspaceId, allIds);
  const avatarUrls: Record<string, string> = {};
  for (const [id, img] of Object.entries(images)) {
    const src = img.portrait || img.instagram;
    if (src) avatarUrls[id] = src;
  }
  const creators = rows.map((r) => ({ ...r, avatarUrl: avatarUrls[r.id] }));
  return { creators, avatarUrls };
}

export async function listMembers(db: Db, workspaceId: string) {
  const { data, error } = await db.from("workspace_members_thunder").select("user_id, full_name, email").eq("workspace_id", workspaceId).order("full_name");
  fromDb(error, "Loading team");
  return (data ?? []) as { user_id: string; full_name: string | null; email: string }[];
}

export type DealFilters = { stage?: string; owner?: string; payment?: string };

export async function listDeals(db: Db, workspaceId: string, campaignId: string, f: DealFilters = {}) {
  let q = db.from("deals_thunder").select(DEAL_LIST)
    .eq("workspace_id", workspaceId).eq("campaign_id", campaignId).is("deleted_at", null)
    .order("position").order("created_at");
  if (f.stage && z.uuid().safeParse(f.stage).success) q = q.eq("stage_id", f.stage);
  if (f.owner && z.uuid().safeParse(f.owner).success) q = q.eq("owner_id", f.owner);
  if (f.payment && (PAYMENT_STATUSES as readonly string[]).includes(f.payment)) q = q.eq("payment_status", f.payment);
  const { data, error } = await q;
  fromDb(error, "Loading deals");
  return (data ?? []).map(shapeDeal);
}

export async function getDeal(db: Db, workspaceId: string, dealId: string) {
  if (!z.uuid().safeParse(dealId).success) throw new ServiceError("Deal not found", "not_found");
  const { data, error } = await db.from("deals_thunder")
    .select(`*, influencer:influencers_thunder(id, name, handle, followers, city, phone, whatsapp, email, rate_reel, rate_story, rate_carousel, rate_collab, rate_stats),
      campaign:campaigns_thunder(id, name, brand_id, deliverables, brand:brands_thunder(name))`)
    .eq("workspace_id", workspaceId).eq("id", dealId).is("deleted_at", null).maybeSingle();
  fromDb(error, "Loading deal");
  if (!data) throw new ServiceError("Deal not found", "not_found");
  const campaign = one(data.campaign as unknown as { id: string; name: string; brand_id: string; deliverables: unknown; brand: { name: string } | { name: string }[] });
  return {
    ...data,
    deliverables: z.array(z.object({ format: z.string(), count: z.number() })).catch([]).parse(data.deliverables),
    influencer: one(data.influencer as unknown as Record<string, unknown>) as {
      id: string; name: string; handle: string; followers: number | null; city: string | null; phone: string | null; whatsapp: string | null;
      email: string | null; rate_reel: number | null; rate_story: number | null; rate_carousel: number | null; rate_collab: number | null;
      rate_stats: RateStats;
    },
    campaign: campaign && {
      id: campaign.id, name: campaign.name, brand_id: campaign.brand_id, brand: one(campaign.brand)?.name ?? "",
      deliverables: z.array(z.object({ format: z.string(), count: z.number() })).catch([]).parse(campaign.deliverables),
    },
  };
}

// ── Updates ──────────────────────────────────────────────────
const productField = z.preprocess(
  (v) => (typeof v === "string" ? (v.trim() === "" ? null : v.trim().replace(/\s+/g, " ")) : v ?? null),
  z.string().max(120, "Product name is too long").nullable(),
);

/** Products already used for this brand (suggestions). */
export async function brandProducts(db: Db, workspaceId: string, brandId: string) {
  const { data, error } = await db.from("brand_products_thunder").select("product").eq("workspace_id", workspaceId).eq("brand_id", brandId);
  fromDb(error, "Loading products");
  return [...new Set((data ?? []).map((r) => r.product as string))].sort((a, b) => a.localeCompare(b));
}

/** Inline edit from the campaign table. */
export async function updateDealProduct(db: Db, workspaceId: string, dealId: string, product: unknown) {
  const p = productField.safeParse(product);
  if (!p.success) throw new ServiceError(p.error.issues[0].message, "validation");
  const { error } = await db.from("deals_thunder").update({ product: p.data }).eq("workspace_id", workspaceId).eq("id", dealId);
  fromDb(error, "Saving product");
}

export const dealInput = z.object({
  stage_id: z.uuid(),
  owner_id: z.preprocess((v) => (v === "" ? null : v), z.uuid().nullable()),
  deliv_reel: count, deliv_story: count, deliv_carousel: count, deliv_collab: count,
  client_price: money, payout: money, barter_value: money,
  due_date: optDate, posting_date: optDate,
  usage_rights_days: z.preprocess((v) => (v === "" || v === undefined ? null : Number(v)), z.number().int().min(0).max(3650).nullable()),
  product: productField,
});

export async function updateDeal(db: Db, workspaceId: string, dealId: string, input: unknown) {
  const p = dealInput.safeParse(input);
  if (!p.success) throw new ServiceError(p.error.issues[0].message, "validation");
  const { deliv_reel, deliv_story, deliv_carousel, deliv_collab, ...rest } = p.data;
  const deliverables = ([["reel", deliv_reel], ["story", deliv_story], ["carousel", deliv_carousel], ["collab", deliv_collab]] as const)
    .filter(([, n]) => n > 0).map(([format, count]) => ({ format, count }));
  const { error } = await db.from("deals_thunder").update({ ...rest, deliverables }).eq("workspace_id", workspaceId).eq("id", dealId);
  fromDb(error, "Saving deal");
}

export const paymentInput = z.object({
  invoice_amount: money, gst_amount: money, tds_amount: money,
  payment_due_date: optDate, paid_on: optDate,
  amount_paid: z.preprocess((v) => (v === "" || v === null || v === undefined ? 0 : Number(String(v).replace(/[₹, ]/g, ""))), z.number().nonnegative()),
});

/** Net payable to the influencer = invoice + GST − TDS. */
export function netPayable(p: { invoice_amount: number | null; gst_amount: number | null; tds_amount: number | null }) {
  if (p.invoice_amount === null) return null;
  return Math.round((p.invoice_amount + (p.gst_amount ?? 0) - (p.tds_amount ?? 0)) * 100) / 100;
}

/** Payment status follows the amounts: nothing paid → Pending, part → Partly paid, all → Paid. */
export function derivePaymentStatus(net: number | null, paid: number) {
  if (paid <= 0) return "pending";
  if (net !== null && paid + 0.005 < net) return "partly_paid";
  return "paid";
}

export async function updatePayment(db: Db, workspaceId: string, dealId: string, input: unknown) {
  const p = paymentInput.safeParse(input);
  if (!p.success) throw new ServiceError(p.error.issues[0].message, "validation");
  const v = p.data;
  const net = netPayable(v);
  if (net !== null && net < 0) throw new ServiceError("TDS can't be more than the invoice plus GST.", "validation");
  const status = derivePaymentStatus(net, v.amount_paid);
  const paid_on = status === "paid" ? v.paid_on ?? new Date().toISOString().slice(0, 10) : v.paid_on;
  const { error } = await db.from("deals_thunder").update({ ...v, paid_on, payment_status: status }).eq("workspace_id", workspaceId).eq("id", dealId);
  fromDb(error, "Saving payment");
  return status;
}

/** Moves a deal to another stage (drag and drop or stage picker). New position = end of column. */
export async function moveDeal(db: Db, workspaceId: string, dealId: string, stageId: string) {
  if (!z.uuid().safeParse(dealId).success || !z.uuid().safeParse(stageId).success) throw new ServiceError("Invalid move", "validation");
  const { error } = await db.from("deals_thunder")
    .update({ stage_id: stageId, position: Math.floor(Date.now() / 1000) })
    .eq("workspace_id", workspaceId).eq("id", dealId);
  if (error?.code === "23503") throw new ServiceError("That stage no longer exists.", "validation");
  fromDb(error, "Moving deal");
}

/** Creates a new pipeline stage board, optionally right after another board. */
export async function createStage(db: Db, workspaceId: string, rawName: string, afterStageId?: string): Promise<Stage> {
  const name = rawName.trim().replace(/\s+/g, " ");
  if (!name) throw new ServiceError("Enter a board name.", "validation");
  if (name.length > 50) throw new ServiceError("Board name must be 50 characters or fewer.", "validation");
  const existing = await listStages(db, workspaceId);
  if (existing.length >= MAX_PIPELINE_BOARDS) {
    throw new ServiceError(`Maximum ${MAX_PIPELINE_BOARDS} boards allowed. Delete a board first.`, "validation");
  }
  if (existing.some((s) => s.name.toLowerCase() === name.toLowerCase())) {
    throw new ServiceError(`A board named "${name}" already exists.`, "validation");
  }
  const afterIndex = afterStageId ? existing.findIndex((s) => s.id === afterStageId) : -1;
  const insertAt = afterIndex >= 0 ? afterIndex + 1 : existing.length;
  for (let i = 0; i < existing.length; i++) {
    const nextPos = i < insertAt ? i : i + 1;
    if (existing[i]!.position !== nextPos) {
      const { error } = await db.from("pipeline_stages_thunder")
        .update({ position: nextPos })
        .eq("workspace_id", workspaceId)
        .eq("id", existing[i]!.id);
      fromDb(error, "Reordering boards");
    }
  }
  const { data, error } = await db.from("pipeline_stages_thunder")
    .insert({ workspace_id: workspaceId, name, position: insertAt, kind: "open" })
    .select("id, name, position, kind")
    .single();
  fromDb(error, "Creating board");
  return data as Stage;
}

/** Soft-deletes a pipeline board and moves any deals in it to a neighbouring board. */
export async function deleteStage(db: Db, workspaceId: string, stageId: string) {
  if (!z.uuid().safeParse(stageId).success) throw new ServiceError("Invalid board", "validation");
  const existing = await listStages(db, workspaceId);
  const idx = existing.findIndex((s) => s.id === stageId);
  if (idx < 0) throw new ServiceError("Board not found.", "not_found");
  if (existing.length <= 1) throw new ServiceError("Keep at least one board in the pipeline.", "validation");
  const fallback = existing[idx - 1] ?? existing[idx + 1]!;
  const { error: moveErr } = await db.from("deals_thunder")
    .update({ stage_id: fallback.id })
    .eq("workspace_id", workspaceId)
    .eq("stage_id", stageId)
    .is("deleted_at", null);
  fromDb(moveErr, "Moving creators from deleted board");
  const { error } = await db.from("pipeline_stages_thunder")
    .update({ deleted_at: new Date().toISOString() })
    .eq("workspace_id", workspaceId)
    .eq("id", stageId)
    .is("deleted_at", null);
  fromDb(error, "Deleting board");
}

/** Adds an influencer to a campaign directly in the target stage (or moves them if already in it). */
export async function addDealToStage(
  db: Db,
  workspaceId: string,
  userId: string,
  campaignId: string,
  influencerId: string,
  stageId: string,
): Promise<{ dealId: string; created: boolean }> {
  if (!z.uuid().safeParse(campaignId).success || !z.uuid().safeParse(influencerId).success || !z.uuid().safeParse(stageId).success) {
    throw new ServiceError("Invalid target board", "validation");
  }
  const { data: existing, error: findErr } = await db.from("deals_thunder")
    .select("id")
    .eq("workspace_id", workspaceId)
    .eq("campaign_id", campaignId)
    .eq("influencer_id", influencerId)
    .is("deleted_at", null)
    .maybeSingle();
  fromDb(findErr, "Checking campaign creator");
  if (existing) {
    await moveDeal(db, workspaceId, existing.id, stageId);
    return { dealId: existing.id, created: false };
  }
  const { data, error } = await db.from("deals_thunder")
    .insert({
      workspace_id: workspaceId,
      campaign_id: campaignId,
      influencer_id: influencerId,
      stage_id: stageId,
      owner_id: userId,
      created_by: userId,
      position: Math.floor(Date.now() / 1000),
    })
    .select("id")
    .single();
  if (error?.code === "23503") throw new ServiceError("That board or creator no longer exists.", "validation");
  fromDb(error, "Adding creator to board");
  return { dealId: data!.id, created: true };
}

export async function removeDeal(db: Db, workspaceId: string, dealId: string) {
  const { error } = await db.from("deals_thunder").update({ deleted_at: new Date().toISOString() }).eq("workspace_id", workspaceId).eq("id", dealId);
  fromDb(error, "Removing deal");
}

// ── Contact log ──────────────────────────────────────────────
export async function listContacts(db: Db, workspaceId: string, dealId: string) {
  const { data, error } = await db.from("contact_logs_thunder").select("id, channel, note, contacted_at, member_id")
    .eq("workspace_id", workspaceId).eq("deal_id", dealId).order("contacted_at", { ascending: false });
  fromDb(error, "Loading contact log");
  return data ?? [];
}

export const contactInput = z.object({
  channel: z.enum(CONTACT_CHANNELS),
  note: z.string().trim().max(2000).optional(),
  contacted_on: z.preprocess((v) => (v === "" || v === undefined ? undefined : v), z.iso.date().optional()),
});

export async function addContact(db: Db, workspaceId: string, userId: string, dealId: string, input: unknown) {
  const p = contactInput.safeParse(input);
  if (!p.success) throw new ServiceError(p.error.issues[0].message, "validation");
  const { contacted_on, ...rest } = p.data;
  const when = contacted_on && contacted_on !== new Date().toISOString().slice(0, 10) ? `${contacted_on}T12:00:00+05:30` : new Date().toISOString();
  const { error } = await db.from("contact_logs_thunder").insert({ ...rest, workspace_id: workspaceId, deal_id: dealId, member_id: userId, contacted_at: when });
  fromDb(error, "Saving contact");
}

// ── Files (contract, invoice): browser uploads straight to storage with a signed URL ──
export const DEAL_FILE_KINDS = ["contract", "invoice"] as const;
const DOC_TYPES: Record<string, string> = { "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
export const MAX_DOC_BYTES = 10 * 1024 * 1024;

export async function createDealUpload(db: Db, workspaceId: string, dealId: string, kind: string, contentType: string, size: number) {
  if (!(DEAL_FILE_KINDS as readonly string[]).includes(kind)) throw new ServiceError("Unknown file type", "validation");
  const ext = DOC_TYPES[contentType];
  if (!ext) throw new ServiceError("Upload a PDF or an image (PNG, JPG, WebP).", "validation");
  if (size > MAX_DOC_BYTES) throw new ServiceError("Files must be under 10 MB.", "validation");
  const path = `${workspaceId}/deals/${dealId}/${kind}-${Date.now()}.${ext}`;
  const { data, error } = await db.storage.from(BUCKET).createSignedUploadUrl(path);
  if (error || !data) throw new ServiceError(`Couldn't start upload: ${error?.message ?? "unknown error"}`);
  return { path, token: data.token };
}

export async function attachDealFile(db: Db, workspaceId: string, dealId: string, kind: string, path: string) {
  if (!(DEAL_FILE_KINDS as readonly string[]).includes(kind)) throw new ServiceError("Unknown file type", "validation");
  if (!path.startsWith(`${workspaceId}/deals/${dealId}/${kind}-`)) throw new ServiceError("Invalid file", "validation");
  const column = kind === "contract" ? "contract_path" : "invoice_path";
  const { error } = await db.from("deals_thunder").update({ [column]: path }).eq("workspace_id", workspaceId).eq("id", dealId);
  fromDb(error, "Saving file");
}

export async function detachDealFile(db: Db, workspaceId: string, dealId: string, kind: string) {
  if (!(DEAL_FILE_KINDS as readonly string[]).includes(kind)) throw new ServiceError("Unknown file type", "validation");
  const column = kind === "contract" ? "contract_path" : "invoice_path";
  const { error } = await db.from("deals_thunder").update({ [column]: null }).eq("workspace_id", workspaceId).eq("id", dealId);
  fromDb(error, "Removing file");
}

export async function updateDealInvoiceLink(
  db: Db,
  workspaceId: string,
  dealId: string,
  rawUrl: string | null | undefined,
): Promise<string | null> {
  const trimmed = typeof rawUrl === "string" ? rawUrl.trim() : "";
  if (!trimmed) {
    const { error } = await db
      .from("deals_thunder")
      .update({ invoice_path: null })
      .eq("workspace_id", workspaceId)
      .eq("id", dealId);
    fromDb(error, "Removing invoice link");
    return null;
  }
  if (!isValidInvoiceUrl(trimmed)) {
    throw new ServiceError("Enter a valid invoice URL starting with https:// or http://.", "validation");
  }
  const safeUrl = trimmed.slice(0, 500);
  const { error } = await db
    .from("deals_thunder")
    .update({ invoice_path: safeUrl })
    .eq("workspace_id", workspaceId)
    .eq("id", dealId);
  fromDb(error, "Saving invoice link");
  return safeUrl;
}

export type CampaignDealCostEntry = {
  dealId: string;
  influencerName?: string;
  costToClient: string;
  costToInfluencer: string;
  profit: string;
};

/**
 * Validates and persists campaign-level influencer financial costs (client_price and payout)
 * onto deals_thunder using computeRowFinancials. Preserves empty/null values without converting
 * missing numbers to zero, and never modifies global influencer records or reel links.
 */
export async function updateCampaignDealCosts(
  db: Db,
  workspaceId: string,
  campaignId: string,
  entries: CampaignDealCostEntry[],
): Promise<number> {
  if (!z.uuid().safeParse(campaignId).success) {
    throw new ServiceError("Invalid campaign ID.", "validation");
  }
  if (!entries.length) return 0;

  const validated: Array<{
    dealId: string;
    client_price: number | null;
    payout: number | null;
  }> = [];

  for (const entry of entries) {
    if (!z.uuid().safeParse(entry.dealId).success) {
      throw new ServiceError("Invalid influencer deal ID.", "validation");
    }

    const calc = computeRowFinancials({
      "Cost to Client": entry.costToClient,
      "Cost to Influencer": entry.costToInfluencer,
      Profit: entry.profit,
    });

    const label = entry.influencerName ? `${entry.influencerName}: ` : "";
    if (calc.status === "invalid" || calc.errors.length > 0) {
      throw new ServiceError(`${label}${calc.errors[0] ?? "Invalid financial values."}`, "validation");
    }

    if (
      calc.derivedField === null &&
      calc.warnings.length > 0 &&
      !calc.inconsistent &&
      (calc.costToInfluencer === null || calc.costToClient === null)
    ) {
      throw new ServiceError(`${label}${calc.warnings[0]}`, "validation");
    }

    validated.push({
      dealId: entry.dealId,
      client_price: calc.costToClient,
      payout: calc.costToInfluencer,
    });
  }

  let updatedCount = 0;
  for (const row of validated) {
    const { data, error } = await db
      .from("deals_thunder")
      .update({
        client_price: row.client_price,
        payout: row.payout,
      })
      .eq("workspace_id", workspaceId)
      .eq("campaign_id", campaignId)
      .eq("id", row.dealId)
      .is("deleted_at", null)
      .select("id")
      .maybeSingle();

    fromDb(error, "Saving influencer costs");
    if (!data) {
      throw new ServiceError("Influencer deal not found in this campaign.", "not_found");
    }
    updatedCount += 1;
  }

  return updatedCount;
}

// ── CSV export (internal: includes payouts) ──────────────────
export function dealsToCsv(rows: DealRow[], stageName: (id: string | null) => string) {
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; // block spreadsheet formula injection
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const head = ["Influencer", "Handle", "Followers", "City", "Product", "Stage", "Owner", "Deliverables", "Cost to client", "Cost to agency", "Profit", "Profit %", "Due date", "Posting date", "Payment status", "Payment due"];
  const lines = rows.map((d) => [
    d.influencer?.name, d.influencer?.handle ? `@${d.influencer.handle}` : "", d.influencer?.followers, d.influencer?.city, d.product,
    stageName(d.stage_id), d.owner?.full_name || d.owner?.email, d.deliverables.map((x) => `${x.count} ${x.format}`).join("; "),
    d.client_price, d.payout, d.margin, d.margin_pct, d.due_date, d.posting_date, d.payment_status.replace("_", " "), d.payment_due_date,
  ].map(esc).join(","));
  return "﻿" + [head.join(","), ...lines].join("\r\n");
}
