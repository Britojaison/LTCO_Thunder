import { createClient } from "@/lib/supabase/server";
import { instagramPostLink } from "@/lib/reel-links";
import { resolveReelThumbnail } from "@/lib/services/reel-thumbnails";

export async function GET(request: Request) {
  const db = await createClient();
  const { data, error } = await db.auth.getUser();
  if (error || !data.user) return Response.json({ error: "Sign in to look up thumbnails." }, { status: 401 });

  const params = new URL(request.url).searchParams;
  const reelUrl = params.get("reelUrl") ?? params.get("url");
  if (!reelUrl || !instagramPostLink(reelUrl)) {
    return Response.json({ error: "Enter a direct Instagram Reel or post URL." }, { status: 400 });
  }
  const thumbnailUrl = await resolveReelThumbnail(reelUrl, params.get("handle") ?? undefined);
  return Response.json({ thumbnailUrl: thumbnailUrl ?? null }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const db = await createClient();
  const { data, error } = await db.auth.getUser();
  if (error || !data.user) return Response.json({ error: "Sign in to look up thumbnails." }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as { reelUrl?: string; url?: string; handle?: string };
  const reelUrl = body.reelUrl ?? body.url;
  if (!reelUrl || !instagramPostLink(reelUrl)) {
    return Response.json({ error: "Enter a direct Instagram Reel or post URL." }, { status: 400 });
  }
  const thumbnailUrl = await resolveReelThumbnail(reelUrl, body.handle ?? undefined);
  return Response.json({ thumbnailUrl: thumbnailUrl ?? null }, { headers: { "Cache-Control": "no-store" } });
}
