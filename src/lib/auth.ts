import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
<<<<<<< HEAD
import { env } from "@/lib/env";
=======
import { localAuthPath } from "@/lib/invite-link";
>>>>>>> UI3
import { createClient, type Db } from "@/lib/supabase/server";
import { ServiceError } from "@/lib/services/errors";
import { listMyWorkspaces, type WorkspaceSummary } from "@/lib/services/workspaces";

export const ACTIVE_WS_COOKIE = "thunder_ws";

export type WorkspaceContext = {
  db: Db;
  user: { id: string; email: string };
  workspace: WorkspaceSummary;
  workspaces: WorkspaceSummary[];
};

/** Data Access Layer entry point: the signed-in user, or a redirect to /login. */
export async function requireUser(next?: string) {
  const db = await createClient();
  const { data, error } = await db.auth.getUser();
  if (error || !data.user) {
    redirect(next ? `/login?${new URLSearchParams({ next: localAuthPath(next) })}` : "/login");
  }
  return { db, user: { id: data.user.id, email: data.user.email ?? "" } };
}

/** Signed-in user plus their active workspace (cookie, else first membership). */
export async function requireWorkspace(): Promise<WorkspaceContext> {
  const { db, user } = await requireUser();
  const workspaces = await listMyWorkspaces(db);
  if (workspaces.length === 0) redirect("/onboarding");

  const wanted = (await cookies()).get(ACTIVE_WS_COOKIE)?.value;
  const workspace = workspaces.find((w) => w.id === wanted) ?? workspaces[0];
  return { db, user, workspace, workspaces };
}

const isLocalHostOrUrl = (url: string) =>
  /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:|\/|$)/i.test(url);

/**
 * Resolves the external site origin for auth redirects and invite/registration links.
 * Prefers a non-local NEXT_PUBLIC_SITE_URL, otherwise derives it from request headers
 * so non-Vercel deployments (e.g. Hostinger/VPS) don't fall back to localhost.
 */
export async function getSiteOrigin(): Promise<string> {
  if (process.env.NEXT_PUBLIC_SITE_URL && !isLocalHostOrUrl(env.NEXT_PUBLIC_SITE_URL)) {
    return env.NEXT_PUBLIC_SITE_URL;
  }
  const h = await headers();
  const forwardedHost = h.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || h.get("host")?.trim();
  if (host && !isLocalHostOrUrl(`http://${host}`)) {
    const proto = h.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
    return `${proto}://${host}`;
  }
  const originHeader = h.get("origin")?.trim();
  if (originHeader && !isLocalHostOrUrl(originHeader)) {
    return originHeader.replace(/\/+$/, "");
  }
  return env.NEXT_PUBLIC_SITE_URL;
}

/** API route variant: throws ServiceError (401/403) instead of calling redirect(). */
export async function requireWorkspaceForApi(): Promise<WorkspaceContext> {
  const db = await createClient();
  const { data, error } = await db.auth.getUser();
  if (error || !data.user) {
    throw new ServiceError("Sign in to continue.", "unauthorized");
  }
  const user = { id: data.user.id, email: data.user.email ?? "" };
  const workspaces = await listMyWorkspaces(db);
  if (workspaces.length === 0) {
    throw new ServiceError("Create or join a workspace first.", "forbidden");
  }

  const wanted = (await cookies()).get(ACTIVE_WS_COOKIE)?.value;
  const workspace = workspaces.find((w) => w.id === wanted) ?? workspaces[0];
  return { db, user, workspace, workspaces };
}
