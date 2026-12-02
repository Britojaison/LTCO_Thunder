import "server-only";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { ACTIVE_WS_COOKIE } from "@/lib/auth";
import { normalizeInviteToken } from "@/lib/invite-link";
import { acceptInvite, myPendingInvites } from "@/lib/services/team";
import type { Db } from "@/lib/supabase/server";

export async function activateJoinedWorkspace(workspaceId: string) {
  (await cookies()).set(ACTIVE_WS_COOKIE, workspaceId, {
    path: "/", sameSite: "lax", httpOnly: true, maxAge: 60 * 60 * 24 * 365,
  });
  revalidatePath("/onboarding");
}

/** Called after a deliberate sign-in or a successful confirmation exchange. */
export async function continueWorkspaceSignIn(db: Db, next: string): Promise<string> {
  let invitePath = next.startsWith("/invite/") ? next : undefined;
  let token: string | null;
  if (invitePath) {
    const candidate = /^\/invite\/([^/?#]+)\/?(?:[?#]|$)/.exec(invitePath)?.[1];
    token = candidate ? normalizeInviteToken(candidate) : null;
  } else {
    let pending;
    try {
      pending = await myPendingInvites(db);
    } catch {
      // Onboarding can report a lookup problem if the user has no workspace.
      return next;
    }
    if (pending.length > 1) return "/onboarding";
    token = pending[0]?.token ?? null;
    if (token) invitePath = `/invite/${token}`;
  }
  if (!token) return next;

  try {
    const workspaceId = await acceptInvite(db, token);
    await activateJoinedWorkspace(workspaceId);
    return "/campaigns";
  } catch {
    // Keep the invitation available for the user to retry or switch accounts.
    return invitePath ?? next;
  }
}
