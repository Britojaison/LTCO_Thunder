import { z } from "zod";
import { requireWorkspaceForApi } from "@/lib/auth";
import { discoverExternalCreatorsByNiche } from "@/lib/services/creator-discovery";
import { ServiceError } from "@/lib/services/errors";

const nicheParam = z.string().trim().toLowerCase().min(1).max(60);
const regionParam = z.string().trim().max(60).optional();
const optCount = z.preprocess(
  (v) => (v === null || v === undefined || v === "" ? undefined : Number(v)),
  z.number().int().nonnegative().optional(),
);

export async function GET(request: Request) {
  let auth: Awaited<ReturnType<typeof requireWorkspaceForApi>>;
  try {
    auth = await requireWorkspaceForApi();
  } catch (error) {
    if (error instanceof ServiceError && error.code === "unauthorized") {
      return Response.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof ServiceError && error.code === "forbidden") {
      return Response.json({ error: error.message }, { status: 403 });
    }
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const sp = new URL(request.url).searchParams;
  const parsedNiche = nicheParam.safeParse(sp.get("niche"));
  if (!parsedNiche.success) {
    return Response.json({ error: "Provide a category or niche." }, { status: 400 });
  }
  const region = regionParam.safeParse(sp.get("region") ?? undefined).data;
  const minFollowers = optCount.safeParse(sp.get("minFollowers")).data;
  const maxFollowers = optCount.safeParse(sp.get("maxFollowers")).data;

  const { db, workspace } = auth;
  const { data: existing } = await db
    .from("influencers_thunder")
    .select("handle")
    .eq("workspace_id", workspace.id)
    .is("deleted_at", null)
    .limit(5000);

  const excludeHandles = new Set(
    (existing ?? []).map((row) => (typeof row.handle === "string" ? row.handle.toLowerCase() : "")).filter(Boolean),
  );

  const { creators, source, checkedCount, regionNote } = await discoverExternalCreatorsByNiche(parsedNiche.data, excludeHandles, {
    region,
    minFollowers,
    maxFollowers,
  });
  return Response.json(
    { niche: parsedNiche.data, region: region ?? null, source, checkedCount, regionNote: regionNote ?? null, creators },
    { headers: { "Cache-Control": "private, max-age=300" } },
  );
}
