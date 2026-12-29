import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { requireWorkspaceForApi } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/import/api-response";
import type { ColumnMappingRecord } from "@/lib/import/mapper";
import { getCampaign } from "@/lib/services/campaigns";
import { listStages } from "@/lib/services/deals";
import { ServiceError, fromDb } from "@/lib/services/errors";
import { normalizeHandle } from "@/lib/services/influencers";
import {
  attachCampaignToImportJob,
  executeImportJob,
  prepareImportPreview,
  requireImportPermission,
} from "@/lib/services/imports";
import { linkImportedReelsToCampaign } from "@/lib/services/reel-discovery-import";

type RequestBody = {
  mode?: "preview" | "execute";
  rows?: Record<string, string>[];
  mapping?: ColumnMappingRecord;
  sourceType?: "csv" | "excel" | "google_sheets" | "text" | "pasted_text";
  fileName?: string | null;
  sheetName?: string | null;
  manualHandles?: Record<number, string>;
  manualInfluencerIds?: Record<number, string>;
  confirmCompleted?: boolean;
};

function applyManualResolutions(
  rows: Record<string, string>[],
  mapping: ColumnMappingRecord,
  manualHandles?: Record<number, string>,
): { rows: Record<string, string>[]; mapping: ColumnMappingRecord } {
  const nextRows = rows.map((r) => ({ ...r }));
  const nextMapping: ColumnMappingRecord = { ...mapping };

  if (!manualHandles || Object.keys(manualHandles).length === 0) {
    return { rows: nextRows, mapping: nextMapping };
  }

  let handleCol = Object.entries(nextMapping).find(([, target]) => target === "handle")?.[0];
  let hasManualCol = false;

  for (const [rowNumStr, rawHandle] of Object.entries(manualHandles)) {
    const idx = Number(rowNumStr) - 1;
    const norm = rawHandle ? normalizeHandle(rawHandle) : "";
    if (!norm || idx < 0 || idx >= nextRows.length) continue;
    if (!handleCol) {
      handleCol = "__manual_handle";
      hasManualCol = true;
    }
    nextRows[idx][handleCol] = norm;
  }

  if (hasManualCol && handleCol) {
    nextMapping[handleCol] = "handle";
  }
  return { rows: nextRows, mapping: nextMapping };
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id: campaignId } = await context.params;
    const { db, workspace, user } = await requireWorkspaceForApi();
    await requireImportPermission(db, workspace.id, user.id);

    const campaign = await getCampaign(db, workspace.id, campaignId);
    const body = (await request.json().catch(() => ({}))) as RequestBody;
    const rawRows = Array.isArray(body.rows) ? body.rows : [];
    const rawMapping = body.mapping ?? {};

    if (rawRows.length === 0) {
      throw new ServiceError("Provide at least one Reel link or spreadsheet row to import.", "validation");
    }

    const { rows, mapping } = applyManualResolutions(rawRows, rawMapping, body.manualHandles);

    const preview = await prepareImportPreview(db, workspace.id, user.id, {
      rows,
      mapping,
      options: { defaultCountry: "IN", autoCategorize: true },
    });

    if (body.mode === "preview") {
      const { data: workspaceInfluencers } = await db
        .from("influencers_thunder")
        .select("id, name, handle")
        .eq("workspace_id", workspace.id)
        .is("deleted_at", null)
        .order("name")
        .limit(500);

      const unresolvedRows = preview.rows
        .filter((r) => !r.normalized.handle && !body.manualInfluencerIds?.[r.rowNumber])
        .map((r) => ({
          rowNumber: r.rowNumber,
          reelUrls: r.normalized.sample_posts,
          reason: r.warnings[0] ?? r.errors[0] ?? "Creator username could not be identified",
        }));

      return NextResponse.json({
        campaign: { id: campaign.id, name: campaign.name, status: campaign.status },
        summary: preview.summary,
        rows: preview.rows.map((r) => ({
          rowNumber: r.rowNumber,
          name: r.normalized.name,
          handle: r.normalized.handle,
          followers: r.normalized.followers,
          reelUrls: r.normalized.sample_posts,
          classification: r.classification,
          matchedInfluencerId: r.matchedInfluencerId,
          warnings: r.warnings,
          errors: r.errors,
        })),
        unresolvedRows,
        workspaceInfluencers: workspaceInfluencers ?? [],
      });
    }

    // Execute mode
    const isClosed = campaign.status === "completed" || campaign.status === "archived";
    if (isClosed && !body.confirmCompleted) {
      throw new ServiceError(
        "This campaign is closed. Explicit confirmation is required to import Reels.",
        "validation",
      );
    }

    const manualInfluencerIds = body.manualInfluencerIds ?? {};
    const excludedForImport = preview.rows
      .filter(
        (r) =>
          r.classification === "duplicate_in_file" ||
          r.classification === "invalid" ||
          r.classification === "potential_duplicate" ||
          Boolean(manualInfluencerIds[r.rowNumber]),
      )
      .map((r) => r.rowNumber);

    const importResult = await executeImportJob(db, workspace.id, user.id, user.email, {
      sourceType:
        body.sourceType === "excel" || body.sourceType === "google_sheets"
          ? body.sourceType
          : "csv",
      fileName: body.fileName ?? "campaign-reels-import",
      sheetName: body.sheetName ?? null,
      duplicateStrategy: "skip",
      defaultCountry: "IN",
      autoCategorize: true,
      rows,
      mapping,
      excludedRowNumbers: excludedForImport,
    });

    await attachCampaignToImportJob(db, workspace.id, importResult.jobId, campaign.id, campaign.name);

    const createdIdByRow = new Map<number, string>();
    const { data: jobRows } = await db
      .from("import_row_results_thunder")
      .select("row_number, influencer_id")
      .eq("workspace_id", workspace.id)
      .eq("import_job_id", importResult.jobId)
      .eq("action", "created")
      .not("influencer_id", "is", null);

    for (const jr of jobRows ?? []) {
      if (typeof jr.row_number === "number" && typeof jr.influencer_id === "string") {
        createdIdByRow.set(jr.row_number, jr.influencer_id);
      }
    }

    // Collect all Reel URLs per deduplicated influencer
    const reelsByInfluencer = new Map<string, Set<string>>();
    const rowToInfluencer = new Map<number, string>();

    for (const row of preview.rows) {
      const manualInfId = manualInfluencerIds[row.rowNumber];
      const infId =
        manualInfId ||
        (row.classification === "existing" || row.classification === "potential_duplicate"
          ? row.matchedInfluencerId
          : createdIdByRow.get(row.rowNumber)) ||
        null;

      if (!infId) continue;
      rowToInfluencer.set(row.rowNumber, infId);
      const set = reelsByInfluencer.get(infId) ?? new Set<string>();
      for (const u of row.normalized.sample_posts ?? []) set.add(u);
      reelsByInfluencer.set(infId, set);
    }

    for (const row of preview.rows) {
      if (row.classification !== "duplicate_in_file" || row.duplicateOfRow === null) continue;
      const targetId = rowToInfluencer.get(row.duplicateOfRow);
      if (!targetId) continue;
      const set = reelsByInfluencer.get(targetId) ?? new Set<string>();
      for (const u of row.normalized.sample_posts ?? []) set.add(u);
      reelsByInfluencer.set(targetId, set);
    }

    if (reelsByInfluencer.size === 0) {
      throw new ServiceError("No valid creators or Reel links could be linked to this campaign.", "validation");
    }

    const stages = await listStages(db, workspace.id);
    const publishedStage =
      stages.find((s) => /^(posted|published|live)$/i.test(s.name.trim())) ??
      stages.find((s) => s.kind === "done") ??
      stages[stages.length - 1];
    const stagePositionById = new Map(stages.map((s) => [s.id, s]));

    // Reuse existing campaign deals to skip duplicate assignments & preserve manual pricing/deal info
    const { data: existingDeals, error: dealsErr } = await db
      .from("deals_thunder")
      .select("id, influencer_id, stage_id")
      .eq("workspace_id", workspace.id)
      .eq("campaign_id", campaign.id)
      .is("deleted_at", null);
    fromDb(dealsErr, "Loading existing campaign deals");

    const dealIdByInfluencer = new Map<string, { dealId: string; stageId: string | null }>();
    for (const d of existingDeals ?? []) {
      dealIdByInfluencer.set(d.influencer_id as string, {
        dealId: d.id as string,
        stageId: (d.stage_id as string | null) ?? null,
      });
    }

    const toCreateDeals: Array<Record<string, unknown>> = [];
    for (const influencerId of reelsByInfluencer.keys()) {
      if (dealIdByInfluencer.has(influencerId)) continue;
      toCreateDeals.push({
        workspace_id: workspace.id,
        campaign_id: campaign.id,
        influencer_id: influencerId,
        owner_id: user.id,
        created_by: user.id,
        ...(publishedStage ? { stage_id: publishedStage.id } : {}),
        deliverables: [],
      });
    }

    if (toCreateDeals.length > 0) {
      const { data: createdDeals, error: insertDealsErr } = await db
        .from("deals_thunder")
        .insert(toCreateDeals)
        .select("id, influencer_id, stage_id");
      fromDb(insertDealsErr, "Assigning influencers to campaign");
      for (const d of createdDeals ?? []) {
        dealIdByInfluencer.set(d.influencer_id as string, {
          dealId: d.id as string,
          stageId: (d.stage_id as string | null) ?? null,
        });
      }
    }

    // Link all imported Reels & refresh available metrics
    const dealReels: Array<{ dealId: string; reelUrls: string[] }> = [];
    for (const [influencerId, urlSet] of reelsByInfluencer) {
      const deal = dealIdByInfluencer.get(influencerId);
      if (!deal || urlSet.size === 0) continue;
      dealReels.push({ dealId: deal.dealId, reelUrls: [...urlSet] });
    }

    const { linkedPosts, syncedPosts, skippedDuplicates } = await linkImportedReelsToCampaign(
      db,
      workspace.id,
      user.id,
      dealReels,
    );

    // Advance early open-stage deals to publishedStage when Reels are linked
    if (publishedStage) {
      const advanceIds: string[] = [];
      for (const [influencerId, urlSet] of reelsByInfluencer) {
        if (urlSet.size === 0) continue;
        const deal = dealIdByInfluencer.get(influencerId);
        if (!deal) continue;
        const currentStage = deal.stageId ? stagePositionById.get(deal.stageId) : undefined;
        if (
          !currentStage ||
          (currentStage.kind === "open" && currentStage.position < publishedStage.position)
        ) {
          advanceIds.push(deal.dealId);
        }
      }
      if (advanceIds.length > 0) {
        await db
          .from("deals_thunder")
          .update({ stage_id: publishedStage.id })
          .eq("workspace_id", workspace.id)
          .in("id", advanceIds);
      }
    }

    revalidatePath("/campaigns");
    revalidatePath(`/campaigns/${campaign.id}`);
    revalidatePath(`/campaigns/${campaign.id}/pipeline`);
    revalidatePath(`/campaigns/${campaign.id}/deals`);
    revalidatePath(`/campaigns/${campaign.id}/performance`);
    revalidatePath(`/campaigns/${campaign.id}/reels`);
    revalidatePath(`/campaigns/${campaign.id}/report`);
    revalidatePath("/influencers");
    revalidatePath("/reels");

    return NextResponse.json({
      campaignId: campaign.id,
      createdInfluencers: importResult.created,
      assignedDeals: toCreateDeals.length,
      linkedPosts,
      syncedPosts,
      skippedDuplicates: skippedDuplicates.length,
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
