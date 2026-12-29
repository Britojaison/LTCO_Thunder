import { Card } from "@/components/ui";
import type { Post, Snapshot } from "@/lib/services/posts";
import { latestSnapshot } from "@/lib/services/posts";
import { METRIC_KEYS, METRIC_LABELS, derive, getMetricDisplayAvailability, sumMetrics } from "@/lib/services/metrics";
import { cap, compact, dateIN } from "@/lib/format";
import { AddPostForm } from "./add-post-form";
import { RefreshPostsButton } from "@/components/instagram";
import { DeletePostButton } from "./snapshot-form";
import { EditPostUrlForm } from "./edit-post-url-form";
import { EditThumbnailForm } from "./thumbnail-fields";
import { ReelThumbnail } from "@/components/report/reel-thumbnail";
import { instagramPostLink, uniqueImages, uniqueMedia } from "@/lib/reel-links";

const n = (v: number | null | undefined) => (v === null || v === undefined ? "–" : compact(v));

export function PostsSection({ dealId, posts, clientPrice, payout, shotUrls, creatorHandle, creatorName, requiredReels = 0 }: {
  dealId: string; posts: Post[]; clientPrice: number | null; payout: number | null; shotUrls: Record<string, string>;
  creatorHandle?: string; creatorName?: string; requiredReels?: number;
}) {
  const latest = posts.map(latestSnapshot).filter(Boolean) as Snapshot[];
  const total = sumMetrics(latest);
  const forClient = derive(total, clientPrice);
  const internal = derive(total, payout);
  const uniqueReels = uniqueMedia(
    posts.filter((p) => p.format === "reel" || Boolean(instagramPostLink(p.url)?.permalink.includes("/reel/"))),
    (post) => post.url,
    (post) => post.id,
  );
  const reelCountLabel =
    requiredReels > 0
      ? `${uniqueReels.length} of ${requiredReels} Reels published`
      : `${uniqueReels.length} Reel${uniqueReels.length === 1 ? "" : "s"} published`;
  const covers = uniqueImages(uniqueMedia(posts, (post) => post.url, (post) => post.id),
    (post) => (post.thumbnail_path ? shotUrls[post.thumbnail_path] : undefined) ?? post.thumbnailUrl);

  return (
    <Card
      title={`Posts and metrics (${posts.length})`}
      actions={<span className="text-xs font-medium text-[#64748B]">{reelCountLabel}</span>}
    >
      {latest.length > 0 && (
        <div className="mb-4 rounded-lg bg-zinc-50 p-3">
          <p className="mb-2 text-xs font-medium text-zinc-600">This influencer, latest numbers across all posts</p>
          <dl className="grid grid-cols-3 gap-2 text-sm sm:grid-cols-6">
            {(["views", "likes", "comments", "shares", "saves", "reach"] as const).map((k) => (
              <div key={k}><dt className="text-[11px] text-zinc-500">{METRIC_LABELS[k]}</dt><dd className="font-semibold tabular-nums">{n(total[k])}</dd></div>
            ))}
          </dl>
          <dl className="mt-2 grid grid-cols-2 gap-2 border-t border-zinc-200 pt-2 text-sm sm:grid-cols-4">
            <div><dt className="text-[11px] text-zinc-500">Engagement rate</dt><dd className="font-semibold">{forClient.engagementRate === null ? "–" : `${forClient.engagementRate}%`}<span className="text-[11px] font-normal text-[#64748B]"> of {forClient.erBase}</span></dd></div>
            <div><dt className="text-[11px] text-zinc-500">Cost per view (client)</dt><dd className="font-semibold">{forClient.costPerView === null ? "–" : `₹${forClient.costPerView}`}</dd></div>
            <div><dt className="text-[11px] text-zinc-500">Cost per engagement (client)</dt><dd className="font-semibold">{forClient.costPerEngagement === null ? "–" : `₹${forClient.costPerEngagement}`}</dd></div>
            <div><dt className="text-[11px] text-zinc-500">Cost per view (our payout)</dt><dd className="font-semibold">{internal.costPerView === null ? "–" : `₹${internal.costPerView}`}</dd></div>
          </dl>
        </div>
      )}

      <div className="space-y-4">
        {posts.map((p) => {
          const postLatest = latestSnapshot(p);
          const postDerived = postLatest ? derive(postLatest, null) : null;
          const shots = [...uniqueImages(p.snapshots.flatMap((s) => s.screenshot_paths ?? []), (path) => shotUrls[path]).values()];
          const reel = p.format === "reel" || instagramPostLink(p.url)?.permalink.includes("/reel/");
          return (
            <article key={p.id} id={`post-${p.id}`} className="rounded-lg border border-zinc-200 p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="min-w-0">
                  <a href={p.url} target="_blank" rel="noreferrer" className="break-all text-sm font-medium text-blue-700 hover:underline">{p.url.replace(/^https?:\/\/(www\.)?/, "")}</a>
                  <p className="text-xs text-zinc-500">{cap(p.format)} · {p.posted_at ? `posted ${dateIN(p.posted_at)}` : "posting date not set"}</p>
                </div>
                <div className="flex items-center gap-3">
                  <EditPostUrlForm postId={p.id} currentUrl={p.url} />
                  <DeletePostButton postId={p.id} />
                </div>
              </div>
              {reel && (
                <div className="mb-3 flex flex-wrap items-start gap-4">
                  <ReelThumbnail src={covers.get(p)} creator={creatorName ?? ""} handle={creatorHandle ?? ""} className="w-16" />
                  <div className="min-w-0 flex-1">
                    <EditThumbnailForm postId={p.id} url={p.url} creatorHandle={creatorHandle} thumbnailUrl={p.thumbnailUrl}
                      hasThumbnail={Boolean(p.thumbnail_path || p.thumbnailUrl)} />
                  </div>
                </div>
              )}
              {postLatest ? (
                <dl className="mt-3 grid grid-cols-3 gap-2 rounded-lg bg-[#F8F9FB] p-2.5 text-xs sm:grid-cols-4 lg:grid-cols-8">
                  {METRIC_KEYS.map((k) => {
                    const avail = getMetricDisplayAvailability(k, postLatest, { hasSnapshot: true });
                    return (
                      <div key={k} title={avail.label}>
                        <dt className="text-[11px] text-[#64748B]">{METRIC_LABELS[k]}</dt>
                        <dd className="font-semibold tabular-nums text-[#18181B]">
                          {avail.state === "hidden" ? "Hidden" : n(postLatest[k])}
                        </dd>
                      </div>
                    );
                  })}
                  <div title={postDerived?.isPartialEr ? "Partial: calculated without missing/hidden likes" : undefined}>
                    <dt className="text-[11px] text-[#64748B]">Engagement rate</dt>
                    <dd className="font-semibold tabular-nums text-[#18181B]">
                      {postDerived?.engagementRate !== null && postDerived?.engagementRate !== undefined ? (
                        <>
                          {postDerived.engagementRate}%
                          {postDerived.isPartialEr && <span className="ml-0.5 text-[10px] text-amber-700">*</span>}
                        </>
                      ) : (
                        "–"
                      )}
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="mt-2 inline-flex items-center rounded-full border border-[#E4E4E7] bg-[#F8F9FB] px-2.5 py-0.5 text-[11px] font-medium text-[#64748B]">
                  Sync pending
                </p>
              )}
              {shots.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {shots.map((url) => (
                    <a key={url} href={url} target="_blank" rel="noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={url} alt="Insights screenshot" className="h-16 w-16 rounded border border-zinc-200 object-cover" />
                    </a>
                  ))}
                </div>
              )}
            </article>
          );
        })}
      </div>

      <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
        <AddPostForm dealId={dealId} startOpen={posts.length === 0} creatorHandle={creatorHandle} />
        {posts.length > 0 && <RefreshPostsButton dealId={dealId} />}
      </div>
    </Card>
  );
}
