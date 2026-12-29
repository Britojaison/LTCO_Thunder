import type { CountryCode } from "libphonenumber-js";
import * as XLSX from "xlsx";
import { z } from "zod";
import { uniqueMedia, uniqueMediaUrls } from "@/lib/reel-links";
import type { Db } from "@/lib/supabase/server";
import { ServiceError, fromDb, isMissingColumn } from "./errors";
import {
  EXPORT_TEMPLATE_COLUMNS,
  THUNDER_FIELDS,
  type ThunderFieldKey,
} from "@/lib/import/fields";
import { buildCsvDocument, DEFAULT_MAX_ROWS } from "@/lib/import/parser";
import { findMappingConflicts, isCampaignFinancialTarget, isCustomFieldTarget, type ColumnMappingRecord } from "@/lib/import/mapper";
import {
  analyzeImportDataset,
  buildDbInsertPayload,
  buildDbPatchForExisting,
  importIdentityKeys,
  summarizeAnalyzedRows,
  type AnalyzedImportRow,
  type DuplicateStrategy,
  type ExistingInfluencerSnapshot,
  type PipelineOptions,
} from "@/lib/import/pipeline";

/**
 * Backend Import Services (plain functions, no Next.js imports).
 * Handles permissions, rate limiting, template persistence, batch execution,
 * idempotency, concurrency-safe duplicate resolution, reporting & safe rollback.
 */

export type MemberRole = "owner" | "admin" | "member" | "viewer";

const MAX_IMPORTS_PER_HOUR = Number(process.env.IMPORT_RATE_LIMIT_PER_HOUR) || 30;
const BATCH_SIZE = 50;

const EXISTING_SELECT_FIELDS = [
  "id",
  "name",
  "handle",
  "profile_url",
  "youtube_channel_name",
  "youtube_handle",
  "youtube_channel_url",
  "youtube_subscribers",
  "facebook_profile_url",
  "other_profiles",
  "platform_account_ids",
  "email",
  "phone",
  "whatsapp",
  "followers",
  "avg_reel_views",
  "avg_likes",
  "avg_comments",
  "engagement_rate",
  "niche_tags",
  "subcategory",
  "bio",
  "city",
  "state",
  "country",
  "languages",
  "gender",
  "age_group",
  "content_styles",
  "formats",
  "rate_reel",
  "rate_story",
  "rate_carousel",
  "rate_youtube_video",
  "rate_collab",
  "rate_currency",
  "open_to_barter",
  "gst_registered",
  "manager_name",
  "manager_contact",
  "negotiation_notes",
  "tags",
  "sample_posts",
  "custom_fields",
  "enrichment_required",
  "platform_tiers",
  "updated_at",
].join(",");

async function mergeImportedInfluencer(
  db: Db, workspaceId: string, before: ExistingInfluencerSnapshot,
  incoming: AnalyzedImportRow["normalized"], strategy: Exclude<DuplicateStrategy, "skip">,
) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const patch = buildDbPatchForExisting(before, incoming, strategy);
    if (!Object.keys(patch).length) return { before, after: null, error: null };

    let update = db.from("influencers_thunder").update(patch)
      .eq("workspace_id", workspaceId).eq("id", before.id).is("deleted_at", null);
    if (before.updated_at) update = update.eq("updated_at", before.updated_at);
    const { data, error } = await update.select(EXISTING_SELECT_FIELDS).maybeSingle();
    if (error || data) return { before, after: data as unknown as ExistingInfluencerSnapshot | null, error };

    const latest = await db.from("influencers_thunder").select(EXISTING_SELECT_FIELDS)
      .eq("workspace_id", workspaceId).eq("id", before.id).is("deleted_at", null).maybeSingle();
    if (latest.error || !latest.data) {
      return { before, after: null, error: latest.error ?? { message: "Influencer is no longer available" } };
    }
    before = latest.data as unknown as ExistingInfluencerSnapshot;
  }
  return { before, after: null, error: { message: "Influencer changed during import. Try importing this row again." } };
}

// ── Permissions & Rate Limiting ──────────────────────────────
export async function getMemberRole(db: Db, workspaceId: string, userId: string): Promise<MemberRole> {
  const { data, error } = await db
    .from("workspace_members_thunder")
    // Select the membership row rather than only `role`. Older Thunder schemas
    // predate workspace roles; in those databases the missing field should use
    // the backwards-compatible admin default instead of making imports fail.
    .select("*")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .maybeSingle();
  fromDb(error, "Checking member permissions");
  if (!data) throw new ServiceError("You are not a member of this workspace.", "forbidden");
  return (data.role as MemberRole) ?? "admin";
}

export async function requireImportPermission(db: Db, workspaceId: string, userId: string): Promise<MemberRole> {
  const role = await getMemberRole(db, workspaceId, userId);
  if (role === "viewer") {
    throw new ServiceError("Viewers do not have permission to import or modify influencers.", "forbidden");
  }
  return role;
}

export async function checkImportRateLimit(db: Db, workspaceId: string) {
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count, error } = await db
    .from("import_jobs_thunder")
    .select("id", { count: "exact", head: true })
    .eq("workspace_id", workspaceId)
    .gte("created_at", since);
  fromDb(error, "Checking import rate limit");
  if ((count ?? 0) >= MAX_IMPORTS_PER_HOUR) {
    throw new ServiceError(
      `Import rate limit reached (${MAX_IMPORTS_PER_HOUR} imports per hour). Please wait before starting another import.`,
      "validation",
    );
  }
}

// ── Existing Influencers Loader ──────────────────────────────
export async function loadExistingInfluencersForDedupe(
  db: Db,
  workspaceId: string,
): Promise<ExistingInfluencerSnapshot[]> {
  async function readPages<T>(table: string, fields: string, label: string): Promise<T[]> {
    const rows: T[] = [];
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await db.from(table).select(fields)
        .eq("workspace_id", workspaceId).is("deleted_at", null).order("id")
        .range(offset, offset + pageSize - 1);
      fromDb(error, label);
      const page = (data ?? []) as unknown as T[];
      rows.push(...page);
      if (page.length < pageSize) return rows;
    }
  }

  const [all, deals, posts] = await Promise.all([
    readPages<ExistingInfluencerSnapshot>("influencers_thunder", EXISTING_SELECT_FIELDS, "Loading existing influencers"),
    readPages<{ id: string; influencer_id: string }>("deals_thunder", "id, influencer_id", "Loading import deal links"),
    readPages<{ deal_id: string; url: string }>("posts_thunder", "deal_id, url", "Loading import post links"),
  ]);
  const dealToInfluencer = new Map(deals.map((deal) => [deal.id, deal.influencer_id]));
  const byId = new Map(all.map((row) => [row.id, row]));
  for (const post of posts) {
    const influencer = byId.get(dealToInfluencer.get(post.deal_id) ?? "");
    if (influencer && post.url) (influencer.known_post_urls ??= []).push(post.url);
  }
  return all;
}

// ── Preview / Validation ─────────────────────────────────────
export async function prepareImportPreview(
  db: Db,
  workspaceId: string,
  userId: string,
  input: {
    rows: Record<string, string>[];
    mapping: ColumnMappingRecord;
    options?: PipelineOptions;
  },
) {
  await requireImportPermission(db, workspaceId, userId);
  if (!Array.isArray(input.rows) || input.rows.length === 0) {
    throw new ServiceError("No rows provided to validate.", "validation");
  }
  if (input.rows.length > DEFAULT_MAX_ROWS) {
    throw new ServiceError(`Maximum ${DEFAULT_MAX_ROWS} rows per import.`, "validation");
  }

  const conflicts = findMappingConflicts(input.mapping);
  if (conflicts.length > 0) {
    throw new ServiceError(
      `Duplicate destination mappings: ${conflicts.map((c) => `${c.label} (${c.columns.join(", ")})`).join("; ")}`,
      "validation",
    );
  }

  const existing = await loadExistingInfluencersForDedupe(db, workspaceId);
  const hasInstagramLink = input.rows.some((r) =>
    Object.values(r).some((v) => typeof v === "string" && /instagram\.com/i.test(v)),
  );
  if (!hasInstagramLink) {
    return analyzeImportDataset(input.rows, input.mapping, existing, input.options);
  }
  try {
    const { enrichRowsWithReelCreators } = await import("./reel-discovery-import");
    const { enrichedRows, enrichedMapping, unresolvedReelRows } = await enrichRowsWithReelCreators(
      input.rows,
      input.mapping,
      existing,
    );
    const result = analyzeImportDataset(enrichedRows, enrichedMapping, existing, input.options);
    if (unresolvedReelRows.length > 0) {
      const unresolvedSet = new Set(unresolvedReelRows);
      for (const row of result.rows) {
        if (unresolvedSet.has(row.rowNumber) && !row.normalized.handle) {
          row.warnings.push("Creator could not be identified automatically from this Reel link. Enter or select an Instagram username.");
        }
      }
    }
    return result;
  } catch (err) {
    console.warn("[import-preview] Reel enrichment fallback to deterministic analysis:", err);
    return analyzeImportDataset(input.rows, input.mapping, existing, input.options);
  }
}

// ── Mapping Templates ────────────────────────────────────────
export interface MappingTemplate {
  id: string;
  name: string;
  mapping: ColumnMappingRecord;
  options: Record<string, unknown>;
  created_at: string;
}

export async function listMappingTemplates(db: Db, workspaceId: string): Promise<MappingTemplate[]> {
  const { data, error } = await db
    .from("import_mapping_templates_thunder")
    .select("id, name, mapping, options, created_at")
    .eq("workspace_id", workspaceId)
    .is("deleted_at", null)
    .order("name");
  if (error?.code === "PGRST205" || error?.code === "42P01") {
    throw new ServiceError(
      "Influencer import is unavailable because its database tables are missing from the API. Ask your administrator to verify that migration 20261126000018_smart_import.sql has been applied to Thunder’s Supabase project.",
    );
  }
  fromDb(error, "Loading mapping templates");
  return (data ?? []) as MappingTemplate[];
}

export async function saveMappingTemplate(
  db: Db,
  workspaceId: string,
  userId: string,
  input: { name: string; mapping: ColumnMappingRecord; options?: Record<string, unknown> },
) {
  await requireImportPermission(db, workspaceId, userId);
  const parsedName = z.string().trim().min(1, "Template name is required").max(120).safeParse(input.name);
  if (!parsedName.success) throw new ServiceError(parsedName.error.issues[0].message, "validation");

  const validKeys = new Set<string>(THUNDER_FIELDS.map((f) => f.key));
  const sanitizedMapping: ColumnMappingRecord = {};
  for (const [col, target] of Object.entries(input.mapping ?? {})) {
    if (target === null) sanitizedMapping[col] = null;
    else if (isCustomFieldTarget(target) || isCampaignFinancialTarget(target)) sanitizedMapping[col] = target;
    else if (typeof target === "string" && validKeys.has(target)) sanitizedMapping[col] = target as ThunderFieldKey;
  }

  const conflicts = findMappingConflicts(sanitizedMapping);
  if (conflicts.length > 0) {
    throw new ServiceError(
      `Duplicate destination mappings: ${conflicts.map((c) => `${c.label} (${c.columns.join(", ")})`).join("; ")}`,
      "validation",
    );
  }

  const { data: existing } = await db
    .from("import_mapping_templates_thunder")
    .select("id")
    .eq("workspace_id", workspaceId)
    .ilike("name", parsedName.data)
    .is("deleted_at", null)
    .maybeSingle();

  if (existing) {
    const { data, error } = await db
      .from("import_mapping_templates_thunder")
      .update({ mapping: sanitizedMapping, options: input.options ?? {} })
      .eq("workspace_id", workspaceId)
      .eq("id", existing.id)
      .select("id, name, mapping, options, created_at")
      .single();
    fromDb(error, "Updating mapping template");
    return data as MappingTemplate;
  }

  const { data, error } = await db
    .from("import_mapping_templates_thunder")
    .insert({
      workspace_id: workspaceId,
      name: parsedName.data,
      mapping: sanitizedMapping,
      options: input.options ?? {},
      created_by: userId,
    })
    .select("id, name, mapping, options, created_at")
    .single();
  fromDb(error, "Saving mapping template");
  return data as MappingTemplate;
}

export async function deleteMappingTemplate(db: Db, workspaceId: string, userId: string, templateId: string) {
  await requireImportPermission(db, workspaceId, userId);
  if (!z.uuid().safeParse(templateId).success) throw new ServiceError("Template not found", "not_found");
  const { error } = await db
    .from("import_mapping_templates_thunder")
    .update({ deleted_at: new Date().toISOString() })
    .eq("workspace_id", workspaceId)
    .eq("id", templateId);
  fromDb(error, "Deleting mapping template");
}

// ── Execute Import Job ───────────────────────────────────────
export interface ExecuteImportInput {
  idempotencyKey?: string;
  sourceType: "csv" | "excel" | "google_sheets" | "urls";
  fileName?: string | null;
  sheetName?: string | null;
  sourceUrl?: string | null;
  duplicateStrategy: DuplicateStrategy;
  defaultCurrency?: string | null;
  defaultCountry?: CountryCode;
  autoCategorize?: boolean;
  allowCategoryOverwrite?: boolean;
  enrichmentRequired?: boolean;
  rows: Record<string, string>[];
  mapping: ColumnMappingRecord;
  excludedRowNumbers?: number[];
  warningRowNumbers?: number[];
  /** Optional user-approved manual overrides per rowNumber (from editable preview table) */
  rowOverrides?: Record<number, Record<string, string>>;
  /** Existing influencer ID, or an empty string when the row is explicitly a different person. */
  confirmedDuplicateMatches?: Record<number, string>;
  /** Row numbers where the user explicitly accepted a financial mismatch ("Continue with Existing Data"). */
  acknowledgedFinancialMismatchRows?: number[];
}

export interface ImportExecutionResult {
  jobId: string;
  idempotentHit: boolean;
  status: string;
  totalProcessed: number;
  created: number;
  updated: number;
  merged: number;
  skipped: number;
  failed: number;
  durationMs: number;
  failedRows: { rowNumber: number; handle: string | null; name: string | null; reason: string }[];
}

export async function executeImportJob(
  db: Db,
  workspaceId: string,
  userId: string,
  userEmail: string,
  input: ExecuteImportInput,
): Promise<ImportExecutionResult> {
  await requireImportPermission(db, workspaceId, userId);

  if (!Array.isArray(input.rows) || input.rows.length === 0) {
    throw new ServiceError("No rows provided to import.", "validation");
  }
  if (input.rows.length > DEFAULT_MAX_ROWS) {
    throw new ServiceError(`Maximum ${DEFAULT_MAX_ROWS} rows per import.`, "validation");
  }

  // Idempotency protection against repeated submissions
  const idemKey = input.idempotencyKey?.trim() || null;
  if (idemKey) {
    const { data: existingJob, error: idemErr } = await db
      .from("import_jobs_thunder")
      .select("*")
      .eq("workspace_id", workspaceId)
      .eq("idempotency_key", idemKey)
      .maybeSingle();
    fromDb(idemErr, "Checking import idempotency");
    if (existingJob) {
      return {
        jobId: existingJob.id,
        idempotentHit: true,
        status: existingJob.status,
        totalProcessed: existingJob.processed_rows,
        created: existingJob.created_count,
        updated: existingJob.updated_count,
        merged: existingJob.merged_count,
        skipped: existingJob.skipped_count,
        failed: existingJob.failed_count,
        durationMs: existingJob.duration_ms ?? 0,
        failedRows: [],
      };
    }
  }

  const execConflicts = findMappingConflicts(input.mapping);
  if (execConflicts.length > 0) {
    throw new ServiceError(
      `Duplicate destination mappings: ${execConflicts.map((c) => `${c.label} (${c.columns.join(", ")})`).join("; ")}`,
      "validation",
    );
  }

  await checkImportRateLimit(db, workspaceId);

  const startedAt = Date.now();
  const excludedSet = new Set(input.excludedRowNumbers ?? []);
  const acknowledgedMismatchSet = new Set(input.acknowledgedFinancialMismatchRows ?? []);
  const effectiveRows = input.rows.map((row, idx) => {
    const rowNumber = idx + 1;
    const override = input.rowOverrides?.[rowNumber];
    return override ? { ...row, ...override } : row;
  });

  // Load current DB state & re-run full validation/deduplication server-side
  const existingList = await loadExistingInfluencersForDedupe(db, workspaceId);
  const existingById = new Map(existingList.map((e) => [e.id, e]));
  const existingByHandle = new Map(
    existingList.filter((e) => e.handle).map((e) => [e.handle!.toLowerCase(), e]),
  );

  const hasInstagramLink = effectiveRows.some((r) =>
    Object.values(r).some((v) => typeof v === "string" && /instagram\.com/i.test(v)),
  );
  let enrichedRows = effectiveRows;
  let enrichedMapping = input.mapping;
  if (hasInstagramLink) {
    const { enrichRowsWithReelCreators } = await import("./reel-discovery-import");
    const enriched = await enrichRowsWithReelCreators(effectiveRows, input.mapping, existingList);
    enrichedRows = enriched.enrichedRows;
    enrichedMapping = enriched.enrichedMapping;
  }

  const analysis = analyzeImportDataset(enrichedRows, enrichedMapping, existingList, {
    defaultCountry: input.defaultCountry ?? "IN",
    defaultCurrency: input.defaultCurrency ?? null,
    autoCategorize: input.autoCategorize ?? true,
    allowCategoryOverwrite: input.allowCategoryOverwrite ?? false,
    enrichmentRequired: input.enrichmentRequired ?? false,
    excludedRowNumbers: [...excludedSet],
  });

  // Fold strong duplicates into one write. Exclusions were accounted for when
  // choosing the primary row, so a kept row never depends on an excluded one.
  const warningRows = new Set(input.warningRowNumbers ?? []);
  const rowsByNumber = new Map(analysis.rows.map((row) => [row.rowNumber, row]));
  const linkedWarningRows = new Map<number, number>();
  for (const row of analysis.rows) {
    if (row.excluded) continue;
    if (warningRows.has(row.rowNumber) && row.duplicatePostMatch) row.warnings.push(row.duplicatePostMatch.reason);
    if (row.classification !== "duplicate_in_file" || row.duplicateOfRow === null) continue;
    const primary = rowsByNumber.get(row.duplicateOfRow);
    if (!primary) continue;
    const incoming = row.normalized;
    const target = primary.normalized;
    if (!target.handle && incoming.handle) {
      target.handle = incoming.handle;
      target.profile_url = incoming.profile_url;
    }
    target.youtube_channel_url ??= incoming.youtube_channel_url;
    target.youtube_handle ??= incoming.youtube_handle;
    target.facebook_profile_url ??= incoming.facebook_profile_url;
    target.platform_account_ids = { ...incoming.platform_account_ids, ...target.platform_account_ids };
    target.sample_posts = uniqueMediaUrls([...target.sample_posts, ...incoming.sample_posts]);
    target.other_profiles = uniqueMedia([...target.other_profiles, ...incoming.other_profiles], (profile) => profile.url);
    if (warningRows.has(row.rowNumber) && row.duplicatePostMatch) linkedWarningRows.set(row.rowNumber, primary.rowNumber);
  }

  // Create import job record
  const { data: jobRow, error: jobErr } = await db
    .from("import_jobs_thunder")
    .insert({
      workspace_id: workspaceId,
      idempotency_key: idemKey,
      source_type: input.sourceType,
      file_name: input.fileName ?? null,
      sheet_name: input.sheetName ?? null,
      source_url: input.sourceUrl ?? null,
      duplicate_strategy: input.duplicateStrategy,
      default_currency: input.defaultCurrency ?? null,
      default_country: input.defaultCountry ?? "IN",
      status: "processing",
      total_rows: analysis.rows.length,
      mapping_snapshot: input.mapping,
      summary_snapshot: summarizeAnalyzedRows(analysis.rows),
      created_by: userId,
      created_by_email: userEmail,
      started_at: new Date(startedAt).toISOString(),
    })
    .select("id")
    .single();
  if (jobErr?.code === "23505" && idemKey) {
    // Concurrent duplicate submission race: return existing job
    const { data: raceJob } = await db
      .from("import_jobs_thunder")
      .select("*")
      .eq("workspace_id", workspaceId)
      .eq("idempotency_key", idemKey)
      .single();
    if (raceJob) {
      return {
        jobId: raceJob.id,
        idempotentHit: true,
        status: raceJob.status,
        totalProcessed: raceJob.processed_rows,
        created: raceJob.created_count,
        updated: raceJob.updated_count,
        merged: raceJob.merged_count,
        skipped: raceJob.skipped_count,
        failed: raceJob.failed_count,
        durationMs: raceJob.duration_ms ?? 0,
        failedRows: [],
      };
    }
  }
  fromDb(jobErr, "Creating import job");
  const jobId = jobRow!.id as string;

  let created = 0;
  let updated = 0;
  let merged = 0;
  let skipped = 0;
  let failed = 0;
  let processed = 0;
  let cancelled = false;

  const rowResultsBuffer: Record<string, unknown>[] = [];
  const auditRecordsBuffer: Record<string, unknown>[] = [];
  const failedRows: { rowNumber: number; handle: string | null; name: string | null; reason: string }[] = [];

  const flushBuffers = async () => {
    if (rowResultsBuffer.length > 0) {
      const { error } = await db.from("import_row_results_thunder").insert(rowResultsBuffer.splice(0));
      fromDb(error, "Saving import row results");
    }
    if (auditRecordsBuffer.length > 0) {
      const { error } = await db.from("import_audit_records_thunder").insert(auditRecordsBuffer.splice(0));
      fromDb(error, "Saving import audit records");
    }
  };

  for (let i = 0; i < analysis.rows.length; i++) {
    // Periodically check for cancellation & flush progress
    if (i > 0 && i % BATCH_SIZE === 0) {
      await flushBuffers();
      const { data: statusCheck } = await db
        .from("import_jobs_thunder")
        .select("status")
        .eq("workspace_id", workspaceId)
        .eq("id", jobId)
        .maybeSingle();

      if (statusCheck?.status === "cancelled") {
        cancelled = true;
        break;
      }

      await db
        .from("import_jobs_thunder")
        .update({
          processed_rows: processed,
          created_count: created,
          updated_count: updated,
          merged_count: merged,
          skipped_count: skipped,
          failed_count: failed,
        })
        .eq("workspace_id", workspaceId)
        .eq("id", jobId);
    }

    const row: AnalyzedImportRow = analysis.rows[i];
    processed++;

    if (
      acknowledgedMismatchSet.has(row.rowNumber) &&
      row.financial?.inconsistent &&
      row.errors.length === 0 &&
      !row.excluded
    ) {
      row.normalized.custom_fields = {
        ...row.normalized.custom_fields,
        acknowledged_financial_mismatch: true,
        original_profit: row.financial.originalProfit ?? row.financial.profit,
        expected_profit: row.financial.expectedProfit ?? null,
        profit_difference: row.financial.profitDifference ?? null,
      };
      row.warnings = [
        ...row.warnings,
        `Financial mismatch acknowledged (Warning Accepted): Original Profit ${row.financial.originalProfit ?? row.financial.profit}, Expected ${row.financial.expectedProfit}. Original values preserved.`,
      ];
    }

    if (row.excluded) {
      skipped++;
      rowResultsBuffer.push({
        workspace_id: workspaceId,
        import_job_id: jobId,
        row_number: row.rowNumber,
        action: "excluded",
        status: "excluded",
        handle: row.normalized.handle,
        influencer_name: row.normalized.name,
        reason: "Excluded by user before import",
        warnings: row.warnings,
        raw_data: row.raw,
        normalized_data: row.normalized,
      });
      continue;
    }

    if (row.classification === "invalid") {
      failed++;
      const reason = row.errors.join("; ");
      failedRows.push({ rowNumber: row.rowNumber, handle: row.normalized.handle, name: row.normalized.name, reason });
      rowResultsBuffer.push({
        workspace_id: workspaceId,
        import_job_id: jobId,
        row_number: row.rowNumber,
        action: "failed",
        status: "invalid",
        handle: row.normalized.handle,
        influencer_name: row.normalized.name,
        reason,
        warnings: row.warnings,
        raw_data: row.raw,
        normalized_data: row.normalized,
      });
      continue;
    }

    if (row.classification === "duplicate_in_file") {
      const linkedRow = linkedWarningRows.get(row.rowNumber);
      skipped++;
      rowResultsBuffer.push({
        workspace_id: workspaceId,
        import_job_id: jobId,
        row_number: row.rowNumber,
        action: "skipped",
        status: linkedRow ? "duplicate_post_linked" : "duplicate_in_file",
        handle: row.normalized.handle,
        influencer_name: row.normalized.name,
        reason: linkedRow ? `Sample posts grouped with row ${linkedRow}` : row.matchReason ?? "Duplicate inside uploaded file",
        warnings: row.warnings,
        raw_data: row.raw,
        normalized_data: row.normalized,
      });
      continue;
    }

    // Existing match (or user-confirmed potential duplicate match linked to an existing influencer)
    const confirmedMatchId = input.confirmedDuplicateMatches?.[row.rowNumber];
    const resolvedMatchId =
      row.classification === "existing"
        ? row.matchedInfluencerId
        : row.classification === "potential_duplicate" &&
            confirmedMatchId &&
            confirmedMatchId === row.matchedInfluencerId &&
            existingById.has(confirmedMatchId)
          ? confirmedMatchId
          : null;
    const isMatchedExisting = Boolean(resolvedMatchId);

    if (isMatchedExisting && resolvedMatchId) {
      const existingSnap = existingById.get(resolvedMatchId);
      if (!existingSnap || input.duplicateStrategy === "skip") {
        skipped++;
        rowResultsBuffer.push({
          workspace_id: workspaceId,
          import_job_id: jobId,
          row_number: row.rowNumber,
          influencer_id: resolvedMatchId,
          action: "skipped",
          status: "existing_skipped",
          handle: row.normalized.handle,
          influencer_name: row.normalized.name,
          reason: row.matchReason ?? "Skipped existing influencer",
          warnings: row.warnings,
          raw_data: row.raw,
          normalized_data: row.normalized,
        });
        continue;
      }

      const { before, after: updatedRow, error: upErr } =
        await mergeImportedInfluencer(db, workspaceId, existingSnap, row.normalized, input.duplicateStrategy);
      if (!updatedRow && !upErr) {
        skipped++;
        rowResultsBuffer.push({
          workspace_id: workspaceId,
          import_job_id: jobId,
          row_number: row.rowNumber,
          influencer_id: existingSnap.id,
          action: "skipped",
          status: "no_new_fields",
          handle: row.normalized.handle,
          influencer_name: row.normalized.name,
          reason: "No new non-empty fields to update/merge",
          warnings: row.warnings,
          raw_data: row.raw,
          normalized_data: row.normalized,
        });
        continue;
      }

      if (upErr || !updatedRow) {
        failed++;
        const reason = `Database update error: ${upErr?.message ?? "Influencer was not updated"}`;
        failedRows.push({ rowNumber: row.rowNumber, handle: row.normalized.handle, name: row.normalized.name, reason });
        rowResultsBuffer.push({
          workspace_id: workspaceId,
          import_job_id: jobId,
          row_number: row.rowNumber,
          influencer_id: existingSnap.id,
          action: "failed",
          status: "db_error",
          handle: row.normalized.handle,
          influencer_name: row.normalized.name,
          reason,
          warnings: row.warnings,
          raw_data: row.raw,
          normalized_data: row.normalized,
        });
        continue;
      }

      existingById.set(updatedRow.id, updatedRow);
      if (updatedRow.handle) existingByHandle.set(updatedRow.handle.toLowerCase(), updatedRow);

      const action = input.duplicateStrategy === "update" ? "updated" : "merged";
      if (action === "updated") updated++;
      else merged++;

      const updatedSnap = updatedRow as unknown as ExistingInfluencerSnapshot;
      existingById.set(existingSnap.id, updatedSnap);
      if (updatedSnap.handle) existingByHandle.set(updatedSnap.handle.toLowerCase(), updatedSnap);

      auditRecordsBuffer.push({
        workspace_id: workspaceId,
        import_job_id: jobId,
        influencer_id: existingSnap.id,
        operation: input.duplicateStrategy,
        before_snapshot: before,
        after_snapshot: updatedRow,
      });

      rowResultsBuffer.push({
        workspace_id: workspaceId,
        import_job_id: jobId,
        row_number: row.rowNumber,
        influencer_id: existingSnap.id,
        action,
        status: action,
        handle: row.normalized.handle,
        influencer_name: row.normalized.name,
        reason: `${action === "updated" ? "Updated" : "Merged missing fields into"} existing influencer`,
        warnings: row.warnings,
        raw_data: row.raw,
        normalized_data: row.normalized,
      });
      continue;
    }

    if (row.classification === "potential_duplicate" && confirmedMatchId !== "") {
      skipped++;
      rowResultsBuffer.push({
        workspace_id: workspaceId,
        import_job_id: jobId,
        row_number: row.rowNumber,
        action: "skipped",
        status: "potential_duplicate",
        handle: row.normalized.handle,
        influencer_name: row.normalized.name,
        reason: "Potential duplicate was skipped pending confirmation.",
        warnings: row.warnings,
        raw_data: row.raw,
        normalized_data: row.normalized,
      });
      continue;
    }

    // New influencer insert (with concurrency-safe unique conflict recovery)
    const insertPayload = buildDbInsertPayload(row.normalized, workspaceId, userId);
    const { data: insertedRow, error: insErr } = await db
      .from("influencers_thunder")
      .insert(insertPayload)
      .select(EXISTING_SELECT_FIELDS)
      .single();

    if (insErr?.code === "23505") {
      // Concurrency conflict: another request inserted the same handle/URL in parallel
      let concurrentExisting: ExistingInfluencerSnapshot | null = row.normalized.handle
        ? existingByHandle.get(row.normalized.handle) ??
          ((await db
            .from("influencers_thunder")
            .select(EXISTING_SELECT_FIELDS)
            .eq("workspace_id", workspaceId)
            .eq("handle", row.normalized.handle)
            .is("deleted_at", null)
            .maybeSingle()).data as unknown as ExistingInfluencerSnapshot | null)
        : null;
      if (!concurrentExisting && row.normalized.youtube_channel_url) {
        concurrentExisting = (await db
          .from("influencers_thunder")
          .select(EXISTING_SELECT_FIELDS)
          .eq("workspace_id", workspaceId)
          .ilike("youtube_channel_url", row.normalized.youtube_channel_url)
          .is("deleted_at", null)
          .maybeSingle()).data as unknown as ExistingInfluencerSnapshot | null;
      }
      if (!concurrentExisting && row.normalized.facebook_profile_url) {
        concurrentExisting = (await db
          .from("influencers_thunder")
          .select(EXISTING_SELECT_FIELDS)
          .eq("workspace_id", workspaceId)
          .ilike("facebook_profile_url", row.normalized.facebook_profile_url)
          .is("deleted_at", null)
          .maybeSingle()).data as unknown as ExistingInfluencerSnapshot | null;
      }
      if (!concurrentExisting && insErr.message === "Instagram media already belongs to an influencer") {
        const keys = new Set(importIdentityKeys(row.normalized));
        const matches = (await loadExistingInfluencersForDedupe(db, workspaceId))
          .filter((record) => importIdentityKeys(record).some((key) => keys.has(key)));
        if (matches.length === 1) concurrentExisting = matches[0];
      }

      if (concurrentExisting && input.duplicateStrategy !== "skip") {
        const { before, after: afterUp } =
          await mergeImportedInfluencer(db, workspaceId, concurrentExisting, row.normalized, input.duplicateStrategy);
        if (afterUp) {
          existingById.set(afterUp.id, afterUp);
          if (afterUp.handle) existingByHandle.set(afterUp.handle.toLowerCase(), afterUp);
          const action = input.duplicateStrategy === "update" ? "updated" : "merged";
          if (action === "updated") updated++;
          else merged++;
          auditRecordsBuffer.push({
            workspace_id: workspaceId,
            import_job_id: jobId,
            influencer_id: concurrentExisting.id,
            operation: input.duplicateStrategy,
            before_snapshot: before,
            after_snapshot: afterUp,
          });
          rowResultsBuffer.push({
            workspace_id: workspaceId,
            import_job_id: jobId,
            row_number: row.rowNumber,
            influencer_id: concurrentExisting.id,
            action,
            status: "concurrent_resolved",
            handle: row.normalized.handle,
            influencer_name: row.normalized.name,
            reason: "Concurrent insert resolved with duplicate strategy",
            warnings: row.warnings,
            raw_data: row.raw,
            normalized_data: row.normalized,
          });
          continue;
        }
      }

      skipped++;
      rowResultsBuffer.push({
        workspace_id: workspaceId,
        import_job_id: jobId,
        row_number: row.rowNumber,
        action: "skipped",
        status: "concurrent_duplicate",
        handle: row.normalized.handle,
        influencer_name: row.normalized.name,
        reason: "Already exists (concurrent duplicate skipped)",
        warnings: row.warnings,
        raw_data: row.raw,
        normalized_data: row.normalized,
      });
      continue;
    }

    if (insErr || !insertedRow) {
      failed++;
      const reason = `Database insert error: ${insErr?.message ?? "unknown error"}`;
      failedRows.push({ rowNumber: row.rowNumber, handle: row.normalized.handle, name: row.normalized.name, reason });
      rowResultsBuffer.push({
        workspace_id: workspaceId,
        import_job_id: jobId,
        row_number: row.rowNumber,
        action: "failed",
        status: "db_error",
        handle: row.normalized.handle,
        influencer_name: row.normalized.name,
        reason,
        warnings: row.warnings,
        raw_data: row.raw,
        normalized_data: row.normalized,
      });
      continue;
    }

    const createdSnap = insertedRow as unknown as ExistingInfluencerSnapshot;
    created++;
    if (createdSnap.handle) existingByHandle.set(createdSnap.handle.toLowerCase(), createdSnap);
    existingById.set(createdSnap.id, createdSnap);

    auditRecordsBuffer.push({
      workspace_id: workspaceId,
      import_job_id: jobId,
      influencer_id: createdSnap.id,
      operation: "create",
      before_snapshot: null,
      after_snapshot: createdSnap,
    });

    rowResultsBuffer.push({
      workspace_id: workspaceId,
      import_job_id: jobId,
      row_number: row.rowNumber,
      influencer_id: createdSnap.id,
      action: "created",
      status: "created",
      handle: row.normalized.handle,
      influencer_name: row.normalized.name,
      reason: "Created new influencer",
      warnings: row.warnings,
      raw_data: row.raw,
      normalized_data: row.normalized,
    });
  }

  await flushBuffers();

  const durationMs = Date.now() - startedAt;
  const finalStatus = cancelled
    ? "cancelled"
    : failed > 0 && created + updated + merged === 0
      ? "failed"
      : failed > 0
        ? "partially_completed"
        : "completed";

  const { error: finErr } = await db
    .from("import_jobs_thunder")
    .update({
      status: finalStatus,
      processed_rows: processed,
      created_count: created,
      updated_count: updated,
      merged_count: merged,
      skipped_count: skipped,
      failed_count: failed,
      duration_ms: durationMs,
      finished_at: new Date().toISOString(),
    })
    .eq("workspace_id", workspaceId)
    .eq("id", jobId);
  fromDb(finErr, "Finalizing import job");

  return {
    jobId,
    idempotentHit: false,
    status: finalStatus,
    totalProcessed: processed,
    created,
    updated,
    merged,
    skipped,
    failed,
    durationMs,
    failedRows,
  };
}

// ── History, Details & Cancellation ──────────────────────────
export async function attachCampaignToImportJob(
  db: Db,
  workspaceId: string,
  jobId: string,
  campaignId: string,
  campaignName: string,
) {
  const { error } = await db
    .from("import_jobs_thunder")
    .update({ campaign_id: campaignId, campaign_name: campaignName })
    .eq("workspace_id", workspaceId)
    .eq("id", jobId);
  if (
    isMissingColumn(error, "campaign_id") ||
    isMissingColumn(error, "campaign_name") ||
    error?.code === "PGRST200"
  ) {
    console.warn("[imports] campaign_id/campaign_name columns missing on import_jobs_thunder; apply migration 20261215000025.");
    return;
  }
  fromDb(error, "Linking campaign to import history");
}

async function resolveMissingCampaignsForJobs(
  db: Db,
  workspaceId: string,
  jobs: { id: string; created_at: string; file_name?: string | null }[],
): Promise<Map<string, { id: string; name: string; deleted_at: string | null }>> {
  const resolved = new Map<string, { id: string; name: string; deleted_at: string | null }>();
  if (jobs.length === 0) return resolved;

  const jobIds = jobs.map((j) => j.id);
  const { data: rowResults, error: rowErr } = await db
    .from("import_row_results_thunder")
    .select("import_job_id, influencer_id")
    .eq("workspace_id", workspaceId)
    .in("import_job_id", jobIds);

  if (rowErr) {
    console.error("[imports] Failed to read import_row_results_thunder for campaign resolution:", rowErr);
  }

  const infsByJob = new Map<string, Set<string>>();
  const allInfIds = new Set<string>();
  for (const r of rowResults ?? []) {
    const jId = r.import_job_id as string;
    const infId = r.influencer_id as string;
    if (!jId || !infId) continue;
    allInfIds.add(infId);
    const set = infsByJob.get(jId) ?? new Set<string>();
    set.add(infId);
    infsByJob.set(jId, set);
  }

  const dealsByInf = new Map<string, { campaign_id: string; created_at: string }[]>();
  if (allInfIds.size > 0) {
    const { data: deals, error: dealErr } = await db
      .from("deals_thunder")
      .select("campaign_id, influencer_id, created_at")
      .eq("workspace_id", workspaceId)
      .in("influencer_id", Array.from(allInfIds).slice(0, 500));

    if (dealErr) {
      console.error("[imports] Failed to read deals_thunder for campaign resolution:", dealErr);
    } else {
      for (const d of deals ?? []) {
        const infId = d.influencer_id as string;
        const campId = d.campaign_id as string;
        if (!infId || !campId) continue;
        const list = dealsByInf.get(infId) ?? [];
        list.push({ campaign_id: campId, created_at: d.created_at as string });
        dealsByInf.set(infId, list);
      }
    }
  }

  // Load workspace campaigns (including soft-deleted) for timestamp/name matching and name lookup
  const { data: allCamps, error: campsErr } = await db
    .from("campaigns_thunder")
    .select("id, name, created_at, deleted_at")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false })
    .limit(200);

  if (campsErr) {
    console.error("[imports] Failed to load campaigns_thunder for campaign resolution:", campsErr);
    return resolved;
  }

  const campById = new Map<string, { id: string; name: string; created_at: string; deleted_at: string | null }>();
  for (const c of allCamps ?? []) {
    campById.set(c.id as string, c as { id: string; name: string; created_at: string; deleted_at: string | null });
  }

  const normalizeName = (v: string | null | undefined) =>
    (v ?? "")
      .replace(/\.(csv|xlsx|xls)$/i, "")
      .replace(/[_-]+/g, " ")
      .trim()
      .toLowerCase();

  for (const job of jobs) {
    const jobTime = Date.parse(job.created_at);
    const jobInfs = infsByJob.get(job.id);

    // 1. Primary heuristic: match influencers from this import job to deals created within 10 minutes
    if (jobInfs && jobInfs.size > 0 && Number.isFinite(jobTime)) {
      const scoreByCamp = new Map<string, { count: number; minDiff: number }>();
      for (const infId of jobInfs) {
        const deals = dealsByInf.get(infId) ?? [];
        for (const d of deals) {
          const dealTime = Date.parse(d.created_at);
          if (!Number.isFinite(dealTime)) continue;
          const diff = Math.abs(dealTime - jobTime);
          if (diff <= 600_000) {
            const cur = scoreByCamp.get(d.campaign_id) ?? { count: 0, minDiff: diff };
            cur.count += 1;
            cur.minDiff = Math.min(cur.minDiff, diff);
            scoreByCamp.set(d.campaign_id, cur);
          }
        }
      }
      if (scoreByCamp.size > 0) {
        const best = Array.from(scoreByCamp.entries()).sort((a, b) => {
          if (b[1].count !== a[1].count) return b[1].count - a[1].count;
          return a[1].minDiff - b[1].minDiff;
        })[0];
        const camp = campById.get(best[0]);
        if (camp) {
          resolved.set(job.id, { id: camp.id, name: camp.name, deleted_at: camp.deleted_at });
          continue;
        }
      }
    }

    // 2. Fallback heuristic: campaign created within 90s of import job or exact normalized filename match
    if (Number.isFinite(jobTime)) {
      const nearCamp = (allCamps ?? []).find((c) => {
        const cTime = Date.parse(c.created_at as string);
        return Number.isFinite(cTime) && Math.abs(cTime - jobTime) <= 90_000;
      });
      if (nearCamp) {
        resolved.set(job.id, {
          id: nearCamp.id as string,
          name: nearCamp.name as string,
          deleted_at: (nearCamp.deleted_at as string | null) ?? null,
        });
        continue;
      }
    }

    const normFile = normalizeName(job.file_name);
    if (normFile) {
      const nameMatches = (allCamps ?? []).filter((c) => normalizeName(c.name as string) === normFile);
      if (nameMatches.length === 1) {
        const match = nameMatches[0];
        resolved.set(job.id, {
          id: match.id as string,
          name: match.name as string,
          deleted_at: (match.deleted_at as string | null) ?? null,
        });
      }
    }
  }

  return resolved;
}

export async function listImportJobs(db: Db, workspaceId: string, limit = 30) {
  const baseCols =
    "id, source_type, file_name, sheet_name, duplicate_strategy, status, total_rows, processed_rows, created_count, updated_count, merged_count, skipped_count, failed_count, duration_ms, created_by, created_by_email, started_at, finished_at, rolled_back_at, created_at";
  const { data, error } = await db
    .from("import_jobs_thunder")
    .select(`${baseCols}, campaign_id, campaign_name`)
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false })
    .limit(limit);

  const schemaMissingCampaignCols =
    isMissingColumn(error, "campaign_id") ||
    isMissingColumn(error, "campaign_name") ||
    error?.code === "PGRST200";

  type BaseJobRow = {
    id: string;
    source_type: "csv" | "excel" | "google_sheets" | "urls";
    file_name: string | null;
    sheet_name: string | null;
    duplicate_strategy: "skip" | "merge" | "update";
    status: string;
    total_rows: number;
    processed_rows: number;
    created_count: number;
    updated_count: number;
    merged_count: number;
    skipped_count: number;
    failed_count: number;
    duration_ms: number | null;
    created_by: string | null;
    created_by_email: string | null;
    started_at: string | null;
    finished_at: string | null;
    rolled_back_at: string | null;
    created_at: string;
    campaign_id?: string | null;
    campaign_name?: string | null;
  };

  let rows: BaseJobRow[];
  if (schemaMissingCampaignCols) {
    const fallback = await db
      .from("import_jobs_thunder")
      .select(baseCols)
      .eq("workspace_id", workspaceId)
      .order("created_at", { ascending: false })
      .limit(limit);
    fromDb(fallback.error, "Loading import history");
    rows = (fallback.data ?? []) as unknown as BaseJobRow[];
  } else {
    fromDb(error, "Loading import history");
    rows = (data ?? []) as unknown as BaseJobRow[];
  }

  const unresolvedJobs = rows
    .filter((r) => !r.campaign_id && !r.campaign_name)
    .map((r) => ({
      id: r.id as string,
      created_at: r.created_at as string,
      file_name: (r.file_name as string | null) ?? null,
    }));

  const resolvedMap = await resolveMissingCampaignsForJobs(db, workspaceId, unresolvedJobs);

  if (!schemaMissingCampaignCols && resolvedMap.size > 0) {
    await Promise.all(
      Array.from(resolvedMap.entries()).map(([jobId, camp]) =>
        attachCampaignToImportJob(db, workspaceId, jobId, camp.id, camp.name).catch((err) => {
          console.error("[imports] Best-effort campaign backfill failed:", err);
        }),
      ),
    );
  }

  const campIds = Array.from(
    new Set(
      rows
        .map((r) => (r.campaign_id as string | null) ?? resolvedMap.get(r.id as string)?.id ?? null)
        .filter((id): id is string => Boolean(id)),
    ),
  );

  // Equivalent to LEFT JOIN campaigns_thunder (including soft-deleted rows)
  const campMap = new Map<string, { id: string; name: string; deleted_at: string | null }>();
  if (campIds.length > 0) {
    const { data: camps, error: campErr } = await db
      .from("campaigns_thunder")
      .select("id, name, deleted_at")
      .in("id", campIds);
    if (campErr) {
      console.error("[imports] Failed to check campaign status for import history:", campErr);
    } else {
      for (const c of camps ?? []) {
        campMap.set(c.id as string, c as { id: string; name: string; deleted_at: string | null });
      }
    }
  }

  return rows.map((j) => {
    const jobId = j.id as string;
    const inferred = resolvedMap.get(jobId);
    const campaignId = (j.campaign_id as string | null) ?? inferred?.id ?? null;
    const savedName = (j.campaign_name as string | null) ?? inferred?.name ?? null;
    const camp = campaignId ? campMap.get(campaignId) : undefined;

    let campaign: { id: string | null; name: string | null; status: "active" | "deleted" | "none" };
    if (camp && !camp.deleted_at) {
      campaign = {
        id: camp.id,
        name: camp.name ?? savedName,
        status: "active",
      };
    } else if (savedName || campaignId) {
      campaign = {
        id: campaignId,
        name: savedName ?? camp?.name ?? "Campaign Deleted",
        status: "deleted",
      };
    } else {
      campaign = {
        id: null,
        name: null,
        status: "none",
      };
    }

    return {
      ...j,
      campaign,
      campaign_id: campaign.id,
      campaign_name: campaign.name,
      campaign_deleted: campaign.status === "deleted",
    };
  });
}

export async function getImportJobDetails(db: Db, workspaceId: string, jobId: string) {
  if (!z.uuid().safeParse(jobId).success) throw new ServiceError("Import job not found", "not_found");
  const [{ data: job, error: jErr }, { data: rows, error: rErr }] = await Promise.all([
    db.from("import_jobs_thunder").select("*").eq("workspace_id", workspaceId).eq("id", jobId).maybeSingle(),
    db
      .from("import_row_results_thunder")
      .select("id, row_number, influencer_id, action, status, handle, influencer_name, reason, warnings, created_at")
      .eq("workspace_id", workspaceId)
      .eq("import_job_id", jobId)
      .order("row_number"),
  ]);
  fromDb(jErr ?? rErr, "Loading import job details");
  if (!job) throw new ServiceError("Import job not found", "not_found");
  return { job, rows: rows ?? [] };
}

export async function cancelImportJob(db: Db, workspaceId: string, userId: string, jobId: string) {
  await requireImportPermission(db, workspaceId, userId);
  if (!z.uuid().safeParse(jobId).success) throw new ServiceError("Import job not found", "not_found");
  const { data, error } = await db
    .from("import_jobs_thunder")
    .update({ status: "cancelled", finished_at: new Date().toISOString() })
    .eq("workspace_id", workspaceId)
    .eq("id", jobId)
    .in("status", ["pending", "processing"])
    .select("id, status")
    .maybeSingle();
  fromDb(error, "Cancelling import job");
  if (!data) throw new ServiceError("Only pending or processing imports can be cancelled.", "validation");
  return data;
}

// ── Safe Permission-Controlled Rollback ──────────────────────
export interface RollbackSummary {
  jobId: string;
  revertedCreates: number;
  revertedUpdates: number;
  skippedModified: number;
}

/**
 * Rolls back an import job using `import_audit_records_thunder`.
 * Safety guarantee:
 * - Only workspace owners/admins or the original importer (non-viewer) can roll back.
 * - For created influencers: only soft-deletes if `updated_at` matches `after_snapshot.updated_at`
 *   (no subsequent edits made by other users).
 * - For updated/merged influencers: only restores individual columns whose current DB value still
 *   matches `after_snapshot`, preserving any subsequent edits by other users.
 */
export async function rollbackImportJob(
  db: Db,
  workspaceId: string,
  userId: string,
  jobId: string,
): Promise<RollbackSummary> {
  const role = await requireImportPermission(db, workspaceId, userId);
  if (!z.uuid().safeParse(jobId).success) throw new ServiceError("Import job not found", "not_found");

  const { data: job, error: jErr } = await db
    .from("import_jobs_thunder")
    .select("id, status, created_by, rolled_back_at")
    .eq("workspace_id", workspaceId)
    .eq("id", jobId)
    .maybeSingle();
  fromDb(jErr, "Loading import job");
  if (!job) throw new ServiceError("Import job not found", "not_found");

  if (role !== "owner" && role !== "admin" && job.created_by !== userId) {
    throw new ServiceError("Only workspace admins or the user who ran this import can roll it back.", "forbidden");
  }
  if (job.rolled_back_at || job.status === "rolled_back") {
    throw new ServiceError("This import has already been rolled back.", "validation");
  }

  const { data: audits, error: aErr } = await db
    .from("import_audit_records_thunder")
    .select("*")
    .eq("workspace_id", workspaceId)
    .eq("import_job_id", jobId)
    .is("rolled_back_at", null);
  fromDb(aErr, "Loading import audit records");

  let revertedCreates = 0;
  let revertedUpdates = 0;
  let skippedModified = 0;
  const now = new Date().toISOString();

  // Undo successive updates to the same influencer in reverse write order.
  const newestFirst = (audits ?? []).reverse().sort((a, b) =>
    String(b.after_snapshot?.updated_at ?? "").localeCompare(String(a.after_snapshot?.updated_at ?? "")));
  for (const audit of newestFirst) {
    const afterSnap = (audit.after_snapshot ?? {}) as Record<string, unknown>;
    const beforeSnap = (audit.before_snapshot ?? null) as Record<string, unknown> | null;

    const { data: currentRow } = await db
      .from("influencers_thunder")
      .select(EXISTING_SELECT_FIELDS)
      .eq("workspace_id", workspaceId)
      .eq("id", audit.influencer_id)
      .is("deleted_at", null)
      .maybeSingle();

    if (!currentRow) {
      await db
        .from("import_audit_records_thunder")
        .update({ rolled_back_at: now, rolled_back_by: userId, rollback_status: "skipped_modified" })
        .eq("id", audit.id);
      skippedModified++;
      continue;
    }

    const current = currentRow as unknown as Record<string, unknown>;

    if (audit.operation === "create") {
      // Only soft-delete if untouched since import
      if (current.updated_at !== afterSnap.updated_at) {
        await db
          .from("import_audit_records_thunder")
          .update({ rolled_back_at: now, rolled_back_by: userId, rollback_status: "skipped_modified" })
          .eq("id", audit.id);
        skippedModified++;
        continue;
      }
      await db
        .from("influencers_thunder")
        .update({ deleted_at: now })
        .eq("workspace_id", workspaceId)
        .eq("id", audit.influencer_id);
      await db
        .from("import_audit_records_thunder")
        .update({ rolled_back_at: now, rolled_back_by: userId, rollback_status: "rolled_back" })
        .eq("id", audit.id);
      revertedCreates++;
      continue;
    }

    if ((audit.operation === "update" || audit.operation === "merge") && beforeSnap) {
      const revertPatch: Record<string, unknown> = {};
      for (const [k, afterVal] of Object.entries(afterSnap)) {
        if (k === "id" || k === "workspace_id" || k === "created_at" || k === "updated_at" || k === "profile_url") continue;
        const beforeVal = beforeSnap[k];
        if (JSON.stringify(beforeVal) === JSON.stringify(afterVal)) continue;
        // Only revert fields that were NOT modified afterwards by another user
        if (JSON.stringify(current[k]) === JSON.stringify(afterVal)) {
          revertPatch[k] = beforeVal ?? null;
        }
      }

      if (Object.keys(revertPatch).length === 0) {
        await db
          .from("import_audit_records_thunder")
          .update({ rolled_back_at: now, rolled_back_by: userId, rollback_status: "skipped_modified" })
          .eq("id", audit.id);
        skippedModified++;
        continue;
      }

      await db
        .from("influencers_thunder")
        .update(revertPatch)
        .eq("workspace_id", workspaceId)
        .eq("id", audit.influencer_id);
      await db
        .from("import_audit_records_thunder")
        .update({ rolled_back_at: now, rolled_back_by: userId, rollback_status: "rolled_back" })
        .eq("id", audit.id);
      revertedUpdates++;
    }
  }

  await db
    .from("import_jobs_thunder")
    .update({ status: "rolled_back", rolled_back_at: now, rolled_back_by: userId })
    .eq("workspace_id", workspaceId)
    .eq("id", jobId);

  return { jobId, revertedCreates, revertedUpdates, skippedModified };
}

// ── Reports & Sample Templates ───────────────────────────────
export function buildSampleTemplateCsv(): string {
  const headers = EXPORT_TEMPLATE_COLUMNS.map((c) => c.header);
  const row1 = EXPORT_TEMPLATE_COLUMNS.map((c) => c.example1);
  const row2 = EXPORT_TEMPLATE_COLUMNS.map((c) => c.example2);
  return buildCsvDocument(headers, [row1, row2]);
}

export function buildSampleTemplateXlsx(): Uint8Array {
  const headers = EXPORT_TEMPLATE_COLUMNS.map((c) => c.header);
  const row1 = EXPORT_TEMPLATE_COLUMNS.map((c) => c.example1);
  const row2 = EXPORT_TEMPLATE_COLUMNS.map((c) => c.example2);
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([headers, row1, row2]);
  XLSX.utils.book_append_sheet(wb, ws, "Influencers Template");
  return new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }));
}

export async function buildJobReportCsv(
  db: Db,
  workspaceId: string,
  jobId: string,
  mode: "all" | "failed",
): Promise<string> {
  const { rows } = await getImportJobDetails(db, workspaceId, jobId);
  const filtered = mode === "failed" ? rows.filter((r) => r.action === "failed") : rows;
  const headers = ["Row Number", "Action", "Status", "Influencer Name", "Instagram Handle", "Reason", "Warnings"];
  const body = filtered.map((r) => [
    r.row_number,
    r.action,
    r.status,
    r.influencer_name ?? "",
    r.handle ? `@${r.handle}` : "",
    r.reason ?? "",
    Array.isArray(r.warnings) ? r.warnings.join("; ") : "",
  ]);
  return buildCsvDocument(headers, body);
}
