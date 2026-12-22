"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { compact, inr } from "@/lib/format";

export type OverviewDealRow = {
  id: string;
  stage: string;
  dropped: boolean;
  client_price: number | null;
  payout: number | null;
  margin: number | null;
  margin_pct: number | null;
  product: string | null;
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
        className="h-8 w-8 shrink-0 rounded-full border border-white/10 object-cover"
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-amber-500/25 bg-amber-500/15 text-[11px] font-semibold text-amber-300"
    >
      {initials}
    </span>
  );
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

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search influencer or @handle…"
            aria-label="Search campaign influencers"
            className="h-9 w-full rounded-lg border border-zinc-700/70 bg-zinc-900/80 px-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-[#FA7929] focus:outline-none sm:w-56"
          />
          <select
            aria-label="Filter by stage"
            value={stageFilter}
            onChange={(e) => setStageFilter(e.target.value)}
            className="h-9 rounded-lg border border-zinc-700/70 bg-zinc-900/80 px-3 text-xs text-zinc-200 focus:border-[#FA7929] focus:outline-none"
          >
            <option value="all">All stages ({deals.length})</option>
            {stageOptions.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>
        <span className="text-xs text-zinc-400 tabular-nums">
          Showing {filtered.length} of {deals.length}
        </span>
      </div>

      <div className="max-h-[460px] overflow-x-auto overflow-y-auto rounded-xl border border-white/10 [color-scheme:dark]">
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-10 border-b border-white/10 bg-[#14161c] text-left text-xs text-zinc-400">
            <tr>
              <th className="px-4 py-2.5 font-medium">Influencer</th>
              <th className="px-3 py-2.5 font-medium">Stage</th>
              <th className="whitespace-nowrap px-3 py-2.5 text-right font-medium">Cost to client</th>
              <th className="whitespace-nowrap px-3 py-2.5 text-right font-medium">Cost to agency</th>
              <th className="whitespace-nowrap px-3 py-2.5 text-right font-medium">Profit</th>
              <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">Profit %</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-xs text-zinc-400">
                  No influencers match this filter.
                </td>
              </tr>
            ) : (
              filtered.map((d) => (
                <tr
                  key={d.id}
                  className={`border-t border-white/10 first:border-t-0 transition-colors hover:bg-white/[0.03] ${
                    d.dropped ? "text-zinc-500 line-through" : "text-zinc-200"
                  }`}
                >
                  <td className="px-4 py-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <DealAvatar id={d.influencer?.id} name={d.influencer?.name ?? "?"} />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Link
                            href={`/campaigns/${campaignId}/deals/${d.id}`}
                            className="font-medium text-[#FA7929] underline decoration-[#FA7929]/40 underline-offset-2 hover:decoration-[#FA7929]"
                          >
                            {d.influencer?.name ?? "–"}
                          </Link>
                          {d.influencer?.id && (
                            <Link
                              href={`/influencers/${d.influencer.id}`}
                              title="Open influencer profile"
                              className="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] font-medium text-zinc-300 no-underline transition-colors hover:border-white/25 hover:text-white"
                            >
                              Profile ↗
                            </Link>
                          )}
                          {d.product && (
                            <span className="rounded-full border border-white/15 bg-white/10 px-2 py-0.5 text-[11px] text-zinc-200">
                              {d.product}
                            </span>
                          )}
                        </div>
                        {d.influencer && (
                          <div className="text-xs text-zinc-400">
                            {d.influencer.handle ? `@${d.influencer.handle}` : "No handle"} · {compact(d.influencer.followers)}
                          </div>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-zinc-300">{d.stage}</td>
                  {d.client_price === null && d.payout === null ? (
                    <td colSpan={2} className="whitespace-nowrap px-3 py-2.5 text-right">
                      <Link href={`/campaigns/${campaignId}/deals/${d.id}`} className="text-xs font-medium text-[#FA7929] hover:underline">
                        Set price →
                      </Link>
                    </td>
                  ) : (
                    <>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{inr(d.client_price)}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{inr(d.payout)}</td>
                    </>
                  )}
                  <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{inr(d.margin)}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums">
                    {d.margin_pct === null ? "–" : `${d.margin_pct}%`}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-zinc-500">
        Click an influencer’s name to open their deal (price, payout, contract, contact log and payment), or Profile ↗ for their directory profile.
      </p>
    </div>
  );
}
