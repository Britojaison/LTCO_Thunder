import { SubmitButton } from "@/components/ui/submit-button";
import { ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/auth";
import { getInfluencer, influencerHistory, loadCreatorCardImages } from "@/lib/services/influencers";
import { getInfluencerAudienceView } from "@/lib/services/audience-insights";
import { listWorkspaceReels } from "@/lib/services/reels";
import { ServiceError } from "@/lib/services/errors";
import { Badge, btnSecondary, Card, FitScore } from "@/components/ui";
import { CopyButton } from "@/components/ui/copy-button";
import { cap, compact, dateIN, inr, pct } from "@/lib/format";
import { listFavouriteInfluencerIds, recordRecentView } from "@/lib/services/productivity";
import { FavouriteButton } from "../favourite-button";
import { removePromoAction } from "../actions";
import { AddPromoForm, BlacklistControl, DeleteControl, DirectoryImageCardBody } from "./profile-actions";
import { AudienceInsightsTab } from "./audience-insights-tab";
import { InfluencerReelsView } from "./influencer-reels-view";
import { MobileInfluencerProfile } from "./mobile-influencer-profile";
import { RefreshProfileButton } from "@/components/instagram";
import { SetReminderButton } from "@/components/reminders/set-reminder-button";
import { uniqueMediaUrls } from "@/lib/reel-links";
import "../directory.css";

export const metadata = { title: "Influencer" };

export default function InfluencerPage({ params, searchParams }: PageProps<"/influencers/[id]">) {
  return (
    <ThunderLoadingBoundary>
      <Profile params={params} searchParams={searchParams} />
    </ThunderLoadingBoundary>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 border-b border-[#E4E4E7] py-2.5 text-sm last:border-0">
      <span className="text-[#71717A]">{label}</span>
      <span className="text-right text-[#18181B]">{children || "–"}</span>
    </div>
  );
}

const one = <T,>(v: T | T[] | null | undefined): T | undefined => (Array.isArray(v) ? v[0] : v ?? undefined);

async function Profile({
  params,
  searchParams,
}: {
  params: PageProps<"/influencers/[id]">["params"];
  searchParams: PageProps<"/influencers/[id]">["searchParams"];
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const activeTab =
    sp.tab === "reels" ? "reels" : sp.tab === "audience" ? "audience" : "profile";
  const { db, workspace, user } = await requireWorkspace();
  const inf = await getInfluencer(db, workspace.id, id).catch((e) => {
    if (e instanceof ServiceError && e.code === "not_found") notFound();
    throw e;
  });
  if (!inf.deleted_at) {
    void recordRecentView(db, workspace.id, user.id, "influencer", id).catch(() => undefined);
  }
  const deleted = Boolean(inf.deleted_at);
  const hasImageFields = !deleted && "portrait_path" in inf;
  const [history, images, reelsData, audienceView, favouriteIds] = await Promise.all([
    influencerHistory(db, workspace.id, id),
    hasImageFields ? loadCreatorCardImages(db, workspace.id, [id]).then((result) => result[id], () => undefined) : undefined,
    listWorkspaceReels(db, workspace.id, { influencerId: id }).catch(() => ({ reels: [], brands: [], campaigns: [], influencers: [] })),
    getInfluencerAudienceView(db, workspace.id, id),
    listFavouriteInfluencerIds(db, workspace.id, user.id).catch(() => [] as string[]),
  ]);
  const isFavourited = favouriteIds.includes(id);
  const ratings = [inf.rating_reliability, inf.rating_quality, inf.rating_ease];
  const samplePosts = uniqueMediaUrls((inf.sample_posts as string[] | null) ?? []);

  return (
    <section className="space-y-4">
      <Link href="/influencers" className="hidden text-sm text-[#71717A] hover:underline md:inline-block">← Influencers</Link>

      {deleted && <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">This profile is deleted. Restore it within 30 days to keep it.</p>}
      {inf.is_blacklisted && (
        <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">Blacklisted{inf.blacklist_reason ? `: ${inf.blacklist_reason}` : ""}</p>
      )}

      {/* Mobile Profile (< 768px) */}
      <MobileInfluencerProfile
        id={id}
        inf={{
          name: inf.name,
          handle: inf.handle,
          profile_url: inf.profile_url,
          niche_tags: inf.niche_tags as string[],
          fit_base_score: inf.fit_base_score,
          is_blacklisted: inf.is_blacklisted,
          blacklist_reason: inf.blacklist_reason,
          followers: inf.followers,
          avg_reel_views: inf.avg_reel_views,
          engagement_rate: inf.engagement_rate,
          followers_updated_at: inf.followers_updated_at,
          updated_at: inf.updated_at,
          rate_reel: inf.rate_reel,
          rate_story: inf.rate_story,
          rate_carousel: inf.rate_carousel,
          rate_collab: inf.rate_collab,
          rate_stats: inf.rate_stats,
          open_to_barter: inf.open_to_barter,
          gst_registered: inf.gst_registered,
          city: inf.city,
          state: inf.state,
          phone: inf.phone,
          whatsapp: inf.whatsapp,
          email: inf.email,
          manager_contact: inf.manager_contact,
          languages: inf.languages as string[],
          content_styles: inf.content_styles as string[],
          formats: inf.formats as string[],
          on_camera: inf.on_camera,
          gender: inf.gender,
          age_group: inf.age_group,
          rating_reliability: inf.rating_reliability,
          rating_quality: inf.rating_quality,
          rating_ease: inf.rating_ease,
          negotiation_notes: inf.negotiation_notes,
        }}
        images={images}
        isFavourited={isFavourited}
        deleted={deleted}
        initialTab={activeTab}
        reels={reelsData.reels}
        audienceView={audienceView}
        history={history}
        samplePosts={samplePosts}
      />

      {/* Desktop Profile (768px+, unchanged) */}
      <div className="hidden space-y-4 md:block">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold">{inf.name}</h1>
            {!deleted && <FavouriteButton influencerId={id} initialFavourited={isFavourited} />}
          </div>
          {inf.handle ? (
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
              <a href={inf.profile_url} target="_blank" rel="noreferrer" className="text-sm text-zinc-600 hover:underline">@{inf.handle} ↗</a>
              <CopyButton value={`@${inf.handle}`} label="Copy username" />
              <CopyButton value={inf.profile_url} label="Copy profile URL" />
            </div>
          ) : (
            <span className="text-sm text-[#71717A]">Instagram handle pending</span>
          )}
          <div className="mt-2 flex flex-wrap gap-1">
            {(inf.niche_tags as string[]).map((t) => <Badge key={t}>{cap(t)}</Badge>)}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-[#71717A]">Base fit</span>
          <FitScore score={inf.fit_base_score !== null ? Math.round(Number(inf.fit_base_score)) : null} />
          {!deleted && (
            <SetReminderButton
              prefill={{
                influencerId: id,
                defaultTitle: `Contact ${inf.name}`,
                defaultPreset: "in_2_days",
              }}
            />
          )}
          {!deleted && <Link href={`/influencers/${id}/edit`} className={btnSecondary}>Edit</Link>}
          {!deleted && <BlacklistControl id={id} blacklisted={inf.is_blacklisted} />}
          <DeleteControl id={id} deleted={deleted} />
        </div>
      </div>

      {/* Sub-Navigation Tabs (Profile | Reels) */}
      <nav aria-label="Influencer sections" className="flex flex-wrap items-center gap-6 border-b border-[#E4E4E7]">
        <Link
          href={`/influencers/${id}`}
          aria-current={activeTab === "profile" ? "page" : undefined}
          className={`-mb-px inline-flex items-center gap-1.5 border-b-2 pb-1.5 pt-2 text-sm transition ${
            activeTab === "profile"
              ? "border-zinc-100 font-normal text-[#18181B]"
              : "border-transparent text-[#71717A] hover:text-[#18181B]"
          }`}
        >
          Profile
        </Link>
        <Link
          href={`/influencers/${id}?tab=reels`}
          aria-current={activeTab === "reels" ? "page" : undefined}
          className={`-mb-px inline-flex items-center gap-1.5 border-b-2 pb-1.5 pt-2 text-sm transition ${
            activeTab === "reels"
              ? "border-zinc-100 font-normal text-[#18181B]"
              : "border-transparent text-[#71717A] hover:text-[#18181B]"
          }`}
        >
          <span>Reels</span>
          <span className="rounded-full bg-[#F4F4F5] px-1.5 py-0.5 text-[11px] leading-none tabular-nums text-[#3F3F46]">
            {reelsData.reels.length}
          </span>
        </Link>
        <Link
          href={`/influencers/${id}?tab=audience`}
          aria-current={activeTab === "audience" ? "page" : undefined}
          className={`-mb-px inline-flex items-center gap-1.5 border-b-2 pb-1.5 pt-2 text-sm transition ${
            activeTab === "audience"
              ? "border-zinc-100 font-normal text-[#18181B]"
              : "border-transparent text-[#71717A] hover:text-[#18181B]"
          }`}
        >
          Audience Insights
        </Link>
      </nav>

      {activeTab === "reels" ? (
        <InfluencerReelsView reels={reelsData.reels} />
      ) : activeTab === "audience" ? (
        <AudienceInsightsTab
          initialView={audienceView}
          influencerName={inf.name}
          influencerHandle={inf.handle}
          readOnly={deleted}
        />
      ) : (
        <>
          {/* Top Hero Grid: Portrait (4 cols) + Audience & Rates (8 cols) */}
      <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
        {hasImageFields && (
          <Card title="Directory image" className="flex flex-col lg:col-span-4">
            <DirectoryImageCardBody
              id={id}
              name={inf.name}
              handle={inf.handle}
              hasPortrait={Boolean(inf.portrait_path)}
              images={images}
            />
          </Card>
        )}

        <div className={`flex flex-col gap-5 ${hasImageFields ? "lg:col-span-8" : "lg:col-span-12"}`}>
          <Card
            title="Audience"
            actions={!deleted ? <RefreshProfileButton id={id} /> : undefined}
          >
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-[#E4E4E7] bg-[#F8F9FB] px-3.5 py-3">
                <div className="text-xs text-[#71717A]">Followers</div>
                <div className="mt-1 text-lg font-semibold tabular-nums text-[#18181B]">{compact(inf.followers)}</div>
              </div>
              <div className="rounded-xl border border-[#E4E4E7] bg-[#F8F9FB] px-3.5 py-3">
                <div className="text-xs text-[#71717A]">Avg reel views</div>
                <div className="mt-1 text-lg font-semibold tabular-nums text-[#18181B]">{compact(inf.avg_reel_views)}</div>
              </div>
              <div className="rounded-xl border border-[#E4E4E7] bg-[#F8F9FB] px-3.5 py-3">
                <div className="text-xs text-[#71717A]">Engagement rate</div>
                <div className="mt-1 text-lg font-semibold tabular-nums text-[#18181B]">{pct(inf.engagement_rate)}</div>
              </div>
              <div className="rounded-xl border border-[#E4E4E7] bg-[#F8F9FB] px-3.5 py-3">
                <div className="text-xs text-[#71717A]">Followers updated</div>
                <div className="mt-1 text-sm font-medium text-[#18181B]">{dateIN(inf.followers_updated_at ?? inf.updated_at)}</div>
              </div>
            </div>
          </Card>

          <Card title="Rates (latest paid)" className="flex-1">
            <div className="grid grid-cols-1 gap-x-8 sm:grid-cols-2">
              <div>
                {(["reel", "story", "carousel", "collab"] as const).map((f) => {
                  const st = (inf.rate_stats ?? {})[f] as { latest: number; on: string; deals: number } | undefined;
                  const v = inf[`rate_${f}` as const];
                  return (
                    <Row key={f} label={f === "collab" ? "Collab post" : cap(f)}>
                      {st ? (
                        <>{inr(st.latest)} <span className="text-xs text-[#71717A]">paid {dateIN(st.on)}</span></>
                      ) : v !== null ? (
                        <>{inr(v)} <span className="text-xs text-[#71717A]">quoted</span></>
                      ) : "–"}
                    </Row>
                  );
                })}
              </div>
              <div>
                <Row label="Last payout">
                  {inf.rate_stats?.all ? (
                    <>{inr(inf.rate_stats.all.latest_payout)} <span className="text-xs text-[#71717A]">{dateIN(inf.rate_stats.all.on)} · {inf.rate_stats.all.deals} deal{inf.rate_stats.all.deals > 1 ? "s" : ""}</span></>
                  ) : "–"}
                </Row>
                <Row label="Open to barter">{inf.open_to_barter ? "Yes" : "No"}</Row>
                <Row label="GST registered">{inf.gst_registered === null ? "Unknown" : inf.gst_registered ? "Yes" : "No"}</Row>
              </div>
            </div>
          </Card>
        </div>
      </div>

      {/* Row 2: Balanced 3-Column Details */}
      <div className="grid grid-cols-1 items-stretch gap-5 md:grid-cols-3">
        <Card title="Contact">
          <Row label="Location">{[inf.city, inf.state].filter(Boolean).join(", ")}</Row>
          <Row label="Phone">{inf.phone}</Row>
          <Row label="WhatsApp">{inf.whatsapp}</Row>
          <Row label="Email">{inf.email}</Row>
          <Row label="Manager">{inf.manager_contact}</Row>
          <Row label="Languages">{(inf.languages as string[]).map(cap).join(", ")}</Row>
        </Card>
        <Card title="Content">
          <Row label="Styles">{(inf.content_styles as string[]).map(cap).join(", ")}</Row>
          <Row label="Formats">{(inf.formats as string[]).map(cap).join(", ")}</Row>
          <Row label="On camera">{inf.on_camera === null ? "–" : inf.on_camera ? "Yes" : "No"}</Row>
          <Row label="Gender / age">{[cap(inf.gender), inf.age_group].filter(Boolean).join(" · ")}</Row>
          {samplePosts.length > 0 && (
            <ul className="mt-2.5 space-y-1 text-xs">
              {samplePosts.map((u) => (
                <li key={u}><a href={u} target="_blank" rel="noreferrer" className="break-all text-[#71717A] hover:text-[#18181B] hover:underline">{u}</a></li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Team ratings (internal)">
          <Row label="Reliability">{ratings[0] ? `${ratings[0]} / 5` : ""}</Row>
          <Row label="Content quality">{ratings[1] ? `${ratings[1]} / 5` : ""}</Row>
          <Row label="Ease of working">{ratings[2] ? `${ratings[2]} / 5` : ""}</Row>
          {inf.negotiation_notes && <p className="mt-2.5 whitespace-pre-line text-sm text-[#3F3F46]">{inf.negotiation_notes}</p>}
        </Card>
      </div>

      {/* Row 3: Rate History + Campaign History side-by-side */}
      <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
        <Card title="Rate history" className="lg:col-span-4">
          {history.rates.length === 0 ? <p className="text-sm text-[#71717A]">Filled automatically from agreed deals.</p> : (
            history.rates.map((r) => <Row key={r.id} label={`${cap(r.format)} · ${dateIN(r.effective_date)}`}>{inr(r.amount)}</Row>)
          )}
        </Card>

        <Card title="Campaign history" className="lg:col-span-8">
          {history.deals.length === 0 ? <p className="text-sm text-[#71717A]">Not in any campaign yet.</p> : (
            <table className="w-full text-sm">
              <thead className="border-b border-[#E4E4E7] text-left text-xs text-[#71717A]">
                <tr><th className="py-2">Campaign</th><th>Stage</th><th>Posting date</th><th className="text-right">Payout</th></tr>
              </thead>
              <tbody>
                {history.deals.map((d) => {
                  const c = one(d.campaign as unknown as { id: string; name: string; brand: { name: string } | { name: string }[] });
                  return (
                    <tr key={d.id} className="border-t border-[#E4E4E7] first:border-t-0">
                      <td className="py-2.5 text-[#18181B]">{one(c?.brand)?.name ? `${one(c?.brand)?.name} · ` : ""}{c?.name}</td>
                      <td className="text-[#3F3F46]">{one(d.stage as unknown as { name: string })?.name ?? "–"}</td>
                      <td className="text-[#71717A]">{dateIN(d.posting_date)}</td>
                      <td className="text-right tabular-nums text-[#18181B]">{inr(d.payout)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>
      </div>

      <Card title="Competitor brands promoted">
        {history.promos.length === 0 && <p className="text-sm text-[#71717A]">None recorded. These feed the “no competitor promotion” search filter.</p>}
        <ul className="space-y-1">
          {history.promos.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-2 text-sm">
              <span>
                {p.brand_name} · {dateIN(p.promoted_on)}
                {p.post_url && <> · <a href={p.post_url} target="_blank" rel="noreferrer" className="text-[#71717A] hover:underline">post ↗</a></>}
              </span>
              <form action={removePromoAction}>
                <input type="hidden" name="id" value={p.id} />
                <SubmitButton className="text-xs text-[#71717A] hover:text-red-600">Remove</SubmitButton>
              </form>
            </li>
          ))}
        </ul>
        {!deleted && <AddPromoForm influencerId={id} />}
      </Card>
        </>
      )}
      </div>
    </section>
  );
}
