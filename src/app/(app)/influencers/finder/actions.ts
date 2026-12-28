"use server";

import { refresh } from "next/cache";
import { requireWorkspace } from "@/lib/auth";
import { ServiceError } from "@/lib/services/errors";
import {
  saveDiscoveredProfilesToDatabank,
} from "@/lib/services/discovery-jobs";
import {
  refreshDiscoveredInfluencer,
  runPrimarySmartDiscovery,
  saveDiscoveredInfluencers,
  updateStagedVerification,
  type StagedDiscoveryRow,
  type UnifiedSmartDiscoveryResult,
} from "@/lib/services/smart-finder";
import type { LocationVerificationStatus } from "@/lib/smart-finder-matching";

const errMsg = (e: unknown) =>
  e instanceof ServiceError ? e.message : "Something went wrong. Please try again.";

export async function discoverSmartFinderAction(input: {
  handles?: string[];
  source?: "manual_handles" | "csv_handles";
  niches: string[];
  city?: string;
  state?: string;
  hashtags: string[];
  minFollowers?: number;
  maxFollowers?: number;
  minEngagementRate?: number;
  minAvgReelViews?: number;
  limit: number;
}): Promise<{ error?: string } & Partial<UnifiedSmartDiscoveryResult>> {
  const { db, workspace } = await requireWorkspace();
  try {
    return await runPrimarySmartDiscovery(db, workspace.id, input);
  } catch (e) {
    return { error: errMsg(e) };
  }
}

export async function verifyDiscoveryAction(
  discoveryId: string,
  patch: {
    nicheTags: string[];
    city: string | null;
    state: string | null;
    locationVerificationStatus: LocationVerificationStatus;
  },
): Promise<{ error?: string; row?: StagedDiscoveryRow }> {
  const { db, workspace } = await requireWorkspace();
  try {
    const row = await updateStagedVerification(db, workspace.id, discoveryId, patch);
    return { row };
  } catch (e) {
    return { error: errMsg(e) };
  }
}

export async function saveDiscoveriesAction(
  discoveryIds: string[],
): Promise<{ error?: string; saved?: number; updated?: number }> {
  const { db, workspace, user } = await requireWorkspace();
  try {
    const res = await saveDiscoveredInfluencers(db, workspace.id, user.id, discoveryIds);
    refresh();
    return res;
  } catch (e) {
    return { error: errMsg(e) };
  }
}

export async function saveDiscoveredProfilesAction(
  profileIds: string[],
): Promise<{ error?: string; saved?: number; updated?: number }> {
  const { db, workspace, user } = await requireWorkspace();
  try {
    const res = await saveDiscoveredProfilesToDatabank(db, workspace.id, user.id, profileIds);
    refresh();
    return res;
  } catch (e) {
    return { error: errMsg(e) };
  }
}

export async function refreshDiscoveryAction(
  discoveryId: string,
): Promise<{ error?: string; row?: StagedDiscoveryRow }> {
  const { db, workspace } = await requireWorkspace();
  try {
    const row = await refreshDiscoveredInfluencer(db, workspace.id, discoveryId);
    refresh();
    return { row };
  } catch (e) {
    return { error: errMsg(e) };
  }
}
