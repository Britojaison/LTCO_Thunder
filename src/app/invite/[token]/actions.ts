"use server";

import { requireUser } from "@/lib/auth";
import { normalizeInviteToken } from "@/lib/invite-link";
import { acceptInvite } from "@/lib/services/team";
import { ServiceError } from "@/lib/services/errors";
import { activateJoinedWorkspace } from "@/lib/workspace-session";

export type JoinState = { error?: string; redirectTo?: string };

export async function acceptInviteAction(token: string, _: JoinState, form: FormData): Promise<JoinState> {
  const normalized = normalizeInviteToken(token);
  if (!normalized) return { error: "This invite link is invalid." };
  const { db } = await requireUser(`/invite/${normalized}`);
  let workspaceId: string;
  try {
    workspaceId = await acceptInvite(db, normalized, String(form.get("full_name") ?? ""));
  } catch (e) {
    return { error: e instanceof ServiceError ? e.message : "Couldn't join. Please try again." };
  }
  await activateJoinedWorkspace(workspaceId);
  // The browser does a full page load to this address (see JoinForm), so no screen from
  // before joining (like "Set up your agency") can be reused from its page cache.
  return { redirectTo: "/campaigns" };
}
