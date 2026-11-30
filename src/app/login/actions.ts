"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { getSiteOrigin } from "@/lib/auth";
import { inviteInfo } from "@/lib/services/team";
import { createAdminClient, createClient } from "@/lib/supabase/server";

export type AuthState = { error?: string; message?: string };

const credentials = z.object({
  email: z.email("Enter a valid email"),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

function safeNext(value: FormDataEntryValue | null) {
  const next = typeof value === "string" ? value : "";
  return next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

export async function signIn(_: AuthState, form: FormData): Promise<AuthState> {
  const parsed = credentials.safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const db = await createClient();
  const { error } = await db.auth.signInWithPassword(parsed.data);
  if (error) return { error: error.message };
  redirect(safeNext(form.get("next")));
}

export async function signUp(_: AuthState, form: FormData): Promise<AuthState> {
  const parsed = credentials.safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const db = await createClient();
  const siteOrigin = await getSiteOrigin();
  const requested = safeNext(form.get("next"));
  const next = requested === "/" ? "/onboarding" : requested; // invite links come back here after sign-up

  // Invited users already hold a private invite token: auto-confirm their email on signup
  // when SUPABASE_SERVICE_ROLE_KEY is configured, so Supabase doesn't send a verification mail.
  const inviteToken = next.match(/^\/invite\/([a-f0-9]{32})(?:[?#]|$)/i)?.[1];
  if (inviteToken) {
    const invite = await inviteInfo(db, inviteToken).catch(() => null);
    if (invite && invite.status === "open") {
      if (invite.email.toLowerCase() !== parsed.data.email.toLowerCase()) {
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
        redirect(next);
      }
    }
  }

  const { data, error } = await db.auth.signUp({
    ...parsed.data,
    options: { emailRedirectTo: `${siteOrigin}/auth/callback?next=${encodeURIComponent(next)}` },
  });
  if (error) return { error: error.message };
  if (!data.session) return { message: "Check your email to confirm your account, then use the link in that email." };
  redirect(next);
}

export async function signInWithGoogle(form: FormData) {
  const db = await createClient();
  const siteOrigin = await getSiteOrigin();
  const next = safeNext(form.get("next"));
  const { data, error } = await db.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${siteOrigin}/auth/callback?next=${encodeURIComponent(next)}` },
  });
  if (error || !data.url) redirect("/login?error=google");
  redirect(data.url);
}
