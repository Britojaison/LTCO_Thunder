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
      <h1 className="text-3xl font-semibold tracking-tight text-[#18191c]">Client reports</h1>
      <p className="text-sm text-zinc-500">To make a new report, open a campaign and choose the “Client report” tab.</p>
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
  if (!reports.length) return <Card><p className="text-sm text-zinc-600">No reports yet.</p></Card>;
  return (
    <div data-animate="card" className="glass-card overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b border-zinc-200 bg-zinc-50 text-left text-xs text-zinc-500">
          <tr><th className="p-2">Report</th><th className="p-2">Brand · campaign</th><th className="p-2">Created</th><th className="p-2" /></tr>
        </thead>
        <tbody>
          {reports.map((r) => (
            <tr key={r.id} data-animate="row" className="border-b border-zinc-100">
              <td className="p-2"><Link href={`/print/reports/${r.id}`} className="font-medium text-blue-700 hover:underline">{r.title || r.campaign}</Link></td>
              <td className="p-2 text-zinc-600">{r.brand} · <Link href={`/campaigns/${r.campaign_id}/report`} className="hover:underline">{r.campaign}</Link></td>
              <td className="p-2 text-zinc-600">{dateIN(r.created_at)}</td>
              <td className="p-2 text-right"><Link href={`/print/reports/${r.id}`} className="text-xs text-zinc-600 underline">Open / download</Link></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
