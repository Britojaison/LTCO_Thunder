import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { localAuthPath } from "@/lib/invite-link";
import { createCachedClient, createClient, type Db } from "@/lib/supabase/server";
import { ServiceError } from "@/lib/services/errors";
import { listMyWorkspaces, type WorkspaceSummary } from "@/lib/services/workspaces";

export const ACTIVE_WS_COOKIE = "thunder_ws";

export type AuthUser = {
  id: string;
  email: string;
  name: string | null;
  previous_login_at: string | null;
  last_login_at: string | null;
  login_count: number;
};

export type WorkspaceContext = {
  db: Db;
  user: AuthUser;
  workspace: WorkspaceSummary;
  workspaces: WorkspaceSummary[];
};

function toAuthUser(user: { id: string; email?: string | null; user_metadata?: Record<string, unknown> | null }): AuthUser {
  const meta = user.user_metadata ?? {};
  const rawName = typeof meta.full_name === "string" ? meta.full_name : typeof meta.name === "string" ? meta.name : null;
  return {
    id: user.id,
    email: user.email ?? "",
    name: rawName?.trim() || null,
    previous_login_at: typeof meta.previous_login_at === "string" ? meta.previous_login_at : null,
    last_login_at: typeof meta.last_login_at === "string" ? meta.last_login_at : null,
    login_count: typeof meta.login_count === "number" && Number.isFinite(meta.login_count) ? meta.login_count : 0,
  };
}

/** Data Access Layer entry point: the signed-in user, or a redirect to /login. */
export async function requireUser(next?: string) {
  const db = await createClient();
  const { data, error } = await db.auth.getUser();
  if (error || !data.user) {
    redirect(next ? `/login?${new URLSearchParams({ next: localAuthPath(next) })}` : "/login");
  }
  return { db, user: toAuthUser(data.user) };
}

/**
 * Per-session cached user + workspace resolution (`'use cache: private'`).
 * Stays in the browser/per-request router cache (never shared across users on the server)
 * so navigating between pages doesn't re-hit Supabase Auth & workspaces on every click.
 */
async function getCachedWorkspaceSession(): Promise<Omit<WorkspaceContext, "db">> {
  "use cache: private";
  cacheTag("workspace-session");
  cacheLife({ stale: 60 });

  const db = await createCachedClient();
  const { data, error } = await db.auth.getUser();
  if (error || !data.user) redirect("/login");
  const user = toAuthUser(data.user);
  const workspaces = await listMyWorkspaces(db);
  if (workspaces.length === 0) redirect("/onboarding");

  const wanted = (await cookies()).get(ACTIVE_WS_COOKIE)?.value;
  const workspace = workspaces.find((w) => w.id === wanted) ?? workspaces[0];
  return { user, workspace, workspaces };
}

/** Signed-in user plus their active workspace (cookie, else first membership). */
export async function requireWorkspace(): Promise<WorkspaceContext> {
  const [db, session] = await Promise.all([createClient(), getCachedWorkspaceSession()]);
  return { db, ...session };
}

/** API route variant: throws ServiceError (401/403) instead of calling redirect(). */
export async function requireWorkspaceForApi(): Promise<WorkspaceContext> {
  const db = await createClient();
  const { data, error } = await db.auth.getUser();
  if (error || !data.user) {
    throw new ServiceError("Sign in to continue.", "unauthorized");
  }
  const user = toAuthUser(data.user);
  const workspaces = await listMyWorkspaces(db);
  if (workspaces.length === 0) {
    throw new ServiceError("Create or join a workspace first.", "forbidden");
  }

  const wanted = (await cookies()).get(ACTIVE_WS_COOKIE)?.value;
  const workspace = workspaces.find((w) => w.id === wanted) ?? workspaces[0];
  return { db, user, workspace, workspaces };
}
