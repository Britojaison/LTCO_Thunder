import Form from "next/form";
import { ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/auth";
import { getCampaign } from "@/lib/services/campaigns";
import { listDeals, listStages, listMembers, brandProducts } from "@/lib/services/deals";
import { signedUrls } from "@/lib/services/storage";
import { ProductCell } from "./product-cell";
import { InvoiceLinkControl } from "@/components/campaigns/invoice-link-control";
import { ServiceError } from "@/lib/services/errors";
import { Badge, btnPrimary, Card, pillSelectCls } from "@/components/ui";
import { compact, dateIN, inr } from "@/lib/format";
import { CampaignTabs } from "../../campaign-tabs";
import { AutoSubmitSelect, SelectChevron } from "../auto-submit-select";

export const metadata = { title: "Campaign table" };

const PAY_TONE = { pending: "amber", partly_paid: "amber", paid: "green" } as const;

export default function DealsTablePage({ params, searchParams }: PageProps<"/campaigns/[id]/deals">) {
  return <ThunderLoadingBoundary><Table params={params} searchParams={searchParams} /></ThunderLoadingBoundary>;
}

async function Table({ params, searchParams }: { params: PageProps<"/campaigns/[id]/deals">["params"]; searchParams: PageProps<"/campaigns/[id]/deals">["searchParams"] }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const { db, workspace } = await requireWorkspace();
  const campaign = await getCampaign(db, workspace.id, id).catch((e) => {
    if (e instanceof ServiceError && e.code === "not_found") notFound();
    throw e;
  });
  const f = { stage: str(sp.stage), owner: str(sp.owner), payment: str(sp.payment) };
  const [stages, members, deals, products] = await Promise.all([
    listStages(db, workspace.id), listMembers(db, workspace.id), listDeals(db, workspace.id, id, f), brandProducts(db, workspace.id, campaign.brand_id),
  ]);
  const invoiceUrls = await signedUrls(db, deals.map((d) => d.invoice_path));
  const stageName = new Map(stages.map((s) => [s.id, s.name]));
  const query = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]).toString();
  const totals = deals.reduce((t, d) => ({ c: t.c + (d.client_price ?? 0), p: t.p + (d.payout ?? 0) }), { c: 0, p: 0 });

  return (
    <section className="space-y-6">
      {/* Row 1: Export CSV (left) · Campaign title (center) · Brand (right) */}
      <div className="grid grid-cols-1 items-center gap-4 md:grid-cols-3 md:items-end">
        <div className="flex flex-wrap items-center gap-3 md:justify-self-start">
          <a href={`/campaigns/${id}/deals/export${query ? `?${query}` : ""}`} className={btnPrimary}>
            Export CSV
          </a>
        </div>

        <h1 className="text-center text-3xl font-medium leading-none tracking-normal text-[#18181B] sm:text-[36px] md:justify-self-center">
          {campaign.name}
        </h1>

        <div className="flex items-center gap-2.5 md:justify-self-end">
          <Link
            href={`/brands/${campaign.brand_id}`}
            className="text-sm font-medium leading-none text-[#18181B] transition hover:text-[#FA7929] sm:text-base"
          >
            {campaign.brand?.name}
          </Link>
        </div>
      </div>

      {/* Row 2: Tabs (left) · Inline Owner / Stage / Payments filter pills (right) */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <CampaignTabs id={id} active="table" compact />

        <Form action="" className="flex flex-wrap items-center gap-2.5 whitespace-nowrap">
          <div className="flex items-center gap-2.5">
            <label htmlFor="table-owner" className="text-xs font-normal text-[#64748B]">Owner</label>
            <div className="relative">
              <AutoSubmitSelect
                key={f.owner ?? ""}
                id="table-owner"
                name="owner"
                pendingMessage="Filtering"
                defaultValue={f.owner ?? ""}
                className={pillSelectCls}
              >
                <option value="">All owners</option>
                {members.map((m) => <option key={m.user_id} value={m.user_id}>{m.full_name || m.email}</option>)}
              </AutoSubmitSelect>
              <SelectChevron />
            </div>
          </div>

          <div className="relative">
            <AutoSubmitSelect
              key={f.stage ?? ""}
              name="stage"
              aria-label="Filter by stage"
              pendingMessage="Filtering"
              defaultValue={f.stage ?? ""}
              className={pillSelectCls}
            >
              <option value="">All stages</option>
              {stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </AutoSubmitSelect>
            <SelectChevron />
          </div>

          <div className="relative">
            <AutoSubmitSelect
              key={f.payment ?? ""}
              name="payment"
              aria-label="Filter by payment status"
              pendingMessage="Filtering"
              defaultValue={f.payment ?? ""}
              className={pillSelectCls}
            >
              <option value="">All payments</option>
              <option value="pending">Pending</option>
              <option value="partly_paid">Partly paid</option>
              <option value="paid">Paid</option>
            </AutoSubmitSelect>
            <SelectChevron />
          </div>
        </Form>
      </div>

      <datalist id="table-products">{products.map((p) => <option key={p} value={p} />)}</datalist>
      {deals.length === 0 ? <Card><p className="text-sm text-[#64748B]">No influencers match.</p></Card> : (
        <div className="glass-card overflow-x-auto rounded-[20px]">
          <table className="w-full text-sm text-[#18181B]">
            <thead className="border-b border-[#E4E4E7] bg-[#F8F9FB] text-left text-xs text-[#64748B]">
              <tr>
                <th className="p-3">Influencer</th><th className="p-3">Product</th><th className="p-3">Stage</th><th className="p-3">Owner</th><th className="p-3">Deliverables</th>
                <th className="p-3 text-right">Cost to client</th><th className="p-3 text-right">Cost to agency</th><th className="p-3 text-right">Profit</th>
                <th className="p-3 text-right">Profit %</th><th className="p-3">Posting</th><th className="p-3">Payment</th>
              </tr>
            </thead>
            <tbody>
              {deals.map((d) => (
                <tr key={d.id} className="border-b border-[#E4E4E7]">
                  <td className="p-3">
                    <Link href={`/campaigns/${id}/deals/${d.id}`} className="font-medium text-[#FA7929] underline decoration-[#FA7929]/40 underline-offset-2 hover:decoration-[#FA7929]">{d.influencer?.name}</Link>
                    <div className="text-xs text-[#64748B]">@{d.influencer?.handle} · {compact(d.influencer?.followers)}</div>
                  </td>
                  <td className="p-3"><ProductCell dealId={d.id} value={d.product} listId="table-products" /></td>
                  <td className="p-3 text-[#18181B]">{stageName.get(d.stage_id ?? "") ?? "–"}</td>
                  <td className="p-3 text-[#475569]">{d.owner?.full_name || d.owner?.email || "–"}</td>
                  <td className="p-3 text-[#475569]">{d.deliverables.map((x) => `${x.count} ${x.format}`).join(", ") || "–"}</td>
                  <td className="p-3 text-right tabular-nums">{inr(d.client_price)}</td>
                  <td className="p-3 text-right tabular-nums">{inr(d.payout)}</td>
                  <td className={`p-3 text-right tabular-nums ${(d.margin ?? 0) < 0 ? "text-[#DC2626]" : ""}`}>{d.payout === null ? <span className="text-xs text-[#D97706]">No payout</span> : inr(d.margin)}</td>
                  <td className="p-3 text-right tabular-nums">{d.margin_pct === null ? "–" : `${d.margin_pct}%`}</td>
                  <td className="whitespace-nowrap p-3 text-[#475569]">{dateIN(d.posting_date)}</td>
                  <td className="p-3">
                    <div className="flex flex-col items-start gap-1.5">
                      <Badge tone={PAY_TONE[d.payment_status as keyof typeof PAY_TONE] ?? "zinc"}>{d.payment_status.replace("_", " ")}</Badge>
                      <InvoiceLinkControl
                        dealId={d.id}
                        invoicePath={d.invoice_path}
                        resolvedUrl={d.invoice_path ? invoiceUrls[d.invoice_path] : undefined}
                        compact
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-[#F8F9FB] font-medium text-[#18181B]">
              <tr>
                <td className="p-3" colSpan={5}>Total ({deals.length})</td>
                <td className="p-3 text-right tabular-nums">{inr(totals.c)}</td>
                <td className="p-3 text-right tabular-nums">{inr(totals.p)}</td>
                <td className="p-3 text-right tabular-nums">{inr(totals.c - totals.p)}</td>
                <td className="p-3 text-right tabular-nums">{totals.c > 0 ? `${(((totals.c - totals.p) / totals.c) * 100).toFixed(1)}%` : "–"}</td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      <p className="text-xs text-zinc-500">Totals here include every listed row (Dropped too). The campaign overview excludes Dropped. The export is internal and includes payouts.</p>
    </section>
  );
}

const str = (v: string | string[] | undefined) => (typeof v === "string" && v ? v : undefined);
