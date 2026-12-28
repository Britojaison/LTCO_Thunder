import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { localAuthPath } from "@/lib/invite-link";

const PUBLIC_PATHS = ["/login", "/auth", "/register", "/forgot-password", "/api/auth"];

/** Refreshes the Supabase session cookie and redirects signed-out users to /login. */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      db: { schema: "thunder" },
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (toSet, headers) => {
          toSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          toSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
          Object.entries(headers ?? {}).forEach(([k, v]) => response.headers.set(k, v));
        },
      },
    },
  );

  // Verify the session with Supabase Auth so expired/revoked tokens don't bounce between /campaigns and /login.
  const { data, error } = await supabase.auth.getUser();
  const signedIn = Boolean(!error && data.user);
  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_PATHS.some((p) => path === p || path.startsWith(p + "/"));
  // Only redirect normal page visits. Form submissions (server actions) and other non-GET
  // requests must reach their route, or the browser gets an unexpected response.
  const isPageVisit = request.method === "GET" && !request.headers.has("next-action");
  function redirectWithSession(url: URL) {
    const redirect = NextResponse.redirect(url);
    for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
    return redirect;
  }

  if (isPageVisit && !signedIn && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", path);
    return redirectWithSession(url);
  }
  if (isPageVisit && signedIn && path === "/login") {
    const next = localAuthPath(request.nextUrl.searchParams.get("next"));
    return redirectWithSession(new URL(next === "/" ? "/campaigns" : next, request.url));
  }
  return response;
}
