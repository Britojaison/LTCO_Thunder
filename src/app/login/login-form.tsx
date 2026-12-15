"use client";

import Link from "next/link";
import { SubmitButton } from "@/components/ui/submit-button";
import { PendingButton } from "@/components/ui/pending-button";
import { useActionState, useState } from "react";
import { useSearchParams } from "next/navigation";
import { signIn, signUp, signInWithGoogle, type AuthState } from "./actions";

export function LoginForm() {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const searchParams = useSearchParams();
  const next = searchParams.get("next") ?? "/";
  const resetSuccess = searchParams.get("reset") === "success";
  const [state, action, pending] = useActionState<AuthState, FormData>(
    mode === "signin" ? signIn : signUp,
    {},
  );

  return (
    <div className="space-y-4">
      {resetSuccess && (
        <div
          role="status"
          className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-300"
        >
          Password updated successfully
        </div>
      )}
      <form action={action} className="space-y-3">
        <input type="hidden" name="next" value={next} />
        <label className="block">
          <span className="text-sm font-medium text-[#E4E4E7]">Email</span>
          <input name="email" type="email" required autoComplete="email" placeholder="you@agency.com"
            className="mt-1 w-full rounded-lg border border-[#3F3F46] bg-[#18181B] px-3 py-2 text-sm text-[#F4F4F5] placeholder:text-[#A1A1AA] outline-none transition focus:border-[#FA7929] focus:ring-2 focus:ring-[#FA7929]/25" />
        </label>
        <label className="block">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-[#E4E4F5]">Password</span>
            {mode === "signin" && (
              <Link
                href="/forgot-password"
                className="text-xs font-medium text-[#F97316] transition hover:text-[#FB923C] hover:underline"
              >
                Forgot password?
              </Link>
            )}
          </div>
          <input name="password" type="password" required minLength={8} placeholder="••••••••"
            autoComplete={mode === "signin" ? "current-password" : "new-password"}
            className="mt-1 w-full rounded-lg border border-[#3F3F46] bg-[#18181B] px-3 py-2 text-sm text-[#F4F4F5] placeholder:text-[#A1A1AA] outline-none transition focus:border-[#FA7929] focus:ring-2 focus:ring-[#FA7929]/25" />
        </label>
        {state.error && <p className="text-sm text-red-400">{state.error}</p>}
        {state.message && <p className="text-sm text-emerald-400">{state.message}</p>}
        <PendingButton pending={pending}
          className="w-full rounded-lg border border-white/10 bg-[#FFFFFF] px-3 py-2.5 text-sm font-semibold text-[#09090B] shadow-sm transition hover:bg-[#E4E4E7] disabled:opacity-50">
          {mode === "signin" ? "Sign in" : "Create account"}
        </PendingButton>
      </form>

      <form action={signInWithGoogle}>
        <input type="hidden" name="next" value={next} />
        <SubmitButton className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#3F3F46] bg-[#1F2026] px-3 py-2.5 text-sm font-medium text-[#F4F4F5] transition hover:border-[#52525B] hover:bg-[#27272F]">
          <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
            <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
            <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
            <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
          </svg>
          <span>Continue with Google</span>
        </SubmitButton>
      </form>

      <button type="button" onClick={() => setMode(mode === "signin" ? "signup" : "signin")}
        className="w-full text-sm text-[#D4D4D8] transition hover:text-white hover:underline">
        {mode === "signin" ? "New here? Create an account" : "Already have an account? Sign in"}
      </button>
    </div>
  );
}
