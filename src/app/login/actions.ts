"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
<<<<<<< HEAD
import { getSiteOrigin } from "@/lib/auth";
=======
import { env } from "@/lib/env";
import { localAuthPath, normalizeInviteEmail } from "@/lib/invite-link";
>>>>>>> UI3
import { inviteInfo } from "@/lib/services/team";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { continueWorkspaceSignIn } from "@/lib/workspace-session";

export type AuthState = { error?: string; message?: string };

const credentials = z.object({
  email: z.string().trim().pipe(z.email("Enter a valid email")).transform(normalizeInviteEmail),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

export async function signIn(_: AuthState, form: FormData): Promise<AuthState> {
  const parsed = credentials.safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const db = await createClient();
  const { error } = await db.auth.signInWithPassword(parsed.data);
  if (error) return { error: error.message };
  redirect(await continueWorkspaceSignIn(db, localAuthPath(form.get("next"))));
}

export async function signUp(_: AuthState, form: FormData): Promise<AuthState> {
  const parsed = credentials.safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const db = await createClient();
<<<<<<< HEAD
  const siteOrigin = await getSiteOrigin();
  const requested = safeNext(form.get("next"));
=======
  const requested = localAuthPath(form.get("next"));
>>>>>>> UI3
  const next = requested === "/" ? "/onboarding" : requested; // invite links come back here after sign-up

  // Invited users already hold a private invite token: auto-confirm their email on signup
  // when SUPABASE_SERVICE_ROLE_KEY is configured, so Supabase doesn't send a verification mail.
  if (next.startsWith("/invite/")) {
    const inviteToken = next.match(/^\/invite\/([a-f0-9]{32})\/?(?:[?#]|$)/i)?.[1];
    if (!inviteToken) return { error: "This invite link is invalid. Ask your teammate for a new one." };
    const invite = await inviteInfo(db, inviteToken).catch(() => null);
    if (!invite) return { error: "This invitation could not be verified. Try the link again or ask for a new one." };
    if (invite.status === "expired") return { error: "This invitation has expired. Ask your teammate for a new one." };
    if (invite.status !== "open") return { error: "This invitation was already accepted. Sign in if you have joined the workspace." };
    if (normalizeInviteEmail(invite.email) !== parsed.data.email) {
      return { error: `This invite was sent to ${invite.email}. Sign up with that email to join.` };
    }
    const admin = createAdminClient();
    if (admin) {
      const { error: createError } = await admin.auth.admin.createUser({
        email: parsed.data.email,
        password: parsed.data.password,
        email_confirm: true,
      });
      if (createError) {
        if (/already.*registered|exists/i.test(createError.message)) {
          return { error: "An account with this email already exists. Please sign in instead." };
        }
        return { error: createError.message };
      }
      const { error: signInError } = await db.auth.signInWithPassword(parsed.data);
      if (signInError) return { error: signInError.message };
      redirect(await continueWorkspaceSignIn(db, next));
    }
  }

  const { data, error } = await db.auth.signUp({
    ...parsed.data,
    options: { emailRedirectTo: `${siteOrigin}/auth/callback?next=${encodeURIComponent(next)}` },
  });
  if (error) return { error: error.message };
  if (!data.session) return { message: "Check your email to confirm your account, then use the link in that email." };
  redirect(await continueWorkspaceSignIn(db, next));
}

export async function signInWithGoogle(form: FormData) {
  const db = await createClient();
<<<<<<< HEAD
  const siteOrigin = await getSiteOrigin();
  const next = safeNext(form.get("next"));
=======
  const next = localAuthPath(form.get("next"));
>>>>>>> UI3
  const { data, error } = await db.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${siteOrigin}/auth/callback?next=${encodeURIComponent(next)}` },
  });
  if (error || !data.url) redirect(`/login?${new URLSearchParams({ error: "google", next })}`);
  redirect(data.url);
}
