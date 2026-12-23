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

  const load = (fields: string) =>
    db
      .from("influencers_thunder")
      .select(fields)
      .eq("workspace_id", workspace.id)
      .eq("id", id)
      .is("deleted_at", null)
      .maybeSingle();

  const withPortrait = await load("id, handle, portrait_path, instagram_cover_url");
  const missingPortrait = isMissingColumn(withPortrait.error, "portrait_path");
  const { data, error } = missingPortrait
    ? await load("id, handle, instagram_cover_url")
    : withPortrait;

  if (isMissingColumn(error, "instagram_cover_url") || error || !data) {
    return notFoundResponse();
  }

  const row = data as unknown as {
    id: string;
    handle?: string | null;
    portrait_path?: string | null;
    instagram_cover_url?: string | null;
  };

  const prefix = `${workspace.id}/influencers/${id}/`;
  const portraitPath =
    typeof row.portrait_path === "string" &&
    row.portrait_path.startsWith(prefix) &&
    /^[a-z0-9-]+\.(?:jpg|png|webp)$/.test(row.portrait_path.slice(prefix.length))
      ? row.portrait_path
      : null;
  if (portraitPath) {
    const { data: portraitBlob } = await db.storage.from(BUCKET).download(portraitPath);
    if (portraitBlob && portraitBlob.size > 0) {
      return imageResponse(portraitBlob, portraitBlob.type || "image/jpeg");
    }
  }

  if (!row.handle) {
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
    const storedUrl = instagramImageUrl(row.instagram_cover_url);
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
