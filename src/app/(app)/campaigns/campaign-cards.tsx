import Link from "next/link";
import type { listCampaigns, PipelineMix } from "@/lib/services/campaigns";
import { isCampaignAwaitingClosure, StatusBadge } from "./status-badge";
import { dateIN, inr } from "@/lib/format";

type Row = Awaited<ReturnType<typeof listCampaigns>>[number];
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

function MixBar({ m }: { m: PipelineMix }) {
  if (!m.total) return <p className="campaigns-pipeline-empty">No influencers yet</p>;
  const segments = [
    { count: m.working, className: "campaigns-mix-working", label: "in progress" },
    { count: m.confirmed, className: "campaigns-mix-confirmed", label: "confirmed" },
    { count: m.done, className: "campaigns-mix-done", label: "done" },
    { count: m.dropped, className: "campaigns-mix-dropped", label: "dropped" },
  ].filter((segment) => segment.count > 0);
  const active = m.total - m.dropped;

  return (
    <div className="campaigns-pipeline-mix">
      <div className="campaigns-pipeline-bar" role="img" aria-label={`${m.working} in progress, ${m.confirmed} confirmed, ${m.done} done, ${m.dropped} dropped`}>
        {segments.map((segment) => <span key={segment.label} className={segment.className} style={{ width: `${(segment.count / m.total) * 100}%` }} />)}
      </div>
      <p className="campaigns-pipeline-caption">
        <strong>{active} influencer{active === 1 ? "" : "s"}</strong>
        {segments.map((segment) => <span key={segment.label}><i className={segment.className} />{segment.count} {segment.label}</span>)}
      </p>
    </div>
  );
}

export function CampaignCard({ c, mix, due, logo, today }: {
  c: Row; mix: PipelineMix; due: number; logo?: string; today: string;
}) {
  const tl = c.end_date && c.end_date < today
    ? timeline(c.start_date, c.end_date, today)
    : c.status === "live" || c.status === "planning" ? timeline(c.start_date, c.end_date, today) : null;
  const ended = isCampaignAwaitingClosure(c.status, c.end_date, today);
  const f = c.fin;
  const clientBudget = inr(f.cost_to_client);
  const allMissing = f.influencer_count > 0 && f.missing_payout === f.influencer_count;
  const paidCount = f.influencer_count - f.missing_payout;
  const payoutSummary = f.influencer_count === 0 ? "No deals yet"
    : f.missing_payout === 0 ? "Entered"
      : allMissing ? "Missing"
        : `${paidCount} of ${f.influencer_count} entered`;
  const dateRange = c.start_date
    ? `${dateIN(c.start_date)} – ${c.end_date ? dateIN(c.end_date) : "Open ended"}`
    : c.end_date ? `Through ${dateIN(c.end_date)}` : "Dates not set";

  return (
    <article className="campaign-card group relative flex h-full min-w-0 flex-col justify-between">
      <div className="campaign-card-main">
        <div className="campaign-card-content">
          <div className="campaign-card-title-row">
            <h3 className="campaign-no-photo-title">
              <Link href={`/campaigns/${c.id}`}>{c.name}</Link>
            </h3>
            <div className="campaign-card-title-badges">
              <StatusBadge status={c.status} ended={ended} className="campaign-card-status-badge" />
              {due > 0 && <span className="campaign-due-pill">{due} snapshots due</span>}
            </div>
          </div>

          <div className="campaign-card-heading">
            {logo
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={logo} alt="" className="campaign-brand-badge object-contain" />
              : <span className="campaign-brand-badge campaign-brand-monogram">{initials(c.brand)}</span>}
            <p className="campaign-brand-name truncate">
              <span className="font-semibold text-slate-900">{c.brand}</span> &middot; {dateRange}
            </p>
          </div>

          <div className="campaign-card-progress-slot">
            {(tl || mix.total > 0) && (
              <div className="campaign-card-progress">
                {tl && <>
                  <div className="campaign-date-line"><span>{tl.text}</span></div>
                  <div className="campaign-timeline-track"><span className={ended ? "campaign-timeline-ended" : ""} style={{ width: `${tl.pct}%` }} /></div>
                </>}
                <MixBar m={mix} />
              </div>
            )}
          </div>

          <p className="campaign-card-influencer-summary">
            <strong>{f.influencer_count} influencers</strong> &middot; {mix.confirmed} confirmed{mix.done > 0 && <> &middot; {mix.done} done</>}
          </p>

          <dl className="campaign-card-detail-list">
            <div><dt>Client cost</dt><dd>{clientBudget}</dd></div>
            <div><dt>Confirmed</dt><dd>{mix.confirmed}</dd></div>
            <div><dt>Payout Status</dt><dd><span className={`campaign-payout-pill${f.missing_payout > 0 ? " campaign-payout-attention" : ""}`}>{payoutSummary}</span></dd></div>
            <div><dt>Profit</dt><dd className={f.profit < 0 ? "campaign-profit-negative" : ""}><span>{f.influencer_count === 0 ? "\u2014" : inr(f.profit)}</span>{f.profit_pct !== null && <span className="campaign-profit-percent-pill">{f.profit_pct}%</span>}</dd></div>
          </dl>
        </div>
      </div>

      <footer className="campaign-card-footer">
        <div className="campaign-card-footer-actions">
          <span title={c.poc ? `POC: ${c.poc}` : "No POC"} className={`campaign-poc-chip${c.poc ? "" : " campaign-poc-chip-empty"}`}>
            <span>{c.poc ? initials(c.poc) : "?"}</span>
            <span className="campaign-poc-name">{c.poc ?? "No POC"}</span>
          </span>
          <Link href={`/campaigns/${c.id}/report`} className="campaign-report-pill">Client report <span aria-hidden="true">&rarr;</span></Link>
        </div>
        <Link href={`/campaigns/${c.id}`} className="campaign-view-pill">View campaign <span aria-hidden="true">&rarr;</span></Link>
      </footer>
    </article>
  );
}
