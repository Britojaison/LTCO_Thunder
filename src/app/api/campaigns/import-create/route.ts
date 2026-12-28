import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { requireWorkspaceForApi } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/import/api-response";
import { normalizePrice } from "@/lib/import/cleaner";
import type { ColumnMappingRecord } from "@/lib/import/mapper";
import type { AnalyzedImportRow } from "@/lib/import/pipeline";
import { createCampaign } from "@/lib/services/campaigns";
import { listStages } from "@/lib/services/deals";
import { ServiceError, fromDb } from "@/lib/services/errors";
import { attachCampaignToImportJob, executeImportJob, prepareImportPreview } from "@/lib/services/imports";
import { linkImportedReelsToCampaign } from "@/lib/services/reel-discovery-import";

function extractRawField(raw: Record<string, string>, pattern: RegExp): string | null {
  for (const [key, val] of Object.entries(raw)) {
    if (pattern.test(key.trim()) && typeof val === "string" && val.trim()) {
      return val.trim();
    }
  }
  return null;
}

function parseDeliverablesFromCampaign(campaign: Record<string, unknown>) {
  const formats = ["reel", "story", "carousel", "collab"] as const;
  const list: { format: string; count: number }[] = [];
  for (const format of formats) {
    const raw = campaign[`deliv_${format}`];
    const num = Number(raw);
    if (Number.isFinite(num) && num > 0) {
      list.push({ format, count: Math.min(1000, Math.round(num)) });
    }
  }
  return list;
}

function buildDealExtras(row: AnalyzedImportRow, defaultDeliverables: { format: string; count: number }[]) {
  const rawClientPrice = extractRawField(row.raw, /^(client[_\s]?price|client[_\s]?fee|client[_\s]?budget|budget)$/i);
  const rawPayout = extractRawField(row.raw, /^(payout|creator[_\s]?fee|creator[_\s]?payout|fee|cost)$/i);
  const rawProduct = extractRawField(row.raw, /^product$/i);

  const clientPrice = rawClientPrice ? normalizePrice(rawClientPrice, row.normalized.rate_currency).amount : null;
  const payout = rawPayout
    ? normalizePrice(rawPayout, row.normalized.rate_currency).amount
    : row.normalized.rate_reel ??
      row.normalized.rate_collab ??
      row.normalized.rate_carousel ??
      row.normalized.rate_story ??
      null;

  return {
    client_price: clientPrice,
    payout,
    product: rawProduct ? rawProduct.slice(0, 120) : null,
    deliverables: defaultDeliverables,
  };
}

export async function POST(request: NextRequest) {
  try {
    const { db, workspace, user } = await requireWorkspaceForApi();
    const body = (await request.json().catch(() => ({}))) as {
      campaign?: Record<string, unknown>;
      rows?: Record<string, string>[];
      mapping?: ColumnMappingRecord;
      sourceType?: "csv" | "excel";
      fileName?: string | null;
      sheetName?: string | null;
    };

    const campaignInput = body.campaign ?? {};
    const rows = Array.isArray(body.rows) ? body.rows : [];
    const mapping = body.mapping ?? {};

    if (rows.length === 0) {
      throw new ServiceError("Upload an Excel or CSV file with at least one influencer row.", "validation");
    }

    const preview = await prepareImportPreview(db, workspace.id, user.id, {
      rows,
      mapping,
      options: { defaultCountry: "IN", autoCategorize: true },
    });

    const newRows = preview.rows.filter(
      (r) => r.classification === "new" || r.classification === "requires_review",
    );
    const existingRows = preview.rows.filter(
      (r) => (r.classification === "existing" || r.classification === "potential_duplicate") && Boolean(r.matchedInfluencerId),
    );
    const skippedInFile = preview.rows.filter((r) => r.classification === "duplicate_in_file").length;
    const skippedInvalid = preview.rows.filter((r) => r.classification === "invalid").length;

    if (newRows.length === 0 && existingRows.length === 0) {
      throw new ServiceError("No valid creators were found in this sheet to add to the campaign.", "validation");
    }

    const campaignId = await createCampaign(db, workspace.id, user.id, campaignInput);

    const createdIdByRow = new Map<number, string>();
    const excludedForImport = preview.rows
      .filter((r) => r.classification === "duplicate_in_file" || r.classification === "invalid" || r.classification === "potential_duplicate")
      .map((r) => r.rowNumber);

    const importResult = await executeImportJob(db, workspace.id, user.id, user.email, {
      sourceType: body.sourceType ?? "csv",
      fileName: body.fileName ?? null,
      sheetName: body.sheetName ?? null,
      duplicateStrategy: "skip",
      defaultCountry: "IN",
      autoCategorize: true,
      rows,
      mapping,
      excludedRowNumbers: excludedForImport,
    });

    const createdInfluencers = importResult.created;
    const campName = typeof campaignInput.name === "string" ? campaignInput.name.trim() : "";
    if (campName) {
      await attachCampaignToImportJob(db, workspace.id, importResult.jobId, campaignId, campName);
    }
    const failedInfluencers = importResult.failed;
    const failedRows = importResult.failedRows;

    if (newRows.length > 0) {
      const { data: jobRows, error: jobRowsErr } = await db
        .from("import_row_results_thunder")
        .select("row_number, influencer_id")
        .eq("workspace_id", workspace.id)
        .eq("import_job_id", importResult.jobId)
        .eq("action", "created")
        .not("influencer_id", "is", null);
      fromDb(jobRowsErr, "Loading imported creators");

      for (const jr of jobRows ?? []) {
        if (typeof jr.row_number === "number" && typeof jr.influencer_id === "string") {
          createdIdByRow.set(jr.row_number, jr.influencer_id);
        }
      }
    }

    const defaultDeliverables = parseDeliverablesFromCampaign(campaignInput);
    const dealByInfluencer = new Map<
      string,
      { extras: ReturnType<typeof buildDealExtras>; reelUrls: Set<string> }
    >();
    const rowToInfluencerId = new Map<number, string>();
    let linkedExisting = 0;

    for (const row of existingRows) {
      const id = row.matchedInfluencerId!;
      rowToInfluencerId.set(row.rowNumber, id);
      const existingEntry = dealByInfluencer.get(id);
      if (!existingEntry) {
        dealByInfluencer.set(id, {
          extras: buildDealExtras(row, defaultDeliverables),
          reelUrls: new Set(row.normalized.sample_posts ?? []),
        });
        linkedExisting++;
      } else {
        for (const u of row.normalized.sample_posts ?? []) existingEntry.reelUrls.add(u);
      }
    }

    for (const row of newRows) {
      const id = createdIdByRow.get(row.rowNumber);
      if (!id) continue;
      rowToInfluencerId.set(row.rowNumber, id);
      const existingEntry = dealByInfluencer.get(id);
      if (!existingEntry) {
        dealByInfluencer.set(id, {
          extras: buildDealExtras(row, defaultDeliverables),
          reelUrls: new Set(row.normalized.sample_posts ?? []),
        });
      } else {
        for (const u of row.normalized.sample_posts ?? []) existingEntry.reelUrls.add(u);
      }
    }

    // Collect Reel URLs from duplicate_in_file rows belonging to the same creator
    for (const row of preview.rows) {
      if (row.classification !== "duplicate_in_file" || row.duplicateOfRow === null) continue;
      const targetInfluencerId = rowToInfluencerId.get(row.duplicateOfRow);
      if (!targetInfluencerId) continue;
      const entry = dealByInfluencer.get(targetInfluencerId);
      if (!entry) continue;
      for (const u of row.normalized.sample_posts ?? []) entry.reelUrls.add(u);
    }

    let linkedPosts = 0;
    let syncedPosts = 0;

    if (dealByInfluencer.size > 0) {
      const stages = await listStages(db, workspace.id);
      const stageId = (stages.find((s) => s.name.toLowerCase() === "shortlisted") ?? stages[0])?.id;

      const dealRows = [...dealByInfluencer.entries()].map(([influencer_id, { extras }]) => ({
        workspace_id: workspace.id,
        campaign_id: campaignId,
        influencer_id,
        owner_id: user.id,
        created_by: user.id,
        ...(stageId ? { stage_id: stageId } : {}),
        ...(extras.client_price !== null ? { client_price: extras.client_price } : {}),
        ...(extras.payout !== null ? { payout: extras.payout } : {}),
        ...(extras.product ? { product: extras.product } : {}),
        deliverables: extras.deliverables,
      }));

      const { data: insertedDeals, error: dealErr } = await db
        .from("deals_thunder")
        .insert(dealRows)
        .select("id, influencer_id");
      fromDb(dealErr, "Linking creators to campaign");

      const dealReels: Array<{ dealId: string; reelUrls: string[] }> = [];
      for (const d of insertedDeals ?? []) {
        const entry = dealByInfluencer.get(d.influencer_id as string);
        if (entry && entry.reelUrls.size > 0) {
          dealReels.push({ dealId: d.id as string, reelUrls: [...entry.reelUrls] });
        }
      }
      if (dealReels.length > 0) {
        const linkRes = await linkImportedReelsToCampaign(db, workspace.id, user.id, dealReels);
        linkedPosts = linkRes.linkedPosts;
        syncedPosts = linkRes.syncedPosts;
      }
    }

    revalidatePath("/campaigns");
    revalidatePath(`/campaigns/${campaignId}`);
    revalidatePath(`/campaigns/${campaignId}/reels`);
    revalidatePath(`/campaigns/${campaignId}/report`);
    revalidatePath("/influencers");
    revalidatePath("/reels");
    revalidatePath("/reports");

    return NextResponse.json({
      campaignId,
      createdInfluencers,
      linkedExisting,
      linkedPosts,
      syncedPosts,
      skippedInFile,
      skippedInvalid,
      failedInfluencers,
      failedRows,
      linkedTotal: dealByInfluencer.size,
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
