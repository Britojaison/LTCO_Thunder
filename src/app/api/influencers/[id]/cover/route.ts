import { z } from "zod";
import { requireWorkspaceForApi } from "@/lib/auth";
import { instagramImageUrl, isMetaImageExpired } from "@/lib/reel-links";
import { ServiceError, isMissingColumn } from "@/lib/services/errors";
import {
  cacheInstagramCoverImage,
  creatorCoverCachePath,
  instagramEnabled,
  refreshInfluencerFromInstagram,
} from "@/lib/services/instagram";
import { BUCKET } from "@/lib/services/storage";

function imageResponse(body: BodyInit, contentType: string) {
  return new Response(body, {
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "private, max-age=3600",
    },
  });
}

function notFoundResponse() {
  return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return notFoundResponse();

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
    return notFoundResponse();
  }

  const { db, workspace } = auth;
  const skipStored = new URL(request.url).searchParams.get("stale") === "1";

  const { data, error } = await db
    .from("influencers_thunder")
    .select("id, handle, instagram_cover_url")
    .eq("workspace_id", workspace.id)
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle();

  if (isMissingColumn(error, "instagram_cover_url") || error || !data?.handle) {
    return notFoundResponse();
  }

  const cachePath = creatorCoverCachePath(workspace.id, id);
  const downloadCached = async () => {
    const { data: blob } = await db.storage.from(BUCKET).download(cachePath);
    return blob && blob.size > 0 ? imageResponse(blob, blob.type || "image/jpeg") : null;
  };

  const existing = await downloadCached();
  if (existing) return existing;

  if (!skipStored) {
    const storedUrl = instagramImageUrl(data.instagram_cover_url);
    if (storedUrl && !isMetaImageExpired(storedUrl)) {
      const cached = await cacheInstagramCoverImage(db, workspace.id, id, storedUrl);
      if (cached) return imageResponse(cached.buffer, cached.contentType);
    }
  }

  if (!instagramEnabled()) return notFoundResponse();

  const refreshed = await refreshInfluencerFromInstagram(db, workspace.id, id).catch(() => null);
  if (!refreshed?.instagram_cover_url) return notFoundResponse();

  return (await downloadCached()) ?? notFoundResponse();
}
