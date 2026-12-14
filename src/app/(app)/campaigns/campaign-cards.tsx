import Link from "next/link";
import { RimGlassOverlays, rimGlassSurfaceStyle, type RimPalette } from "@/components/rim-glass";
import TiltCard from "@/components/TiltCard";
import type { listCampaigns, PipelineMix } from "@/lib/services/campaigns";
import { isCampaignAwaitingClosure } from "./status-badge";
import { dateIN, inr } from "@/lib/format";

type Row = Awaited<ReturnType<typeof listCampaigns>>[number];

const STATUS_LABELS = { planning: "Planning", live: "Live", completed: "Completed", archived: "Archived" } as const;
const CARD_PALETTES: readonly RimPalette[] = [
  { deep: "#071315", mid: "#0C292C", main: "#B8F6EC", secondary: "#9AC2BE", accent: "#6EE7D8", glow: "#2DD4BF", rim: "#99F6E4" }, // Aqua teal
  { deep: "#070E18", mid: "#0E223B", main: "#BFDCFF", secondary: "#9CB4CF", accent: "#7DC4FF", glow: "#38BDF8", rim: "#BAE6FD" }, // Sky blue
  { deep: "#0B0816", mid: "#1C1338", main: "#D4C4FF", secondary: "#ABA0C9", accent: "#B49AFF", glow: "#8B5CF6", rim: "#DDD6FE" }, // Violet purple
  { deep: "#130A08", mid: "#2C1610", main: "#FFD6C2", secondary: "#C8A79B", accent: "#F59E6C", glow: "#FB7138", rim: "#FED7AA" }, // Coral
  { deep: "#130F07", mid: "#2B210E", main: "#FDE7B2", secondary: "#C5B692", accent: "#E7BE64", glow: "#F59E0B", rim: "#FEF08A" }, // Amber
];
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
        <span style={{ color: mainColor }}>{active}</span> influencer{active === 1 ? "" : "s"} · all confirmed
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
      <span style={{ color: mainColor }}>{active}</span> influencer{active === 1 ? "" : "s"}
      {seg.map((x) => (
        <span key={x.label}> · {x.n} {x.label}</span>
      ))}
    </p>
  );
}

export function CampaignCard({ c, mix, due, today, colorIndex = 0 }: {
  c: Row; mix: PipelineMix; due: number; today: string; colorIndex?: number;
}) {
  const palette = CARD_PALETTES[((colorIndex % CARD_PALETTES.length) + CARD_PALETTES.length) % CARD_PALETTES.length]!;
  const tl = c.status === "live" || c.status === "planning" ? timeline(c.start_date, c.end_date, today) : null;
  const ended = isCampaignAwaitingClosure(c.status, c.end_date, today);
  const statusText = ended ? "Ended" : STATUS_LABELS[c.status] ?? c.status;
  const f = c.fin;
  const clientBudget = inr(f.cost_to_client);
  const allMissing = f.influencer_count > 0 && f.missing_payout === f.influencer_count;
  const progressPct = tl?.pct ?? (c.status === "completed" ? 100 : 0);

  return (
    <TiltCard
      as="article"
      style={rimGlassSurfaceStyle(palette)}
      className="group flex h-full min-h-[266px] min-w-0 flex-col justify-between gap-3 overflow-hidden rounded-[22px] p-6 font-normal"
    >
      <RimGlassOverlays palette={palette} />
      <div className="relative z-10 space-y-2.5">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="min-w-0 truncate text-base font-semibold transition-opacity group-hover:opacity-85" style={{ color: palette.main }}>
            <Link href={`/campaigns/${c.id}`} className="after:absolute after:inset-0">
              {c.name}
            </Link>
          </h3>
          <p className="shrink-0 truncate text-sm" style={{ color: palette.secondary }}>{c.brand}</p>
        </div>

        <div className="flex items-center justify-between gap-3 text-xs" style={{ color: palette.secondary }}>
          <span className="truncate">
            {c.start_date ? `${dateIN(c.start_date)} – ${dateIN(c.end_date)}` : c.end_date ? `End date ${dateIN(c.end_date)}` : "No dates set"}
          </span>
          <span className="shrink-0">{statusText}</span>
        </div>

        <div className="h-[2.5px] w-full overflow-hidden rounded-full bg-white/15">
          <div className="h-full rounded-full" style={{ width: `${progressPct}%`, backgroundColor: palette.accent }} />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs" style={{ color: palette.secondary }}>
          <span>{tl?.text ?? (c.status === "completed" ? "Completed" : "")}</span>
          <MixBar m={mix} mainColor={palette.main} secondaryColor={palette.secondary} />
        </div>

        {due > 0 && (
          <p className="text-xs text-[#fda4af]">
            {due} snapshot{due > 1 ? "s" : ""} due
          </p>
        )}
      </div>

      <footer style={{ borderTopColor: "rgba(255, 255, 255, 0.14)" }} className="relative z-10 flex items-center justify-between gap-3 border-t pt-3 text-xs">
        <div className="min-w-0 space-y-0.5">
          {f.influencer_count === 0 ? null : allMissing ? (
            <p className="text-[#fda4af]">Payouts missing</p>
          ) : (
            <p style={{ color: palette.secondary }}>
              Profit{" "}
              <span className="tabular-nums" style={{ color: f.profit < 0 ? "#fda4af" : palette.main }}>
                {inr(f.profit)}
              </span>
              {f.profit_pct !== null && <span> · {f.profit_pct}%</span>}
              {f.missing_payout > 0 && <span className="text-[#fda4af]"> · partial</span>}
            </p>
          )}
          <p className="truncate" style={{ color: palette.secondary }} title={`Client budget ${clientBudget}`}>
            Client <span className="tabular-nums" style={{ color: palette.main }}>{clientBudget}</span>
          </p>
        </div>

        <div className="relative z-10 flex shrink-0 items-center gap-2.5">
          <Link
            href={`/campaigns/${c.id}/report`}
            style={{ borderColor: `${palette.accent}55`, color: palette.main }}
            className="whitespace-nowrap rounded-full border bg-white/[0.08] px-3.5 py-1 text-xs shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] backdrop-blur-md transition hover:bg-white/[0.14]"
          >
            Client report
          </Link>
          <span
            title={c.poc ? `POC: ${c.poc}` : "No POC"}
            className="flex items-center gap-1.5 text-xs"
            style={{ color: palette.secondary }}
          >
            <span
              style={c.poc ? { backgroundColor: palette.accent, color: "#18181b" } : undefined}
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
    </TiltCard>
  );
}
