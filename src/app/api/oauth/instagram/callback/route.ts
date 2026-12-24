import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { completeInfluencerOAuthConnection } from "@/lib/services/audience-insights";
import { ServiceError } from "@/lib/services/errors";
import { createAdminClient } from "@/lib/supabase/server";

const OAUTH_COOKIE = "thunder_ig_oauth_state";

export async function GET(request: Request) {
  const reqUrl = new URL(request.url);
  const origin = (process.env.NEXT_PUBLIC_SITE_URL?.trim() || reqUrl.origin).replace(/\/+$/, "");
  const code = reqUrl.searchParams.get("code")?.trim() ?? "";
  const state = reqUrl.searchParams.get("state")?.trim() ?? "";
  const oauthError = reqUrl.searchParams.get("error");

  const cookieStore = await cookies();
  const rawCookie = cookieStore.get(OAUTH_COOKIE)?.value ?? "";
  cookieStore.delete(OAUTH_COOKIE);

  let parsedState: { csrf?: string; token?: string } = {};
  try {
    parsedState = JSON.parse(rawCookie) as { csrf?: string; token?: string };
  } catch {
    parsedState = {};
  }

  const token = parsedState.token ?? "";
  if (oauthError) {
    return NextResponse.redirect(
      `${origin}/connect/instagram/${encodeURIComponent(token || "invalid")}?error=${encodeURIComponent("Authorization was cancelled.")}`,
    );
  }

  if (!code || !state || !parsedState.csrf || state !== parsedState.csrf || !token) {
    return NextResponse.redirect(
      `${origin}/connect/instagram/${encodeURIComponent(token || "invalid")}?error=${encodeURIComponent("Invalid or expired authorization session.")}`,
    );
  }

  const adminDb = createAdminClient();
  if (!adminDb) {
    return NextResponse.redirect(
      `${origin}/connect/instagram/${encodeURIComponent(token)}?error=${encodeURIComponent("Server configuration incomplete.")}`,
    );
  }

  try {
    const redirectUri = `${origin}/api/oauth/instagram/callback`;
    const res = await completeInfluencerOAuthConnection(adminDb as never, token, code, redirectUri);
    const params = new URLSearchParams({
      name: res.influencerName,
      handle: res.igUsername,
    });
    return NextResponse.redirect(`${origin}/connect/instagram/success?${params.toString()}`);
  } catch (err) {
    const message =
      err instanceof ServiceError
        ? err.message
        : "Unable to complete Instagram authorization. Please try again.";
    return NextResponse.redirect(
      `${origin}/connect/instagram/${encodeURIComponent(token)}?error=${encodeURIComponent(message)}`,
    );
  }
}
