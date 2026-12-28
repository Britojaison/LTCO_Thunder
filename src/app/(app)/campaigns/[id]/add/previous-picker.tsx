"use client";

import { PendingButton } from "@/components/ui/pending-button";
import Link from "next/link";
import { useState, useTransition } from "react";
import type { PreviousRow } from "@/lib/services/campaigns";
import { addFromPreviousAction } from "../../actions";
import { Badge, btnPrimary, Checkbox } from "@/components/ui";
import { compact, inr } from "@/lib/format";

/** Pick influencers from a previous campaign. Dropped ones are hidden unless asked for. */
export function PreviousPicker({ campaignId, sourceId, sourceName, rows, inCampaign }: {
  campaignId: string; sourceId: string; sourceName: string; rows: PreviousRow[]; inCampaign: string[];
}) {
  const already = new Set(inCampaign);
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [showDropped, setShowDropped] = useState(false);
  const [copy, setCopy] = useState(false);
  const [result, setResult] = useState<{ ok?: string; error?: string }>({});
  const [pending, start] = useTransition();
  const [pendingRow, setPendingRow] = useState<string>();

  const visible = rows.filter((r) => showDropped || !r.dropped);
  const hiddenDropped = rows.filter((r) => r.dropped).length;
  const isIn = (id: string) => already.has(id) || added.has(id);
  const selectable = visible.filter((r) => !isIn(r.influencer.id) && !r.influencer.is_blacklisted);
  const allOn = selectable.length > 0 && selectable.every((r) => selected.has(r.influencer.id));
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const add = (ids: string[], rowId?: string) => {
    setPendingRow(rowId);
    start(async () => {
      const res = await addFromPreviousAction(campaignId, ids, copy ? sourceId : null);
      setResult(res);
      if (res.ok) { setAdded((a) => new Set([...a, ...ids])); setSelected(new Set()); }
    });
  };

  return (
    <div className="space-y-3">
      <div className="glass-card sticky top-20 z-10 flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
        <span className="px-1 text-[#475569]">{selected.size} selected</span>
        <PendingButton pending={pending && !pendingRow} disabled={pending || !selected.size} onClick={() => add([...selected])} className={btnPrimary}>
          {`Add ${selected.size || ""} to campaign`}
        </PendingButton>
        <label className="flex cursor-pointer items-center gap-2 text-[#475569]" title="Copies cost to client, payout, product and deliverables. You can edit them on each deal.">
          <Checkbox checked={copy} onChange={(e) => setCopy(e.target.checked)} />
          Copy price, payout and product from {sourceName}
        </label>
        {hiddenDropped > 0 && (
          <label className="flex cursor-pointer items-center gap-2 text-[#64748B]">
            <Checkbox checked={showDropped} onChange={(e) => setShowDropped(e.target.checked)} /> Show {hiddenDropped} dropped
          </label>
        )}
        <Link href={`/campaigns/${campaignId}`} className="text-[#475569] underline hover:text-[#18181B]">Back to campaign</Link>
        {result.ok && <span className="text-[#059669]">{result.ok}</span>}
        {result.error && <span className="text-[#DC2626]">{result.error}</span>}
      </div>

      <div className="glass-card overflow-x-auto rounded-[20px]">
        <table className="w-full text-sm text-[#18181B]">
          <thead className="border-b border-[#E4E4E7] bg-[#F8F9FB] text-left text-xs text-[#64748B]">
            <tr>
              <th className="w-10 p-3">
                <Checkbox
                  aria-label="Select all"
                  checked={allOn}
                  disabled={!selectable.length}
                  onChange={() => setSelected(allOn ? new Set() : new Set(selectable.map((r) => r.influencer.id)))}
                />
              </th>
              <th className="p-3">Influencer</th>
              <th className="p-3 text-right">Followers</th>
              <th className="p-3">Stage reached</th>
              <th className="p-3">Product</th>
              <th className="p-3 text-right">Cost to client</th>
              <th className="p-3 text-right">Payout</th>
              <th className="p-3 text-right">Views</th>
              <th className="p-3 text-right">Cost per view</th>
              <th className="p-3" />
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => {
              const id = r.influencer.id;
              const inIt = isIn(id);
              const blocked = r.influencer.is_blacklisted;
              const cpv = r.client_price && r.views ? Math.round((Number(r.client_price) / r.views) * 100) / 100 : null;
              return (
                <tr
                  key={id}
                  onClick={(e) => {
                    if (!inIt && !blocked && !(e.target as HTMLElement).closest("a,button,input,label")) {
                      toggle(id);
                    }
                  }}
                  className={`border-b border-[#E4E4E7] last:border-0 transition-colors ${
                    !inIt && !blocked ? "cursor-pointer hover:bg-[#F8F9FB]" : ""
                  } ${!inIt && selected.has(id) ? "bg-[#F8F9FB]" : ""} ${r.dropped ? "text-zinc-500" : ""}`}
                >
                  <td className="p-3">
                    <Checkbox
                      aria-label={`Select ${r.influencer.name}`}
                      tone={inIt ? "emerald" : "orange"}
                      disabled={inIt || blocked}
                      checked={inIt || selected.has(id)}
                      onChange={() => toggle(id)}
                    />
                  </td>
                  <td className="p-3">
                    <Link href={`/influencers/${id}`} target="_blank" className="font-medium text-[#18181B] hover:text-[#FA7929] hover:underline">{r.influencer.name}</Link>
                    <div className="flex flex-wrap items-center gap-1 text-xs text-[#64748B]">@{r.influencer.handle}{blocked && <Badge tone="red">Blacklisted</Badge>}</div>
                  </td>
                  <td className="p-3 text-right tabular-nums">{compact(r.influencer.followers)}</td>
                  <td className="p-3">{r.stage}</td>
                  <td className="p-3 text-[#475569]">{r.product ?? "–"}</td>
                  <td className="p-3 text-right tabular-nums">{inr(r.client_price)}</td>
                  <td className="p-3 text-right tabular-nums">{inr(r.payout)}</td>
                  <td className="p-3 text-right tabular-nums">{r.views === null ? "–" : compact(r.views)}</td>
                  <td className="p-3 text-right tabular-nums">{cpv === null ? "–" : `₹${cpv}`}</td>
                  <td className="p-3 text-right">
                    {inIt ? <Badge tone="green">In campaign</Badge> : blocked ? null : (
                      <PendingButton pending={pending && pendingRow === id} disabled={pending} onClick={() => add([id], id)} className="text-xs text-[#FA7929] underline hover:brightness-110">Add</PendingButton>
                    )}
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
