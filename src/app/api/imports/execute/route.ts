import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import type { CountryCode } from "libphonenumber-js";
import { requireWorkspaceForApi } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/import/api-response";
import { computeRowFinancials } from "@/lib/import/financial-calc";
import { extractEmailStatusRaw, normalizeEmailStatus } from "@/lib/import/email-status";
import { validatePaymentAndInvoice } from "@/lib/import/payment-status";
import type { ColumnMappingRecord } from "@/lib/import/mapper";
import type { DuplicateStrategy } from "@/lib/import/pipeline";
import { createCampaign } from "@/lib/services/campaigns";
import { ensureInitialCampaignReport } from "@/lib/services/client-report";
import { listStages } from "@/lib/services/deals";
import { listMembers } from "@/lib/services/team";
import { ServiceError, fromDb, isMissingColumn } from "@/lib/services/errors";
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
      acknowledgedFinancialMismatchRows?: number[];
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
      acknowledgedFinancialMismatchRows: Array.isArray(body.acknowledgedFinancialMismatchRows)
        ? body.acknowledgedFinancialMismatchRows
        : [],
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
        const rowsByInfluencer = new Map<string, (typeof activeRows)>();
        for (const r of activeRows) {
          const infId = r.influencer_id as string;
          if (!alreadyInCampaign.has(infId)) {
            const list = rowsByInfluencer.get(infId) ?? [];
            list.push(r);
            rowsByInfluencer.set(infId, list);
          }
        }

        const getMappedRaw = (raw: Record<string, string> | undefined, target: string) => {
          if (!raw) return null;
          for (const [col, mappedTarget] of Object.entries(body.mapping ?? {})) {
            if (mappedTarget === target && typeof raw[col] === "string" && raw[col].trim()) {
              return raw[col].trim();
            }
          }
          return null;
        };

        if (rowsByInfluencer.size > 0) {
          const [stages, members] = await Promise.all([
            listStages(db, workspace.id),
            listMembers(db, workspace.id).catch(() => []),
          ]);
          const stageId = (stages.find((s) => s.name.toLowerCase() === "shortlisted") ?? stages[0])?.id;
          const memberIdByLabel = new Map<string, string>();
          for (const m of members) {
            if (m.full_name?.trim()) memberIdByLabel.set(m.full_name.trim().toLowerCase(), m.user_id);
            if (m.email?.trim()) memberIdByLabel.set(m.email.trim().toLowerCase(), m.user_id);
          }

          const dealRows = [...rowsByInfluencer.entries()].map(([influencer_id, rows]) => {
            const r = rows[0];
            const raw = (r.raw_data as Record<string, string> | null) ?? undefined;
            const norm = (r.normalized_data as {
              rate_currency?: string | null; rate_reel?: number | null; rate_collab?: number | null;
              rate_carousel?: number | null; rate_story?: number | null; sample_posts?: string[];
              avg_reel_views?: number | null; avg_likes?: number | null; avg_comments?: number | null;
              custom_fields?: Record<string, unknown>;
            } | null) ?? {};
            const currency = norm.rate_currency ?? null;
            const fin = raw ? computeRowFinancials(raw, body.mapping, currency) : null;
            const payInvoice = raw ? validatePaymentAndInvoice(raw, body.mapping) : null;
            const emailStatus = raw ? normalizeEmailStatus(extractEmailStatusRaw(raw, body.mapping)).status : "unknown";
            const rawProduct = getMappedRaw(raw, "__deal_product__") ?? extractRawField(raw, /^product$/i);
            const rawPoc = getMappedRaw(raw, "__deal_poc__") ?? extractRawField(raw, /^(?:(?:campaign|agency|account)[_\s]*)?poc(?:[_\s]*name)?$/i);
            const resolvedOwnerId = rawPoc ? (memberIdByLabel.get(rawPoc.toLowerCase()) ?? null) : user.id;

            const clientPrice =
              fin && fin.errors.length === 0 && fin.costToClient !== null && fin.costToClient >= 0
                ? fin.costToClient
                : null;
            const payout =
              fin && fin.errors.length === 0 && fin.costToInfluencer !== null && fin.costToInfluencer >= 0
                ? fin.costToInfluencer
                : norm.rate_reel ?? norm.rate_collab ?? norm.rate_carousel ?? norm.rate_story ?? null;

            return {
              workspace_id: workspace.id,
              campaign_id: targetCampaignId,
              influencer_id,
              owner_id: resolvedOwnerId,
              created_by: user.id,
              ...(stageId ? { stage_id: stageId } : {}),
              ...(clientPrice !== null ? { client_price: clientPrice } : {}),
              ...(payout !== null ? { payout } : {}),
              ...(rawProduct ? { product: rawProduct.slice(0, 120) } : {}),
              ...(payInvoice?.invoiceUrl ? { invoice_path: payInvoice.invoiceUrl.slice(0, 500) } : {}),
              payment_status: payInvoice ? payInvoice.paymentStatus.status : "pending",
              email_status: emailStatus,
              deliverables: [],
            };
          });

          const insertedDeals: { id: string; influencer_id: string }[] = [];
          for (let i = 0; i < dealRows.length; i += 200) {
            const batch = dealRows.slice(i, i + 200);
            let { data: createdDeals, error: dealInsertErr } = await db
              .from("deals_thunder")
              .insert(batch)
              .select("id, influencer_id");
            if (isMissingColumn(dealInsertErr, "email_status")) {
              const fallbackBatch = batch.map(({ email_status: _omit, ...rest }) => {
                void _omit;
                return rest;
              });
              const retry = await db
                .from("deals_thunder")
                .insert(fallbackBatch)
                .select("id, influencer_id");
              createdDeals = retry.data;
              dealInsertErr = retry.error;
            }
            fromDb(dealInsertErr, "Linking creators to campaign");
            if (createdDeals) insertedDeals.push(...(createdDeals as { id: string; influencer_id: string }[]));
          }
          linkedCount = dealRows.length;

          const dealIdByInfluencer = new Map(insertedDeals.map((d) => [d.influencer_id, d.id]));
          const postRows: { workspace_id: string; deal_id: string; url: string; format: string; created_by: string }[] = [];
          const metricsByPostKey = new Map<string, { views: number | null; likes: number | null; comments: number | null; shares: number | null; saves: number | null; reposts: number | null }>();

          for (const [influencer_id, rows] of rowsByInfluencer.entries()) {
            const dealId = dealIdByInfluencer.get(influencer_id);
            if (!dealId) continue;
            for (const row of rows) {
              const n = (row.normalized_data as { sample_posts?: string[]; avg_reel_views?: number | null; avg_likes?: number | null; avg_comments?: number | null; custom_fields?: Record<string, unknown> } | null) ?? {};
              for (const url of n.sample_posts ?? []) {
                const key = `${dealId}::${url}`;
                if (metricsByPostKey.has(key)) continue;
                const format = url.includes("/reel/") ? "reel" : "post";
                postRows.push({ workspace_id: workspace.id, deal_id: dealId, url, format, created_by: user.id });
                metricsByPostKey.set(key, {
                  views: n.avg_reel_views ?? null,
                  likes: n.avg_likes ?? null,
                  comments: n.avg_comments ?? null,
                  shares: typeof n.custom_fields?.avg_shares === "number" ? n.custom_fields.avg_shares : null,
                  saves: typeof n.custom_fields?.avg_saves === "number" ? n.custom_fields.avg_saves : null,
                  reposts: typeof n.custom_fields?.avg_reposts === "number" ? n.custom_fields.avg_reposts : null,
                });
              }
            }
          }

          if (postRows.length > 0) {
            const insertedPosts: { id: string; deal_id: string; url: string }[] = [];
            for (let i = 0; i < postRows.length; i += 200) {
              const { data: createdPosts, error: postErr } = await db
                .from("posts_thunder")
                .insert(postRows.slice(i, i + 200))
                .select("id, deal_id, url");
              fromDb(postErr, "Saving campaign posts");
              if (createdPosts) insertedPosts.push(...(createdPosts as { id: string; deal_id: string; url: string }[]));
            }

            const metricRows = insertedPosts
              .map((p) => {
                const m = metricsByPostKey.get(`${p.deal_id}::${p.url}`);
                if (!m || Object.values(m).every((v) => v === null)) return null;
                return {
                  workspace_id: workspace.id,
                  post_id: p.id,
                  snapshot_point: "adhoc",
                  ...m,
                  created_by: user.id,
                };
              })
              .filter((r): r is NonNullable<typeof r> => r !== null);

            for (let i = 0; i < metricRows.length; i += 200) {
              const { error: metricErr } = await db.from("metric_snapshots_thunder").insert(metricRows.slice(i, i + 200));
              fromDb(metricErr, "Saving post metrics");
            }
          }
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
