"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { compact, inr } from "@/lib/format";
import { formatEmailStatusLabel } from "@/lib/import/email-status";
import { InvoiceLinkControl } from "@/components/campaigns/invoice-link-control";

export type OverviewDealRow = {
  id: string;
  stage: string;
  dropped: boolean;
  client_price: number | null;
  payout: number | null;
  margin: number | null;
  margin_pct: number | null;
  product: string | null;
  payment_status?: string | null;
  invoice_path?: string | null;
  invoice_url?: string | null;
  email_status?: string | null;
  influencer?: {
    id: string;
    name: string;
    handle: string;
    followers: number | null;
  };
};

function DealAvatar({ id, name }: { id?: string; name: string }) {
  const [failed, setFailed] = useState(false);
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => Array.from(part)[0] ?? "")
      .join("")
      .toUpperCase() || "?";

  if (id && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={`/api/influencers/${id}/cover`}
        alt=""
        onError={() => setFailed(true)}
        className="h-8 w-8 shrink-0 rounded-full border border-[#E4E4E7] object-cover"
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-amber-500/25 bg-amber-500/15 text-[11px] font-semibold text-[#B45309]"
    >
      {initials}
    </span>
  );
}

function emailStatusBadgeCls(status: string | null | undefined): string {
  if (status === "sent") return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (status === "not_sent") return "border-amber-200 bg-amber-50 text-amber-800";
  return "border-[#E4DCCD] bg-[#F5F1E8]/70 text-[#6B7280]";
}

function paymentStatusLabel(status: string | null | undefined): string {
  if (status === "paid") return "Paid";
  if (status === "partly_paid") return "Partly paid";
  return "Pending";
}

function paymentStatusBadgeCls(status: string | null | undefined): string {
  if (status === "paid") return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (status === "partly_paid") return "border-amber-200 bg-amber-50 text-amber-800";
  return "border-[#E4DCCD] bg-[#F5F1E8]/70 text-[#6B7280]";
}

const PAGE_SIZE = 10;

function stageBadgeCls(stage: string, dropped: boolean): string {
  if (dropped || stage === "Dropped") return "border-rose-200 bg-rose-50 text-rose-700";
  const lower = stage.toLowerCase();
  if (lower === "paid" || lower === "posted" || lower === "data collected") {
    return "border-emerald-200 bg-emerald-50 text-emerald-700";
  }
  if (lower === "confirmed" || lower === "content review") {
    return "border-sky-200 bg-sky-50 text-sky-700";
  }
  if (lower === "contacted") {
    return "border-amber-200 bg-amber-50 text-amber-800";
  }
  return "border-[#E4DCCD] bg-[#F5F1E8]/70 text-[#1C1917]";
}

export function CampaignInfluencersTable({
  campaignId,
  deals,
}: {
  campaignId: string;
  deals: OverviewDealRow[];
}) {
  const [query, setQuery] = useState("");
  const [stageFilter, setStageFilter] = useState("all");
  const [page, setPage] = useState(1);

  const stageOptions = useMemo(() => {
    const seen = new Set<string>();
    for (const d of deals) {
      if (d.stage && d.stage !== "–") seen.add(d.stage);
    }
    return Array.from(seen);
  }, [deals]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return deals.filter((d) => {
      if (stageFilter !== "all" && d.stage !== stageFilter) return false;
      if (!q) return true;
      const name = d.influencer?.name?.toLowerCase() ?? "";
      const handle = d.influencer?.handle?.toLowerCase() ?? "";
      const product = d.product?.toLowerCase() ?? "";
      return name.includes(q) || handle.includes(q) || product.includes(q);
    });
  }, [deals, query, stageFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paged = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-[#1C1917]">
            Influencers <span className="font-normal tabular-nums text-[#6B7280]">({deals.length})</span>
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search influencer or @handle…"
            aria-label="Search campaign influencers"
            className="h-9 w-full rounded-lg border border-[#E4DCCD] bg-white px-3 text-xs text-[#1C1917] placeholder:text-[#6B7280] focus:border-[#FF7A1A] focus:outline-none sm:w-56"
          />
          <select
            aria-label="Filter by stage"
            value={stageFilter}
            onChange={(e) => {
              setStageFilter(e.target.value);
              setPage(1);
            }}
            className="h-9 rounded-lg border border-[#E4DCCD] bg-white px-3 text-xs text-[#1C1917] focus:border-[#FF7A1A] focus:outline-none"
          >
            <option value="all">All stages ({deals.length})</option>
            {stageOptions.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
          <span className="text-xs tabular-nums text-[#6B7280]">
            Showing {filtered.length} of {deals.length}
          </span>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-[#E9E3D9] bg-white">
        <table className="w-full text-sm">
          <thead className="border-b border-[#E9E3D9] bg-[#F5F1E8]/55 text-left text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
            <tr>
              <th className="px-4 py-2.5">Influencer</th>
              <th className="px-3 py-2.5">Stage</th>
              <th className="whitespace-nowrap px-3 py-2.5">Email</th>
              <th className="whitespace-nowrap px-3 py-2.5">Payment &amp; Invoice</th>
              <th className="whitespace-nowrap px-3 py-2.5 text-right">Cost to client</th>
              <th className="whitespace-nowrap px-3 py-2.5 text-right">Cost to agency</th>
              <th className="whitespace-nowrap px-3 py-2.5 text-right">Profit</th>
              <th className="whitespace-nowrap px-4 py-2.5 text-right">Profit %</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E9E3D9]">
            {paged.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-xs text-[#6B7280]">
                  No influencers match this filter.
                </td>
              </tr>
            ) : (
              paged.map((d) => (
                <tr
                  key={d.id}
                  className={`transition-colors duration-150 hover:bg-[#FFFCF6] ${
                    d.dropped ? "text-[#6B7280] line-through" : "text-[#1C1917]"
                  }`}
                >
                  <td className="px-4 py-2.5 align-middle">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <DealAvatar id={d.influencer?.id} name={d.influencer?.name ?? "?"} />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Link
                            href={`/campaigns/${campaignId}/deals/${d.id}`}
                            className="font-semibold text-[#1C1917] transition-colors hover:text-[#FF7A1A]"
                          >
                            {d.influencer?.name ?? "–"}
                          </Link>
                          {d.influencer?.id && (
                            <Link
                              href={`/influencers/${d.influencer.id}`}
                              title="Open influencer profile"
                              className="rounded border border-[#E4DCCD] bg-[#FFFCF6] px-1.5 py-0.5 text-[10px] font-medium text-[#6B7280] no-underline transition-colors hover:border-[#FF7A1A]/40 hover:text-[#FF7A1A]"
                            >
                              Profile ↗
                            </Link>
                          )}
                          {d.product && (
                            <span className="rounded-full border border-[#E4DCCD] bg-[#F5F1E8]/65 px-2 py-0.5 text-[11px] text-[#1C1917]">
                              {d.product}
                            </span>
                          )}
                        </div>
                        {d.influencer && (
                          <div className="truncate text-xs text-[#6B7280]">
                            {d.influencer.handle ? `@${d.influencer.handle}` : "No handle"} · {compact(d.influencer.followers)}
                          </div>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 align-middle">
                    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${stageBadgeCls(d.stage, d.dropped)}`}>
                      {d.stage}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 align-middle">
                    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${emailStatusBadgeCls(d.email_status)}`}>
                      {formatEmailStatusLabel(d.email_status)}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 align-middle">
                    <div className="flex flex-col items-start gap-1">
                      <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${paymentStatusBadgeCls(d.payment_status)}`}>
                        {paymentStatusLabel(d.payment_status)}
                      </span>
                      <InvoiceLinkControl
                        dealId={d.id}
                        invoicePath={d.invoice_path}
                        resolvedUrl={d.invoice_url}
                        compact
                      />
                    </div>
                  </td>
                  {d.client_price === null && d.payout === null ? (
                    <td colSpan={2} className="whitespace-nowrap px-3 py-2.5 text-right align-middle">
                      <Link href={`/campaigns/${campaignId}/deals/${d.id}`} className="text-xs font-medium text-[#FF7A1A] hover:underline">
                        Set price →
                      </Link>
                    </td>
                  ) : (
                    <>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right align-middle font-medium tabular-nums">{inr(d.client_price)}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right align-middle font-medium tabular-nums">{inr(d.payout)}</td>
                    </>
                  )}
                  <td className="whitespace-nowrap px-3 py-2.5 text-right align-middle font-medium tabular-nums">{inr(d.margin)}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right align-middle font-medium tabular-nums">
                    {d.margin_pct === null ? "–" : `${d.margin_pct}%`}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B7280]">
        <p>
          Click an influencer’s name to open their deal, or Profile ↗ for their directory profile.
        </p>
        {totalPages > 1 && (
          <div className="flex items-center gap-2 tabular-nums">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-lg border border-[#E4DCCD] bg-white px-2.5 py-1 font-medium text-[#1C1917] transition-colors hover:bg-[#F5F1E8]/60 disabled:opacity-45"
            >
              Previous
            </button>
            <span>
              Page {safePage} of {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded-lg border border-[#E4DCCD] bg-white px-2.5 py-1 font-medium text-[#1C1917] transition-colors hover:bg-[#F5F1E8]/60 disabled:opacity-45"
            >
              Next
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
