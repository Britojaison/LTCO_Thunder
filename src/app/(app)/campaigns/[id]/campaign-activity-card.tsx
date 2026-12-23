"use client";

import { useState } from "react";
import { dateTimeIN } from "@/lib/format";

export type CampaignActivityItem = {
  at: string;
  who: string;
  text: string;
};

function ActivityIcon({ text }: { text: string }) {
  const lower = text.toLowerCase();
  if (/price|payout|cost|paid|payment/.test(lower)) {
    return (
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700">
        <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 3h12M6 8h12M6 13l8.5 8M6 13h3a4 4 0 0 0 0-8" />
        </svg>
      </span>
    );
  }
  if (/stage|shortlisted|contacted|confirmed|posted|dropped/.test(lower)) {
    return (
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#FF7A1A]/25 bg-[#FFF3E8] text-[#FF7A1A]">
        <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <polyline points="20 6 9 17 4 12" />
        </svg>
      </span>
    );
  }
  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#E4DCCD] bg-[#F5F1E8] text-[#6B7280]">
      <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <polyline points="12 7 12 12 15 14" />
      </svg>
    </span>
  );
}

export function CampaignActivityCard({ activity }: { activity: CampaignActivityItem[] }) {
  const [showAll, setShowAll] = useState(false);
  const hasMore = activity.length > 5;
  const visible = showAll ? activity : activity.slice(0, 5);

  return (
    <section className="rounded-[16px] border border-[#E4DCCD] bg-[#FFFCF6] p-5 shadow-[0_2px_4px_rgba(28,25,23,0.03),0_8px_24px_rgba(28,25,23,0.05)]">
      <div className="mb-4 flex items-center justify-between gap-2 border-b border-[#E9E3D9] pb-3">
        <h2 className="text-sm font-semibold text-[#1C1917]">Recent activity</h2>
        {hasMore && (
          <button
            type="button"
            onClick={() => setShowAll((prev) => !prev)}
            className="text-xs font-medium text-[#FF7A1A] transition-colors duration-150 hover:text-[#F06B0C] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF7A1A]"
          >
            {showAll ? "Show latest 5" : `View all activity (${activity.length})`}
          </button>
        )}
      </div>

      {activity.length === 0 ? (
        <p className="text-sm text-[#6B7280]">No activity recorded yet.</p>
      ) : (
        <ol className="divide-y divide-[#E9E3D9]">
          {visible.map((a, i) => (
            <li key={`${a.at}-${i}`} className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0">
              <ActivityIcon text={a.text} />
              <div className="min-w-0 flex-1">
                <p className="text-sm leading-snug text-[#6B7280]">
                  <span className="font-semibold text-[#1C1917]">{a.who}</span>{" "}
                  <span>{a.text}</span>
                </p>
                <p className="mt-0.5 text-xs tabular-nums text-[#6B7280]">
                  {dateTimeIN(a.at)}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
