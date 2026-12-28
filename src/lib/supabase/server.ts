import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { env } from "@/lib/env";

/** Supabase client bound to the signed-in user's session. RLS applies to every query. */
export async function createClient() {
  // Supabase reads the clock (token expiry). Mark every DB access as request-time so
  // Cache Components never tries to prerender it.
  await connection();
  return createCookieClient();
}

/**
 * Cookie-bound Supabase client without `connection()`, for use inside `'use cache: private'`
 * functions (which allow `cookies()` but forbid `connection()`).
 */
export async function createCachedClient() {
  return createCookieClient();
}

async function createCookieClient() {
  const cookieStore = await cookies();
  return createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    db: { schema: "thunder" },
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (toSet) => {
        try {
          toSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from a Server Component or cached scope: cookies are read-only there. proxy.ts refreshes sessions.
        }
      },
    },
  });
}

export type Db = Awaited<ReturnType<typeof createClient>>;

/** Server-only admin client (null when SUPABASE_SERVICE_ROLE_KEY is unset). */
export function createAdminClient() {
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!serviceRoleKey) return null;
  return createSupabaseClient(env.NEXT_PUBLIC_SUPABASE_URL, serviceRoleKey, {
    db: { schema: "thunder" },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
