"use server";

import { redirect } from "next/navigation";
import { refresh, revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/auth";
import { formToDefaults, formToObject } from "@/lib/form";
import { ServiceError, isMissingColumn } from "@/lib/services/errors";
import { filtersFromParams, filtersToQuery } from "@/lib/services/filters";
import { briefToFilters } from "@/lib/services/brief-search";
import { workspaceVocab } from "@/lib/services/lists";
import { saveSearch, deleteSavedSearch } from "@/lib/services/saved-searches";
import { addInfluencersToCampaign } from "@/lib/services/campaigns";
import {
  createInfluencer, updateInfluencer, setBlacklist, softDeleteInfluencer, restoreInfluencer,
  addCompetitorPromo, removeCompetitorPromo, approvePending, rejectPending, findByHandle, setCreatorPortrait,
  listInfluencersForIgRefresh, countActiveLinksForInfluencers, bulkSoftDeleteInfluencers, type IgRefreshTarget,
} from "@/lib/services/influencers";
import type { Filters } from "@/lib/services/filters";
import {
  cacheInstagramCoverImage,
  inferNichesFromBio,
  lookupProfile,
  refreshInfluencerFromInstagram,
  type ProfileLookup,
} from "@/lib/services/instagram";
import { extractInstagramSearchHandle } from "@/lib/reel-links";

// Actions are thin: check the session, call a service, map errors to a message.
const message = (e: unknown) => (e instanceof ServiceError ? e.message : "Something went wrong. Please try again.");
const ARRAY_FIELDS = ["languages", "formats", "content_styles"];

export type FormState = { error?: string; values?: Record<string, string | string[]>; ok?: string };

// ── Search ───────────────────────────────────────────────────
export async function briefSearchAction(_: FormState, form: FormData): Promise<FormState> {
  const brief = String(form.get("brief") ?? "");
  const { db, workspace } = await requireWorkspace();
  let query: string;
  try {
    const vocab = await workspaceVocab(db, workspace.id);
    const filters = await briefToFilters(brief, vocab);
    query = filtersToQuery(filters, { brief: brief.trim().slice(0, 300), view: form.get("view") === "list" ? "list" : undefined });
  } catch (e) {
    return { error: message(e), values: { brief } };
  }
  redirect(`/influencers${query || "?brief=" + encodeURIComponent(brief)}`);
}

export async function saveSearchAction(_: FormState, form: FormData): Promise<FormState> {
  const { db, workspace, user } = await requireWorkspace();
  const filters = filtersFromParams(Object.fromEntries(new URLSearchParams(String(form.get("query") ?? ""))));
  try {
    await saveSearch(db, workspace.id, user.id, String(form.get("name") ?? ""), filters);
  } catch (e) {
    return { error: message(e) };
  }
  refresh();
  return { ok: "Saved" };
}

export async function deleteSavedSearchAction(form: FormData) {
  const { db, workspace } = await requireWorkspace();
  await deleteSavedSearch(db, workspace.id, String(form.get("id")));
  refresh();
}

export async function addToCampaignAction(campaignId: string, influencerIds: string[]): Promise<FormState> {
  const { db, workspace, user } = await requireWorkspace();
  try {
    const { added, skipped } = await addInfluencersToCampaign(db, workspace.id, user.id, campaignId, influencerIds);
    refresh();
    return { ok: `Added ${added} to the campaign as Shortlisted${skipped ? ` (${skipped} already there)` : ""}.` };
  } catch (e) {
    return { error: message(e) };
  }
}

// ── Create / edit ────────────────────────────────────────────
export async function createInfluencerAction(_: FormState, form: FormData): Promise<FormState> {
  const { db, workspace, user } = await requireWorkspace();
  let id: string;
  try {
    id = await createInfluencer(db, workspace.id, user.id, formToObject(form, ARRAY_FIELDS));
  } catch (e) {
    return { error: message(e), values: formToDefaults(form) };
  }
  redirect(`/influencers/${id}`);
}

export async function updateInfluencerAction(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { db, workspace } = await requireWorkspace();
  try {
    await updateInfluencer(db, workspace.id, id, formToObject(form, ARRAY_FIELDS));
  } catch (e) {
    return { error: message(e), values: formToDefaults(form) };
  }
  redirect(`/influencers/${id}`);
}

// ── Profile actions ──────────────────────────────────────────
export async function saveCreatorPortraitAction(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { db, workspace } = await requireWorkspace();
  const file = form.get("portrait");
  const remove = form.get("remove") === "true";
  if (!remove && (!(file instanceof File) || !file.size)) return { error: "Choose a portrait to upload." };
  try {
    await setCreatorPortrait(db, workspace.id, id, remove ? null : file as File);
  } catch (e) {
    return { error: message(e) };
  }
  refresh();
  return { ok: remove ? "Portrait removed." : "Portrait saved." };
}

export async function blacklistAction(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { db, workspace } = await requireWorkspace();
  try {
    await setBlacklist(db, workspace.id, id, form.get("blacklisted") === "true", String(form.get("reason") ?? ""));
  } catch (e) {
    return { error: message(e) };
  }
  refresh();
  return {};
}

export async function deleteInfluencerAction(id: string) {
  const { db, workspace } = await requireWorkspace();
  await softDeleteInfluencer(db, workspace.id, id);
  refresh();
}

export async function checkInfluencerLinksAction(
  ids: string[],
): Promise<{ linkedDeals: number; linkedReels: number; error?: string }> {
  const { db, workspace } = await requireWorkspace();
  try {
    return await countActiveLinksForInfluencers(db, workspace.id, ids);
  } catch (e) {
    return { linkedDeals: 0, linkedReels: 0, error: message(e) };
  }
}

export async function bulkDeleteInfluencersAction(
  ids: string[],
): Promise<{ deletedCount?: number; error?: string }> {
  const { db, workspace } = await requireWorkspace();
  try {
    const deletedCount = await bulkSoftDeleteInfluencers(db, workspace.id, ids);
    refresh();
    return { deletedCount };
  } catch (e) {
    return { error: message(e) };
  }
}

export async function restoreInfluencerAction(id: string): Promise<FormState> {
  const { db, workspace } = await requireWorkspace();
  try {
    await restoreInfluencer(db, workspace.id, id);
  } catch (e) {
    return { error: message(e) };
  }
  refresh();
  return {};
}

export async function addPromoAction(influencerId: string, _: FormState, form: FormData): Promise<FormState> {
  const { db, workspace } = await requireWorkspace();
  try {
    await addCompetitorPromo(db, workspace.id, influencerId, formToObject(form));
  } catch (e) {
    return { error: message(e), values: formToDefaults(form) };
  }
  refresh();
  return {};
}

export async function removePromoAction(form: FormData) {
  const { db, workspace } = await requireWorkspace();
  await removeCompetitorPromo(db, workspace.id, String(form.get("id")));
  refresh();
}

// ── Review queue ─────────────────────────────────────────────
export async function approvePendingAction(form: FormData) {
  const { db } = await requireWorkspace();
  await approvePending(db, String(form.get("id")));
  refresh();
}

export async function rejectPendingAction(form: FormData) {
  const { db, workspace, user } = await requireWorkspace();
  await rejectPending(db, workspace.id, user.id, String(form.get("id")));
  refresh();
}

// ── Instagram (Business Discovery) ───────────────────────────
export async function lookupInstagramAction(
  handle: string,
  withCover = false,
): Promise<{ error?: string; profile?: ProfileLookup; existing?: { id: string; name: string } }> {
  const { db, workspace } = await requireWorkspace();
  try {
    const [profile, existing] = await Promise.all([
      lookupProfile(handle, withCover ? [] : undefined),
      findByHandle(db, workspace.id, handle),
    ]);
    return { profile, existing: existing ? { id: existing.id, name: existing.name } : undefined };
  } catch (e) {
    return { error: message(e) };
  }
}

export async function quickAddInstagramAction(rawHandle: string, extraNiche?: string): Promise<{
  error?: string;
  id?: string;
  handle?: string;
  name?: string;
  alreadyExists?: boolean;
}> {
  const parsed = extractInstagramSearchHandle(rawHandle);
  if (!parsed) return { error: "Enter a valid Instagram handle." };
  const { db, workspace, user } = await requireWorkspace();
  try {
    const existing = await findByHandle(db, workspace.id, parsed.handle);
    if (existing) {
      return { id: existing.id, handle: existing.handle ?? parsed.handle, name: existing.name, alreadyExists: true };
    }
    const profile = await lookupProfile(parsed.handle, []);
    const displayName = profile.name?.trim() || profile.handle;
    const extra = extraNiche?.trim().toLowerCase();
    const nicheTags = [...new Set([...(extra ? [extra] : []), ...inferNichesFromBio(profile.bio)])];
    const id = await createInfluencer(db, workspace.id, user.id, {
      name: displayName,
      handle: profile.handle,
      followers: profile.followers,
      avg_reel_views: profile.avg_reel_views,
      engagement_rate: profile.engagement_rate,
      niche_tags: nicheTags,
      open_to_barter: false,
    });
    if (profile.instagram_cover_url) {
      const { error } = await db
        .from("influencers_thunder")
        .update({ instagram_cover_url: profile.instagram_cover_url })
        .eq("workspace_id", workspace.id)
        .eq("id", id);
      if (!isMissingColumn(error, "instagram_cover_url") && !error) {
        await cacheInstagramCoverImage(db, workspace.id, id, profile.instagram_cover_url).catch(() => null);
      }
    }
    refresh();
    return { id, handle: profile.handle, name: displayName };
  } catch (e) {
    return { error: message(e) };
  }
}

export async function listInfluencersForIgRefreshAction(
  filters: Filters,
  selectedIds?: string[],
): Promise<{ error?: string; targets?: IgRefreshTarget[] }> {
  const { db, workspace } = await requireWorkspace();
  try {
    const targets = await listInfluencersForIgRefresh(db, workspace.id, filters, selectedIds);
    return { targets };
  } catch (e) {
    return { error: message(e) };
  }
}

export async function refreshInfluencerIgAction(
  id: string,
  options?: { revalidate?: boolean },
): Promise<{ error?: string; ok?: string }> {
  const { db, workspace } = await requireWorkspace();
  try {
    const p = await refreshInfluencerFromInstagram(db, workspace.id, id);
    if (options?.revalidate !== false) refresh();
    const imageMessage = {
      updated: "Instagram cover refreshed.",
      migration_required: "Apply Supabase migration 20261204000023 to enable creator images.",
      kept: "Instagram returned no new photo. The existing cover was kept.",
      unavailable: "Instagram returned no usable photo. You can upload one in Directory image.",
    }[p.imageStatus];
    return { ok: `Updated: ${p.followers?.toLocaleString("en-IN") ?? "–"} followers${p.engagement_rate !== null ? `, ${p.engagement_rate}% engagement` : ""}. ${imageMessage}` };
  } catch (e) {
    return { error: message(e) };
  }
}

export async function toggleFavouriteInfluencerAction(
  influencerId: string,
): Promise<{ favourited?: boolean; error?: string }> {
  const { db, workspace, user } = await requireWorkspace();
  try {
    const { toggleFavouriteInfluencer } = await import("@/lib/services/productivity");
    const res = await toggleFavouriteInfluencer(db, workspace.id, user.id, influencerId);
    revalidatePath("/influencers");
    revalidatePath(`/influencers/${influencerId}`);
    return res;
  } catch (e) {
    return { error: message(e) };
  }
}
