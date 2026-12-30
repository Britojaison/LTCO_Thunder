import Link from "next/link";
import { resolveCampaignPalette } from "@/lib/campaign-colors";
import { getCampaignStatusStyle } from "@/lib/campaign-status-colors";
import type { CampaignInfluencerItem, listCampaigns, PipelineMix } from "@/lib/services/campaigns";
import { CampaignInfluencersPreview } from "./campaign-influencers-preview";
import { CampaignCardMenu, PinBadgeIcon } from "./campaign-card-menu";
import { isCampaignAwaitingClosure } from "./status-badge";
import { dateIN, inr } from "@/lib/format";

type Row = Awaited<ReturnType<typeof listCampaigns>>[number];

const STATUS_LABELS = { planning: "Planning", live: "Live", completed: "Completed", archived: "Archived" } as const;
const initials = (name: string | null) => (name ?? "?").split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("");
const DAY = 864e5;

/** Day X of Y for a running campaign, or how far off / how long ago. Dates are calendar days in IST. */
function timeline(start: string | null, end: string | null, today: string) {
  const d = (x: string) => new Date(`${x}T00:00:00Z`).getTime();
  const t = d(today);
  if (end && end < today) {
    const n = Math.round((t - d(end)) / DAY);
    return { pct: 100, text: `Ended ${n} day${n > 1 ? "s" : ""} ago` };
  }
  if (!start || !end) return null;
  const s = d(start), e = d(end);
  const span = Math.max(1, Math.round((e - s) / DAY) + 1);
  if (t < s) { const n = Math.round((s - t) / DAY); return { pct: 0, text: `Starts in ${n} day${n > 1 ? "s" : ""}` }; }
  const day = Math.round((t - s) / DAY) + 1;
  const left = span - day;
  return { pct: Math.round((day / span) * 100), text: `Day ${day} of ${span}${left ? ` · ${left} left` : " · last day"}` };
}

function MixBar({ m, mainColor, secondaryColor }: { m: PipelineMix; mainColor: string; secondaryColor: string }) {
  const active = m.total - m.dropped;
  if (!m.total) return <p className="text-xs" style={{ color: secondaryColor }}>No influencers yet</p>;
  if (active > 0 && m.confirmed === active && m.working === 0 && m.done === 0) {
    return (
      <p className="text-xs" style={{ color: secondaryColor }}>
        <span className="font-semibold" style={{ color: mainColor }}>{active}</span> influencer{active === 1 ? "" : "s"} · all confirmed
      </p>
    );
  }
  const seg = [
    { n: m.working, label: "in progress" },
    { n: m.confirmed, label: "confirmed" },
    { n: m.done, label: "done" },
    { n: m.dropped, label: "dropped" },
  ].filter((x) => x.n > 0);
  return (
    <p className="text-xs" style={{ color: secondaryColor }}>
      <span className="font-semibold" style={{ color: mainColor }}>{active}</span> influencer{active === 1 ? "" : "s"}
      {seg.map((x) => (
        <span key={x.label}> · {x.n} {x.label}</span>
      ))}
    </p>
  );
}

export function CampaignCard({ c, mix, today, colorIndex = 0, influencers, pinned = false, onPinChange }: {
  c: Row; mix: PipelineMix; today: string; colorIndex?: number; influencers?: CampaignInfluencerItem[];
  pinned?: boolean; onPinChange?: (nextPinned: boolean) => void;
}) {
  const palette = resolveCampaignPalette(c.card_color, colorIndex);
  const tl = c.status === "live" || c.status === "planning" ? timeline(c.start_date, c.end_date, today) : null;
  const ended = isCampaignAwaitingClosure(c.status, c.end_date, today);
  const primaryText = "#1C1917";
  const secondaryText = "#475569";
  const isWhiteCard = palette.deep === "#FFFFFF" && palette.mid === "#FFFFFF";
  const cardBackground = isWhiteCard
    ? "#FFFFFF"
    : `linear-gradient(135deg, ${palette.deep}, ${palette.mid})`;
  const dividerColor = isWhiteCard ? "#E5E7EB" : "rgba(28, 25, 23, 0.1)";
  const trackBg = isWhiteCard ? "#E9E3D9" : "rgba(28, 25, 23, 0.12)";
  const profitPositiveColor = "#047857";
  const profitNegativeColor = "#DC2626";
  const statusTheme = getCampaignStatusStyle(c.status, ended);
  const statusText = ended ? statusTheme.label : STATUS_LABELS[c.status] ?? c.status;
  const f = c.fin;
  const clientBudget = inr(f.cost_to_client);
  const allMissing = f.influencer_count > 0 && f.missing_payout === f.influencer_count;
  const progressPct = tl?.pct ?? (c.status === "completed" ? 100 : 0);

  return (
    <article
      style={{ background: cardBackground }}
      className="group relative flex h-full min-w-0 flex-col justify-between gap-2.5 overflow-hidden rounded-[20px] border border-[#E5E7EB] p-5 font-normal shadow-none transition-colors duration-200 hover:border-[#D1D5DB]"
    >
      <div className="relative z-10 space-y-2">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              {pinned && <PinBadgeIcon className="h-3.5 w-3.5 shrink-0" />}
              <h3 className="min-w-0 truncate text-base font-bold transition-opacity group-hover:opacity-85" style={{ color: primaryText }}>
                <Link href={`/campaigns/${c.id}`} className="after:absolute after:inset-0">
                  {c.name}
                </Link>
              </h3>
            </div>
            <p className="mt-0.5 truncate text-xs" style={{ color: secondaryText }}>
              {c.start_date ? `${dateIN(c.start_date)} – ${dateIN(c.end_date)}` : c.end_date ? `End date ${dateIN(c.end_date)}` : "No dates set"}
            </p>
          </div>
          <div className="flex shrink-0 items-start gap-2">
            <div className="flex flex-col items-end gap-1">
              <p className="max-w-36 truncate text-sm font-medium" style={{ color: secondaryText }}>{c.brand}</p>
              <span
                style={{
                  backgroundColor: statusTheme.bg,
                  color: statusTheme.color,
                  borderColor: statusTheme.bg,
                }}
                className="inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium leading-none"
              >
                {statusText}
              </span>
            </div>
            <CampaignCardMenu
              campaignId={c.id}
              campaignName={c.name}
              pinned={pinned}
              onPinChange={onPinChange}
            />
          </div>
        </div>

        <div className="h-[2.5px] w-full overflow-hidden rounded-full" style={{ backgroundColor: trackBg }}>
          <div className="h-full rounded-full" style={{ width: `${progressPct}%`, backgroundColor: palette.accent }} />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs" style={{ color: secondaryText }}>
          <span>{tl?.text ?? (c.status === "completed" ? "Completed" : "")}</span>
          <MixBar m={mix} mainColor={primaryText} secondaryColor={secondaryText} />
        </div>

        <CampaignInfluencersPreview influencers={influencers} />
      </div>

      <footer style={{ borderTopColor: dividerColor }} className="relative z-10 flex items-center justify-between gap-3 border-t pt-2.5 text-xs">
        <div className="min-w-0 space-y-0.5">
          {f.influencer_count === 0 ? null : allMissing ? (
            <p className="font-medium" style={{ color: profitNegativeColor }}>Payouts missing</p>
          ) : (
            <p style={{ color: secondaryText }}>
              Profit{" "}
              <span
                className="font-bold tabular-nums"
                style={{ color: f.profit < 0 ? profitNegativeColor : f.profit > 0 ? profitPositiveColor : primaryText }}
              >
                {inr(f.profit)}
              </span>
              {f.profit_pct !== null && <span> · {f.profit_pct}%</span>}
              {f.missing_payout > 0 && <span className="font-medium text-[#D97706]"> · partial</span>}
            </p>
          )}
          <p className="truncate" style={{ color: secondaryText }} title={`Client budget ${clientBudget}`}>
            Client <span className="font-bold tabular-nums" style={{ color: primaryText }}>{clientBudget}</span>
          </p>
        </div>

        <div className="relative z-10 flex shrink-0 items-center gap-2.5">
          <Link
            href={`/campaigns/${c.id}/report`}
            className="whitespace-nowrap rounded-full bg-[#FB923C] px-3.5 py-1 text-xs font-medium text-[#FFFFFF] shadow-xs transition-colors hover:bg-[#F97316]"
          >
            Client report
          </Link>
          <span
            title={c.poc ? `POC: ${c.poc}` : "No POC"}
            className="flex items-center gap-1.5 text-xs"
            style={{ color: secondaryText }}
          >
            <span
              style={c.poc ? { backgroundColor: palette.accent, color: "#FFFFFF" } : undefined}
              className={`flex size-7 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold ${
                c.poc ? "" : "bg-amber-200 text-amber-900"
              }`}
            >
              {c.poc ? initials(c.poc) : "?"}
            </span>
            <span className="max-w-16 truncate">{c.poc ? c.poc.split(" ")[0] : "No POC"}</span>
          </span>
        </div>
      </footer>
    </article>
  );
}
