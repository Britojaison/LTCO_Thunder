import { NextResponse, type NextRequest } from "next/server";
import { localAuthPath } from "@/lib/invite-link";
import { createClient } from "@/lib/supabase/server";
import { continueWorkspaceSignIn } from "@/lib/workspace-session";

/** Handles OAuth and email-confirmation redirects from Supabase. */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const next = localAuthPath(searchParams.get("next"));

  if (code) {
    const db = await createClient();
    const { error } = await db.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(`${origin}${await continueWorkspaceSignIn(db, next)}`);
  }
  return NextResponse.redirect(`${origin}/login?${new URLSearchParams({ error: "auth", next })}`);
}
