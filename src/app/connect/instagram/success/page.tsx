export const metadata = { title: "Instagram Connected" };

export default async function ConnectInstagramSuccessPage({
  searchParams,
}: {
  searchParams: Promise<{ name?: string; handle?: string }>;
}) {
  const sp = await searchParams;
  return (
    <main className="flex min-h-dvh items-center justify-center bg-[#EDF3F9] p-4">
      <div className="w-full max-w-md rounded-[20px] border border-[#DCE5EF] bg-[#FFFFFF] p-6 shadow-[0_8px_24px_rgba(28,36,48,0.06)]">
        <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-emerald-50 text-[#15803D]">
          <svg className="h-5 w-5" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m5 10.5 3.2 3.2L15 7" />
          </svg>
        </span>
        <h1 className="mt-3 text-xl font-bold text-[#1C2430]">Instagram Insights connected</h1>
        <p className="mt-2 text-sm text-[#526174]">
          {sp.handle ? `@${sp.handle}` : "Your Instagram Professional account"} has been securely connected
          {sp.name ? ` for ${sp.name}` : ""}. You can close this window now.
        </p>
      </div>
    </main>
  );
}
