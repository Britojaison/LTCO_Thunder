import { cookies } from "next/headers";
import { ACTIVE_WS_COOKIE } from "@/lib/auth";
import { createInfluencerConnectLink } from "@/lib/services/audience-insights";
import { ServiceError } from "@/lib/services/errors";
import { listMyWorkspaces } from "@/lib/services/workspaces";
import { createClient } from "@/lib/supabase/server";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const db = await createClient();
  const { data: authData, error: authError } = await db.auth.getUser();
  if (authError || !authData.user) {
    return Response.json({ error: "Sign in to generate a connection link." }, { status: 401 });
  }

  const workspaces = await listMyWorkspaces(db);
  if (workspaces.length === 0) {
    return Response.json({ error: "No active workspace access." }, { status: 403 });
  }
  const wanted = (await cookies()).get(ACTIVE_WS_COOKIE)?.value;
  const workspace = workspaces.find((w) => w.id === wanted) ?? workspaces[0];

  try {
    const reqUrl = new URL(request.url);
    const origin = process.env.NEXT_PUBLIC_SITE_URL?.trim() || reqUrl.origin;
    const result = await createInfluencerConnectLink(db, workspace.id, id, origin);
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[audience:connect] Failed:", err);
    if (err instanceof ServiceError) {
      const status =
        err.code === "validation" ? 400 : err.code === "not_found" ? 404 : 403;
      return Response.json({ error: err.message }, { status });
    }
    return Response.json(
      { error: "Unable to generate connection link right now." },
      { status: 500 },
    );
  }
}
