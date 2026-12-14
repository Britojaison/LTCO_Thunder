import Link from "next/link";
import type { listDueSnapshots } from "@/lib/services/posts";
import { RimGlassOverlays, rimGlassSurfaceStyle, type RimPalette } from "./rim-glass";

type Row = Awaited<ReturnType<typeof listDueSnapshots>>[number];

// Charcoal palette (#2B2A28 / #F1EEE8 / #AEA9A0 / #C9B79A) styled with rim-lit dark glass.
const CHARCOAL: RimPalette = {
  deep: "#121110",
  mid: "#2B2A28",
  main: "#F1EEE8",
  secondary: "#AEA9A0",
  accent: "#C9B79A",
  glow: "#C9B79A",
  rim: "#EFE6D5",
};

/** Snapshots to collect: overdue first. Each row opens the deal where the numbers are entered. */
export function DueSnapshots({ rows, showCampaign = true, title = "Snapshots due", actions }: { rows: Row[]; showCampaign?: boolean; title?: string; actions?: React.ReactNode }) {
  return (
    <section
      style={rimGlassSurfaceStyle(CHARCOAL)}
      className="relative overflow-hidden rounded-[22px] p-6"
    >
      <RimGlassOverlays palette={CHARCOAL} />
      <div className="relative z-10">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold" style={{ color: CHARCOAL.main }}>
            {title} ({rows.length})
          </h2>
          {actions}
        </div>
        {rows.length === 0 ? (
          <p className="text-sm" style={{ color: CHARCOAL.secondary }}>All caught up.</p>
        ) : (
          <ul className="divide-y divide-[#AEA9A0]/15">
            {rows.slice(0, 50).map((r) => {
              const late = r.late;
              const days = r.overdueDays;
              return (
                <li key={`${r.post_id}-${r.snapshot_point}`} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <span className="min-w-0">
                    <span
                      className="inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs"
                      style={
                        late
                          ? { backgroundColor: "rgba(201, 183, 154, 0.16)", borderColor: "rgba(201, 183, 154, 0.35)", color: CHARCOAL.main }
                          : { backgroundColor: "rgba(251, 191, 36, 0.14)", borderColor: "rgba(251, 191, 36, 0.3)", color: "#FDE68A" }
                      }
                    >
                      {r.snapshot_point}
                    </span>
                    <Link
                      href={`/campaigns/${r.campaign_id}/deals/${r.deal_id}`}
                      style={{ color: CHARCOAL.main }}
                      className="ml-[10px] font-medium transition-opacity hover:opacity-80"
                    >
                      {r.influencer?.name ?? "Influencer"}
                    </Link>
                    <span style={{ color: CHARCOAL.secondary }}>
                      {" "}· {r.format}{showCampaign && r.campaign ? ` · ${r.campaign}` : ""}
                    </span>
                  </span>
                  <span
                    className="rounded-full border px-2.5 py-1 text-xs font-medium"
                    style={
                      late
                        ? { backgroundColor: "rgba(201, 183, 154, 0.16)", borderColor: "rgba(201, 183, 154, 0.3)", color: CHARCOAL.accent }
                        : { backgroundColor: "rgba(251, 191, 36, 0.14)", borderColor: "rgba(251, 191, 36, 0.25)", color: "#FDE68A" }
                    }
                  >
                    {late ? (days > 0 ? `${days} day${days > 1 ? "s" : ""} overdue` : "due today") : "due within a day"}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
