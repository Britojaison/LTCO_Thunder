import { NextResponse, type NextRequest } from "next/server";
import { localAuthPath } from "@/lib/invite-link";
import { createClient } from "@/lib/supabase/server";
import { continueWorkspaceSignIn } from "@/lib/workspace-session";

function callbackOrigin(request: NextRequest) {
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  if (forwardedHost) {
    const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
    return `${proto}://${forwardedHost}`;
  }
  return request.nextUrl.origin;
}

/** Handles OAuth and email-confirmation redirects from Supabase. */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const origin = callbackOrigin(request);
  const code = searchParams.get("code");
  const next = localAuthPath(searchParams.get("next"));

  if (code) {
    const db = await createClient();
    const { error } = await db.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(`${origin}${await continueWorkspaceSignIn(db, next)}`);
  }
  return NextResponse.redirect(`${origin}/login?${new URLSearchParams({ error: "auth", next })}`);
}
