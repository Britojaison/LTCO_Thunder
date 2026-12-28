"use client";

import { PendingButton } from "@/components/ui/pending-button";
import Link from "next/link";
import { useState, useTransition } from "react";
import type { SearchRow } from "@/lib/services/influencers";
import { addToThisCampaignAction } from "../../actions";
import { Badge, btnPrimary, Checkbox, FitScore } from "@/components/ui";
import { cap, compact, inr, pct } from "@/lib/format";

export function CampaignPicker({ campaignId, rows, inCampaign }: { campaignId: string; rows: SearchRow[]; inCampaign: string[] }) {
  const already = new Set(inCampaign);
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [result, setResult] = useState<{ ok?: string; error?: string }>({});
  const [pending, start] = useTransition();
  const [pendingRow, setPendingRow] = useState<string>();
  const selectable = rows.filter((r) => !already.has(r.id) && !added.has(r.id));
  const allOn = selectable.length > 0 && selectable.every((r) => selected.has(r.id));
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const add = (ids: string[], rowId?: string) => {
    setPendingRow(rowId);
    start(async () => {
      const res = await addToThisCampaignAction(campaignId, ids);
      setResult(res);
      if (res.ok) {
        setAdded((a) => new Set([...a, ...ids]));
        setSelected(new Set());
      }
    });
  };

  return (
    <div className="space-y-3">
      <div className="glass-card sticky top-20 z-10 flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
        <span className="px-1 text-[#475569]">{selected.size} selected</span>
        <PendingButton pending={pending && !pendingRow} disabled={pending || !selected.size} onClick={() => add([...selected])} className={btnPrimary}>
          {`Add ${selected.size || ""} to campaign`}
        </PendingButton>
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
                  onChange={() => setSelected(allOn ? new Set() : new Set(selectable.map((r) => r.id)))}
                />
              </th>
              <th className="p-3">Fit</th><th className="p-3">Influencer</th><th className="p-3">Location</th><th className="p-3">Niches</th>
              <th className="p-3 text-right">Followers</th><th className="p-3 text-right">ER</th><th className="p-3 text-right" title="Latest amount paid, or quoted rate if no deals yet">Reel rate</th><th className="p-3" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const inIt = already.has(r.id) || added.has(r.id);
              return (
                <tr
                  key={r.id}
                  onClick={(e) => {
                    if (!inIt && !(e.target as HTMLElement).closest("a,button,input,label")) {
                      toggle(r.id);
                    }
                  }}
                  className={`border-b border-[#E4E4E7] last:border-0 transition-colors ${
                    !inIt ? "cursor-pointer hover:bg-[#F8F9FB]" : ""
                  } ${!inIt && selected.has(r.id) ? "bg-[#F8F9FB]" : ""}`}
                >
                  <td className="p-3">
                    <Checkbox
                      aria-label={`Select ${r.name}`}
                      tone={inIt ? "emerald" : "orange"}
                      disabled={inIt}
                      checked={inIt || selected.has(r.id)}
                      onChange={() => toggle(r.id)}
                    />
                  </td>
                  <td className="p-3"><FitScore score={r.fit_score} /></td>
                  <td className="p-3">
                    <Link href={`/influencers/${r.id}`} target="_blank" className="font-medium text-[#18181B] hover:text-[#FA7929] hover:underline">{r.name}</Link>
                    <div className="flex flex-wrap items-center gap-1 text-xs text-[#64748B]">
                      @{r.handle}{r.worked_before && <Badge tone="green">Worked with us</Badge>}{r.is_blacklisted && <Badge tone="red">Blacklisted</Badge>}
                    </div>
                  </td>
                  <td className="p-3 text-[#475569]">{[r.city, r.state].filter(Boolean).map(cap).join(", ") || "–"}</td>
                  <td className="p-3 text-[#475569]">{r.niche_tags.slice(0, 3).map(cap).join(", ") || "–"}</td>
                  <td className="p-3 text-right tabular-nums">{compact(r.followers)}</td>
                  <td className="p-3 text-right tabular-nums">{pct(r.engagement_rate)}</td>
                  <td className="p-3 text-right tabular-nums">{inr(r.rate_reel)}</td>
                  <td className="p-3 text-right">
                    {inIt ? <Badge tone="green">In campaign</Badge> : (
                      <PendingButton pending={pending && pendingRow === r.id} disabled={pending} onClick={() => add([r.id], r.id)} className="text-xs text-[#FA7929] underline hover:brightness-110">Add</PendingButton>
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
