import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import type { CountryCode } from "libphonenumber-js";
import { requireWorkspaceForApi } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/import/api-response";
import { normalizePrice } from "@/lib/import/cleaner";
import type { ColumnMappingRecord } from "@/lib/import/mapper";
import type { DuplicateStrategy } from "@/lib/import/pipeline";
import { createCampaign } from "@/lib/services/campaigns";
import { ensureInitialCampaignReport } from "@/lib/services/client-report";
import { listStages } from "@/lib/services/deals";
import { ServiceError, fromDb } from "@/lib/services/errors";
import { executeImportJob, attachCampaignToImportJob } from "@/lib/services/imports";

function extractRawField(raw: Record<string, string> | undefined, pattern: RegExp): string | null {
  if (!raw) return null;
  for (const [key, val] of Object.entries(raw)) {
    if (pattern.test(key.trim()) && typeof val === "string" && val.trim()) {
      return val.trim();
    }
  }
  return null;
}

function parsePaymentStatus(raw: string | null): "pending" | "partly_paid" | "paid" {
  if (!raw) return "pending";
  const lower = raw.toLowerCase();
  if (lower.includes("part")) return "partly_paid";
  if (lower === "paid" || lower.includes("completed") || lower.includes("settled")) return "paid";
  return "pending";
}

export async function POST(request: NextRequest) {
  try {
    const { db, workspace, user } = await requireWorkspaceForApi();
    const body = (await request.json().catch(() => ({}))) as {
      idempotencyKey?: string;
      sourceType?: "csv" | "excel" | "google_sheets" | "urls";
      fileName?: string | null;
      sheetName?: string | null;
      sourceUrl?: string | null;
      duplicateStrategy?: DuplicateStrategy;
      defaultCurrency?: string | null;
      defaultCountry?: CountryCode;
      autoCategorize?: boolean;
      allowCategoryOverwrite?: boolean;
      enrichmentRequired?: boolean;
      rows?: Record<string, string>[];
      mapping?: ColumnMappingRecord;
      excludedRowNumbers?: number[];
      warningRowNumbers?: number[];
      rowOverrides?: Record<number, Record<string, string>>;
      confirmedDuplicateMatches?: Record<number, string>;
      campaignAssignment?: {
        mode?: "none" | "new" | "existing";
        campaignId?: string;
        name?: string;
        brand_id?: string;
        poc_id?: string | null;
        start_date?: string | null;
        end_date?: string | null;
        objective?: string | null;
        brief?: string | null;
      };
    };

    const campaignAssignment = body.campaignAssignment;
    const assignMode = campaignAssignment?.mode ?? "none";

    if (assignMode === "new") {
      if (!campaignAssignment?.name?.trim()) {
        throw new ServiceError("Enter a campaign name before importing.", "validation");
      }
      if (!campaignAssignment?.brand_id) {
        throw new ServiceError("Choose a brand for the new campaign.", "validation");
      }
    } else if (assignMode === "existing" && !campaignAssignment?.campaignId) {
      throw new ServiceError("Choose an existing campaign to link these influencers to.", "validation");
    }

    const result = await executeImportJob(db, workspace.id, user.id, user.email, {
      idempotencyKey: body.idempotencyKey,
      sourceType: body.sourceType ?? "csv",
      fileName: body.fileName,
      sheetName: body.sheetName,
      sourceUrl: body.sourceUrl,
      duplicateStrategy: body.duplicateStrategy ?? "merge",
      defaultCurrency: body.defaultCurrency ?? null,
      defaultCountry: body.defaultCountry ?? "IN",
      autoCategorize: body.autoCategorize ?? true,
      allowCategoryOverwrite: body.allowCategoryOverwrite ?? false,
      enrichmentRequired: body.enrichmentRequired ?? false,
      rows: body.rows ?? [],
      mapping: body.mapping ?? {},
      excludedRowNumbers: body.excludedRowNumbers ?? [],
      warningRowNumbers: Array.isArray(body.warningRowNumbers) ? body.warningRowNumbers : [],
      rowOverrides: body.rowOverrides,
      confirmedDuplicateMatches: body.confirmedDuplicateMatches,
    });

    let campaign: { id: string; name: string; mode: "new" | "existing"; linkedCount: number } | null = null;

    if (assignMode === "new" || assignMode === "existing") {
      let targetCampaignId = campaignAssignment?.campaignId ?? "";
      let targetCampaignName = campaignAssignment?.name?.trim() ?? "";

      if (assignMode === "new") {
        targetCampaignId = await createCampaign(db, workspace.id, user.id, {
          brand_id: campaignAssignment!.brand_id,
          name: targetCampaignName,
          start_date: campaignAssignment?.start_date || null,
          end_date: campaignAssignment?.end_date || null,
          status: "planning",
          poc_id: campaignAssignment?.poc_id || user.id,
          objective: campaignAssignment?.objective?.trim() || null,
          brief: campaignAssignment?.brief?.trim() || null,
        });
      } else {
        const { data: existingCamp, error: campErr } = await db
          .from("campaigns_thunder")
          .select("id, name")
          .eq("workspace_id", workspace.id)
          .eq("id", targetCampaignId)
          .is("deleted_at", null)
          .maybeSingle();
        fromDb(campErr, "Loading campaign");
        if (!existingCamp) {
          throw new ServiceError("Selected campaign was not found.", "not_found");
        }
        targetCampaignName = existingCamp.name as string;
      }

      const { data: jobRows, error: jobRowsErr } = await db
        .from("import_row_results_thunder")
        .select("row_number, influencer_id, action, raw_data, normalized_data")
        .eq("workspace_id", workspace.id)
        .eq("import_job_id", result.jobId)
        .not("influencer_id", "is", null);
      fromDb(jobRowsErr, "Loading imported creators");

      const activeRows = (jobRows ?? []).filter(
        (r) => r.action !== "failed" && r.action !== "excluded" && typeof r.influencer_id === "string",
      );
      const uniqueIds = [...new Set(activeRows.map((r) => r.influencer_id as string))];

      let linkedCount = 0;
      if (uniqueIds.length > 0) {
        const existingDeals: { influencer_id: string }[] = [];
        for (let i = 0; i < uniqueIds.length; i += 200) {
          const chunk = uniqueIds.slice(i, i + 200);
          const { data, error: existingDealsErr } = await db
            .from("deals_thunder")
            .select("influencer_id")
            .eq("workspace_id", workspace.id)
            .eq("campaign_id", targetCampaignId)
            .is("deleted_at", null)
            .in("influencer_id", chunk);
          fromDb(existingDealsErr, "Checking campaign");
          if (data) existingDeals.push(...(data as { influencer_id: string }[]));
        }

        const alreadyInCampaign = new Set((existingDeals ?? []).map((d) => d.influencer_id as string));
        const rowByInfluencer = new Map<string, (typeof activeRows)[number]>();
        for (const r of activeRows) {
          const infId = r.influencer_id as string;
          if (!alreadyInCampaign.has(infId) && !rowByInfluencer.has(infId)) {
            rowByInfluencer.set(infId, r);
          }
        }

        if (rowByInfluencer.size > 0) {
          const stages = await listStages(db, workspace.id);
          const stageId = (stages.find((s) => s.name.toLowerCase() === "shortlisted") ?? stages[0])?.id;

          const dealRows = [...rowByInfluencer.entries()].map(([influencer_id, r]) => {
            const raw = (r.raw_data as Record<string, string> | null) ?? undefined;
            const norm = (r.normalized_data as { rate_currency?: string | null; rate_reel?: number | null; rate_collab?: number | null; rate_carousel?: number | null; rate_story?: number | null } | null) ?? {};
            const currency = norm.rate_currency ?? null;
            const rawClientPrice = extractRawField(raw, /^(client[_\s]?price|cost[_\s]?to[_\s]?client|client[_\s]?fee|client[_\s]?budget|budget)$/i);
            const rawPayout = extractRawField(raw, /^(payout|creator[_\s]?fee|creator[_\s]?payout|reel[_\s]?rate|cost|fee)$/i);
            const rawPaymentStatus = extractRawField(raw, /^payment[_\s]?status$/i);
            const rawProduct = extractRawField(raw, /^product$/i);

            const clientPrice = rawClientPrice ? normalizePrice(rawClientPrice, currency).amount : null;
            const payout = rawPayout
              ? normalizePrice(rawPayout, currency).amount
              : norm.rate_reel ?? norm.rate_collab ?? norm.rate_carousel ?? norm.rate_story ?? null;

            return {
              workspace_id: workspace.id,
              campaign_id: targetCampaignId,
              influencer_id,
              owner_id: user.id,
              created_by: user.id,
              ...(stageId ? { stage_id: stageId } : {}),
              ...(clientPrice !== null ? { client_price: clientPrice } : {}),
              ...(payout !== null ? { payout } : {}),
              ...(rawProduct ? { product: rawProduct.slice(0, 120) } : {}),
              payment_status: parsePaymentStatus(rawPaymentStatus),
              deliverables: [],
            };
          });

          for (let i = 0; i < dealRows.length; i += 200) {
            const { error: dealInsertErr } = await db.from("deals_thunder").insert(dealRows.slice(i, i + 200));
            fromDb(dealInsertErr, "Linking creators to campaign");
          }
          linkedCount = dealRows.length;
        }
      }

      await attachCampaignToImportJob(db, workspace.id, result.jobId, targetCampaignId, targetCampaignName);

      if (assignMode === "existing") {
        await ensureInitialCampaignReport(db, workspace.id, user.id, targetCampaignId, targetCampaignName);
      }

      revalidatePath("/campaigns");
      revalidatePath(`/campaigns/${targetCampaignId}`);
      revalidatePath(`/campaigns/${targetCampaignId}/report`);
      revalidatePath("/reports");
      campaign = {
        id: targetCampaignId,
        name: targetCampaignName,
        mode: assignMode,
        linkedCount,
      };
    }

    return NextResponse.json({ ...result, campaign });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
