import { Suspense } from "react";
import { StagePending, ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import Link from "next/link";
import { requireWorkspace } from "@/lib/auth";
import { listReports } from "@/lib/services/reports";
import { Card } from "@/components/ui";
import { dateIN } from "@/lib/format";

export const metadata = { title: "Reports" };

export default function ReportsPage() {
  return (
    <section className="space-y-4">
      <h1 className="font-display text-[clamp(2rem,2.8vw,2.5rem)] font-bold leading-[0.92] tracking-[-0.015em] text-[#18181B]">Reports</h1>
      <ThunderLoadingBoundary message="Checking workspace...">
        <ReportsGate />
      </ThunderLoadingBoundary>
    </section>
  );
}

async function ReportsGate() {
  const auth = await requireWorkspace();
  return (
    <Suspense fallback={<StagePending value={55} label="Loading client reports..." />}>
      <List auth={auth} />
    </Suspense>
  );
}

async function List({ auth }: { auth: Awaited<ReturnType<typeof requireWorkspace>> }) {
  const { db, workspace } = auth;
  let reports: Awaited<ReturnType<typeof listReports>> = [];
  try {
    reports = await listReports(db, workspace.id);
  } catch {
    reports = [];
  }
  if (!reports.length) return <Card><p className="text-sm text-[#475569]">No reports yet.</p></Card>;
  return (
    <div data-animate="card" className="overflow-hidden rounded-2xl border border-[#E4E4E7] bg-[#FFFFFF] shadow-[0_1px_3px_rgba(24,24,27,0.05)]">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-[#E4E4E7] bg-[#F8F9FB] text-left text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
            <tr>
              <th className="px-4 py-3 align-middle">Report</th>
              <th className="px-4 py-3 align-middle">Brand &amp; Campaign</th>
              <th className="px-4 py-3 align-middle whitespace-nowrap">Created</th>
              <th className="px-4 py-3 text-right align-middle">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E4E4E7]">
            {reports.map((r) => {
              const title = r.title || r.campaign;
              const openHref = `/campaigns/${r.campaign_id}/report`;
              const printHref = r.isLiveFallback ? null : `/print/reports/${r.id}`;
              const primaryHref = printHref ?? openHref;
              return (
                <tr key={r.id} data-animate="row" className="transition-colors duration-150 hover:bg-[#F8F9FB]">
                  <td className="px-4 py-3 align-middle">
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        aria-hidden="true"
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#FF7A1A]/20 bg-[#FFF3E8] text-[#FF7A1A]"
                      >
                        <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                          <polyline points="14 2 14 8 20 8" />
                          <line x1="16" y1="13" x2="8" y2="13" />
                          <line x1="16" y1="17" x2="8" y2="17" />
                        </svg>
                      </span>
                      <Link
                        href={primaryHref}
                        title={title}
                        className="min-w-0 truncate font-semibold text-[#18181B] transition-colors duration-150 hover:text-[#FF7A1A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF7A1A]"
                      >
                        {title}
                      </Link>
                    </div>
                  </td>
                  <td className="px-4 py-3 align-middle text-xs sm:text-sm">
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[#475569]">
                      <span className="font-medium text-[#18181B]">{r.brand}</span>
                      <span className="text-[#64748B]" aria-hidden="true">·</span>
                      <Link
                        href={openHref}
                        className="text-[#64748B] transition-colors hover:text-[#FF7A1A] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF7A1A]"
                      >
                        {r.campaign}
                      </Link>
                    </div>
                  </td>
                  <td className="px-4 py-3 align-middle whitespace-nowrap text-xs tabular-nums text-[#64748B]">
                    {dateIN(r.created_at)}
                  </td>
                  <td className="px-4 py-3 text-right align-middle whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      <Link
                        href={openHref}
                        title="Open report"
                        aria-label={`Open ${title}`}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-[#F8F9FB] px-2.5 text-xs font-medium text-[#18181B] transition-colors duration-150 hover:border-[#FF7A1A]/40 hover:bg-[#FFF3E8] hover:text-[#F06B0C] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF7A1A]"
                      >
                        <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                          <polyline points="15 3 21 3 21 9" />
                          <line x1="10" y1="14" x2="21" y2="3" />
                        </svg>
                        <span>Open</span>
                      </Link>
                      {printHref && (
                        <Link
                          href={printHref}
                          title="Download / Print PDF"
                          aria-label={`Download ${title}`}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-2.5 text-xs font-medium text-[#475569] transition-colors duration-150 hover:border-[#FF7A1A]/40 hover:bg-[#FFF3E8] hover:text-[#F06B0C] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF7A1A]"
                        >
                          <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                            <polyline points="7 10 12 15 17 10" />
                            <line x1="12" y1="15" x2="12" y2="3" />
                          </svg>
                          <span>Download</span>
                        </Link>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
