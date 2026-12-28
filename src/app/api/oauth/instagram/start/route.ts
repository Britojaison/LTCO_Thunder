import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { validateConnectToken } from "@/lib/services/audience-insights";
import { createAdminClient } from "@/lib/supabase/server";

const OAUTH_COOKIE = "thunder_ig_oauth_state";
const GRAPH_VERSION = () => process.env.META_GRAPH_VERSION || "v24.0";

export async function GET(request: Request) {
  const reqUrl = new URL(request.url);
  const token = reqUrl.searchParams.get("token")?.trim() ?? "";
  const origin = process.env.NEXT_PUBLIC_SITE_URL?.trim() || reqUrl.origin;

  const appId = process.env.META_APP_ID?.trim() || process.env.FACEBOOK_APP_ID?.trim();
  const appSecret = process.env.META_APP_SECRET?.trim() || process.env.FACEBOOK_APP_SECRET?.trim();
  if (!appId || !appSecret) {
    return NextResponse.redirect(`${origin}/connect/instagram/${encodeURIComponent(token)}?error=oauth_unconfigured`);
  }

  const adminDb = createAdminClient();
  if (!adminDb || !token) {
    return NextResponse.redirect(`${origin}/connect/instagram/invalid?error=invalid_link`);
  }

  const valid = await validateConnectToken(adminDb as never, token);
  if (!valid) {
    return NextResponse.redirect(`${origin}/connect/instagram/${encodeURIComponent(token)}?error=expired`);
  }

  const csrf = randomBytes(16).toString("base64url");
  const statePayload = JSON.stringify({ csrf, token });
  const redirectUri = `${origin.replace(/\/+$/, "")}/api/oauth/instagram/callback`;

  const oauthParams = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirectUri,
    state: csrf,
    scope: "instagram_basic,instagram_manage_insights,pages_show_list,pages_read_engagement",
    response_type: "code",
  });

  const cookieStore = await cookies();
  cookieStore.set(OAUTH_COOKIE, statePayload, {
    httpOnly: true,
    sameSite: "lax",
    secure: origin.startsWith("https://"),
    path: "/api/oauth/instagram",
    maxAge: 600,
  });

  return NextResponse.redirect(
    `https://www.facebook.com/${GRAPH_VERSION()}/dialog/oauth?${oauthParams.toString()}`,
  );
}
