import "server-only";

import { revalidatePath, updateTag } from "next/cache";
import { cookies } from "next/headers";
import { ACTIVE_WS_COOKIE } from "@/lib/auth";
import { normalizeInviteToken } from "@/lib/invite-link";
import { isMissingColumn } from "@/lib/services/errors";
import { acceptInvite, myPendingInvites } from "@/lib/services/team";
import type { Db } from "@/lib/supabase/server";

export async function activateJoinedWorkspace(workspaceId: string) {
  (await cookies()).set(ACTIVE_WS_COOKIE, workspaceId, {
    path: "/", sameSite: "lax", httpOnly: true, maxAge: 60 * 60 * 24 * 365,
  });
  updateTag("workspace-session");
  revalidatePath("/onboarding");
}

/** Records `previous_login_at`, `last_login_at`, and `login_count` on deliberate sign-in. */
async function recordUserLogin(db: Db): Promise<void> {
  try {
    const { data, error } = await db.auth.getUser();
    if (error || !data.user) return;

    const meta = data.user.user_metadata ?? {};
    const previousLoginAt = typeof meta.last_login_at === "string" ? meta.last_login_at : null;
    const prevCount = typeof meta.login_count === "number" && Number.isFinite(meta.login_count) ? meta.login_count : 0;
    const now = new Date().toISOString();
    const nextCount = prevCount + 1;

    await db.auth.updateUser({
      data: {
        previous_login_at: previousLoginAt,
        last_login_at: now,
        login_count: nextCount,
      },
    });

    const { error: memberErr } = await db
      .from("workspace_members_thunder")
      .update({
        previous_login_at: previousLoginAt,
        last_login_at: now,
        login_count: nextCount,
      })
      .eq("user_id", data.user.id);

    if (memberErr && !isMissingColumn(memberErr, "previous_login_at") && !isMissingColumn(memberErr, "last_login_at")) {
      console.error("[auth] Failed to update member login history:", memberErr);
    }
  } catch (err) {
    console.error("[auth] Failed to record user login:", err);
  }
}

/** Called after a deliberate sign-in or a successful confirmation exchange. */
export async function continueWorkspaceSignIn(db: Db, next: string): Promise<string> {
  await recordUserLogin(db);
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
    return "/dashboard";
  } catch {
    // Keep the invitation available for the user to retry or switch accounts.
    return invitePath ?? next;
  }
}
