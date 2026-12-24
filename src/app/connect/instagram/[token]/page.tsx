import { validateConnectToken } from "@/lib/services/audience-insights";
import { createAdminClient } from "@/lib/supabase/server";

export const metadata = { title: "Connect Instagram Insights" };

export default async function ConnectInstagramPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  const adminDb = createAdminClient();
  const pending = adminDb && token !== "invalid" ? await validateConnectToken(adminDb as never, token) : null;

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[#EDF3F9] p-4">
      <div className="w-full max-w-md rounded-[20px] border border-[#DCE5EF] bg-[#FFFFFF] p-6 shadow-[0_8px_24px_rgba(28,36,48,0.06)]">
        <p className="text-xs font-semibold uppercase tracking-wider text-[#FF7A1A]">
          Thunder · Creator Authorization
        </p>
        <h1 className="mt-2 text-xl font-bold text-[#1C2430]">
          Connect Instagram Insights
        </h1>

        {sp.error && (
          <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {sp.error}
          </p>
        )}

        {!pending ? (
          <div className="mt-4 space-y-2 text-sm text-[#526174]">
            <p>This authorization link is invalid, expired, or has already been used.</p>
            <p className="text-xs">Ask your agency contact to generate a fresh connection link.</p>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <p className="text-sm text-[#526174]">
              Authorize read-only Instagram audience demographics for{" "}
              <strong className="font-semibold text-[#1C2430]">{pending.influencerName}</strong>
              {pending.expectedHandle ? ` (@${pending.expectedHandle})` : ""}.
            </p>

            <ul className="space-y-1.5 rounded-xl border border-[#EDF3F9] bg-[#F8FAFC] p-3 text-xs text-[#526174]">
              <li>• Read-only audience country, city, age, and gender demographics</li>
              <li>• No Thunder account or Instagram password required</li>
              <li>• Thunder will never post or modify anything on your account</li>
            </ul>

            <a
              href={`/api/oauth/instagram/start?token=${encodeURIComponent(token)}`}
              className="inline-flex h-10 w-full items-center justify-center rounded-xl bg-[#FF7A1A] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#F06B0C]"
            >
              Continue with Instagram / Facebook
            </a>
          </div>
        )}
      </div>
    </main>
  );
}
