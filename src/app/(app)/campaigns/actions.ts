"use server";

import { redirect } from "next/navigation";
import { refresh, revalidatePath } from "next/cache";
import { requireWorkspace, requireWorkspaceRole, WORKSPACE_WRITE_ROLES } from "@/lib/auth";
import { formToDefaults, formToObject } from "@/lib/form";
import { ServiceError } from "@/lib/services/errors";
import { z } from "zod";
import { createCampaign, updateCampaign, deleteCampaign, duplicateCampaign, setCampaignStatus, setCampaignPoc, addInfluencersToCampaign, quickAddToCampaign } from "@/lib/services/campaigns";
import { togglePinCampaign } from "@/lib/services/productivity";
import { updateCampaignDealCosts, type CampaignDealCostEntry } from "@/lib/services/deals";

export type FormState = { error?: string; values?: Record<string, string | string[]> };
const message = (e: unknown) => (e instanceof ServiceError ? e.message : "Something went wrong. Please try again.");

export async function createCampaignAction(_: FormState, form: FormData): Promise<FormState> {
  const { db, workspace, user } = await requireWorkspace();
  let id: string;
  try {
    id = await createCampaign(db, workspace.id, user.id, formToObject(form));
    revalidatePath("/campaigns");
  } catch (e) {
    return { error: message(e), values: formToDefaults(form) };
  }
  redirect(`/campaigns/${id}`);
}

const dealCostsSchema = z.array(
  z.object({
    dealId: z.string(),
    influencerName: z.string().optional(),
    costToClient: z.string(),
    costToInfluencer: z.string(),
    profit: z.string(),
  }),
);

export async function updateCampaignAction(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { db, workspace } = await requireWorkspace();
  try {
    const rawCosts = form.get("deal_costs_json");
    let dealCosts: CampaignDealCostEntry[] = [];
    if (typeof rawCosts === "string" && rawCosts.trim()) {
      const parsedJson = JSON.parse(rawCosts) as unknown;
      const parsedCosts = dealCostsSchema.safeParse(parsedJson);
      if (!parsedCosts.success) {
        throw new ServiceError("Invalid influencer cost payload.", "validation");
      }
      dealCosts = parsedCosts.data;
    }

    await updateCampaign(db, workspace.id, id, formToObject(form));
    if (dealCosts.length > 0) {
      await updateCampaignDealCosts(db, workspace.id, id, dealCosts);
    }
    revalidatePath("/campaigns");
    revalidatePath(`/campaigns/${id}`);
    revalidatePath(`/campaigns/${id}/deals`);
    revalidatePath(`/campaigns/${id}/performance`);
    revalidatePath("/dashboard");
  } catch (e) {
    return { error: message(e), values: formToDefaults(form) };
  }
  redirect(`/campaigns/${id}`);
}

export async function deleteCampaignAction(id: string): Promise<{ error?: string }> {
  const { db, workspace } = await requireWorkspace();
  try {
    await deleteCampaign(db, workspace.id, id);
    revalidatePath("/campaigns");
    revalidatePath(`/campaigns/${id}`);
    return {};
  } catch (e) {
    return { error: message(e) };
  }
}

export async function setStatusAction(id: string, form: FormData) {
  const { db, workspace } = await requireWorkspace();
  await setCampaignStatus(db, workspace.id, id, String(form.get("status")));
  refresh();
}

export async function togglePinCampaignAction(
  campaignId: string,
): Promise<{ pinned?: boolean; error?: string }> {
  const { db, workspace, user } = await requireWorkspace();
  try {
    const res = await togglePinCampaign(db, workspace.id, user.id, campaignId);
    revalidatePath("/campaigns");
    return res;
  } catch (e) {
    return { error: message(e) };
  }
}

export async function duplicateCampaignAction(
  sourceCampaignId: string,
  input: {
    name: string;
    start_date?: string;
    end_date?: string;
    copyInfluencers?: boolean;
  },
): Promise<{ id?: string; error?: string }> {
  const ctx = await requireWorkspace();
  try {
    await requireWorkspaceRole(ctx, WORKSPACE_WRITE_ROLES);
    const res = await duplicateCampaign(
      ctx.db,
      ctx.workspace.id,
      ctx.user.id,
      sourceCampaignId,
      input,
    );
    revalidatePath("/campaigns");
    revalidatePath("/dashboard");
    return { id: res.id };
  } catch (e) {
    return { error: message(e) };
  }
}

export async function setPocAction(id: string, form: FormData) {
  const { db, workspace } = await requireWorkspace();
  await setCampaignPoc(db, workspace.id, id, String(form.get("poc_id") ?? ""));
  refresh();
}

export async function addFromPreviousAction(campaignId: string, influencerIds: string[], copyFrom: string | null): Promise<{ ok?: string; error?: string }> {
  const { db, workspace, user } = await requireWorkspace();
  try {
    const { added, skipped } = await addInfluencersToCampaign(db, workspace.id, user.id, campaignId, influencerIds, copyFrom ?? undefined);
    refresh();
    return { ok: `Added ${added} as Shortlisted${copyFrom ? ", with price, payout and product copied" : ""}${skipped ? ` (${skipped} already in the campaign)` : ""}.` };
  } catch (e) {
    return { error: message(e) };
  }
}

export async function addToThisCampaignAction(campaignId: string, influencerIds: string[]): Promise<{ ok?: string; error?: string }> {
  const { db, workspace, user } = await requireWorkspace();
  try {
    const { added, skipped } = await addInfluencersToCampaign(db, workspace.id, user.id, campaignId, influencerIds);
    refresh();
    return { ok: `Added ${added} as Shortlisted${skipped ? ` (${skipped} already in the campaign)` : ""}.` };
  } catch (e) {
    return { error: message(e) };
  }
}

export type QuickAddState = { error?: string; result?: import("@/lib/services/campaigns").QuickAddResult; values?: Record<string, string | string[]> };

export async function quickAddAction(campaignId: string, _: QuickAddState, form: FormData): Promise<QuickAddState> {
  const { db, workspace, user } = await requireWorkspace();
  try {
    const result = await quickAddToCampaign(db, workspace.id, user.id, campaignId, formToObject(form));
    refresh();
    return { result };
  } catch (e) {
    return { error: message(e), values: formToDefaults(form) };
  }
}
