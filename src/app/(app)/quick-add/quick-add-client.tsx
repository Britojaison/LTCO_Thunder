"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  inspectQuickAddLinkAction,
  quickAddInfluencerAction,
  quickAddReelAction,
  type QuickAddInspection,
} from "./actions";

type CampaignOption = { id: string; name: string };
type InfluencerOption = { id: string; name: string; handle: string };
type RecentItem = {
  id: string;
  kind: "influencer" | "reel";
  title: string;
  subtitle: string;
  href: string;
};

export function QuickAddClient({
  campaigns,
  influencers,
  recent,
}: {
  campaigns: CampaignOption[];
  influencers: InfluencerOption[];
  recent: RecentItem[];
}) {
  const router = useRouter();
  const [urlInput, setUrlInput] = useState("");
  const [inspection, setInspection] = useState<QuickAddInspection | null>(null);
  const [name, setName] = useState("");
  const [followers, setFollowers] = useState("");
  const [campaignId, setCampaignId] = useState(campaigns[0]?.id ?? "");
  const [influencerId, setInfluencerId] = useState(influencers[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const handleInspect = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    startTransition(async () => {
      const res = await inspectQuickAddLinkAction(urlInput);
      setInspection(res);
      if (res.kind === "invalid") {
        setError(res.error);
      } else if (res.kind === "profile") {
        setName(res.discovered?.name ?? res.handle);
        setFollowers(res.discovered?.followers ? String(res.discovered.followers) : "");
      }
    });
  };

  const handleCreateInfluencer = (e: React.FormEvent) => {
    e.preventDefault();
    if (inspection?.kind !== "profile") return;
    setError(null);
    startTransition(async () => {
      const res = await quickAddInfluencerAction({
        name,
        handle: inspection.handle,
        instagram_url: inspection.canonicalUrl,
        followers,
      });
      if (res.error) {
        setError(res.error);
        return;
      }
      setSuccess(`Added @${inspection.handle} to Influencers.`);
      setUrlInput("");
      setInspection(null);
      router.refresh();
    });
  };

  const handleCreateReel = (e: React.FormEvent) => {
    e.preventDefault();
    if (inspection?.kind !== "reel") return;
    setError(null);
    startTransition(async () => {
      const res = await quickAddReelAction({
        url: inspection.normalizedUrl,
        campaignId,
        influencerId,
      });
      if (res.error) {
        setError(res.error);
        return;
      }
      setSuccess("Reel added to campaign.");
      setUrlInput("");
      setInspection(null);
      router.refresh();
    });
  };

  return (
    <div className="mx-auto w-full max-w-2xl space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[#18181B]">Quick Add</h1>
        <p className="mt-1 text-sm text-[#64748B]">
          Paste an Instagram profile or Reel link to add it directly to your workspace.
        </p>
      </div>

      <form
        onSubmit={handleInspect}
        className="space-y-3 rounded-[20px] border border-[#E4E4E7] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:p-5"
      >
        <label htmlFor="quick-add-url" className="block text-xs font-medium text-[#475569]">
          Instagram profile or Reel link
        </label>
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <input
            id="quick-add-url"
            type="text"
            value={urlInput}
            onChange={(e) => {
              setUrlInput(e.target.value);
              setError(null);
            }}
            placeholder="https://www.instagram.com/reel/... or @username"
            className="min-h-[44px] flex-1 rounded-xl border border-[#D4D4D8] bg-white px-3.5 text-sm text-[#18181B] placeholder:text-[#94A3B8] focus:border-[#FA7929] focus:outline-none"
          />
          <button
            type="submit"
            disabled={pending || !urlInput.trim()}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#FA7929] px-5 text-sm font-medium text-white transition hover:bg-[#EA6817] disabled:opacity-50"
          >
            {pending ? "Checking..." : "Check link"}
          </button>
        </div>
      </form>

      {error && (
        <p role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
          {error}
        </p>
      )}
      {success && (
        <p role="status" className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          {success}
        </p>
      )}

      {inspection?.kind === "profile" && (
        <div className="rounded-[20px] border border-[#E4E4E7] bg-white p-4 sm:p-5">
          {inspection.existing ? (
            <div className="space-y-3">
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                @{inspection.existing.handle} ({inspection.existing.name}) is already in your workspace.
              </div>
              <Link
                href={`/influencers/${inspection.existing.id}`}
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#18181B] px-4 text-sm font-medium text-white"
              >
                View influencer profile
              </Link>
            </div>
          ) : (
            <form onSubmit={handleCreateInfluencer} className="space-y-3.5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-[#18181B]">
                  Add @{inspection.handle}
                </span>
                <span className="rounded-full bg-[#FFF7ED] px-2.5 py-0.5 text-[11px] font-medium text-[#C2410C]">
                  Profile link
                </span>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#64748B]">Name</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-[#D4D4D8] px-3 text-sm text-[#18181B] focus:border-[#FA7929] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#64748B]">Followers</label>
                  <input
                    type="number"
                    min={0}
                    value={followers}
                    onChange={(e) => setFollowers(e.target.value)}
                    placeholder="Optional"
                    className="min-h-[44px] w-full rounded-xl border border-[#D4D4D8] px-3 text-sm text-[#18181B] focus:border-[#FA7929] focus:outline-none"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={pending}
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-[#FA7929] px-5 text-sm font-medium text-white transition hover:bg-[#EA6817] disabled:opacity-50"
              >
                {pending ? "Saving..." : "Add Influencer"}
              </button>
            </form>
          )}
        </div>
      )}

      {inspection?.kind === "reel" && (
        <div className="rounded-[20px] border border-[#E4E4E7] bg-white p-4 sm:p-5">
          <form onSubmit={handleCreateReel} className="space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-sm font-semibold text-[#18181B]">
                Attach Reel ({inspection.shortcode})
              </span>
              <span className="shrink-0 rounded-full bg-[#FFF7ED] px-2.5 py-0.5 text-[11px] font-medium text-[#C2410C]">
                Reel link
              </span>
            </div>

            {inspection.duplicates.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                This Reel already exists in{" "}
                {inspection.duplicates
                  .map((d) => d.campaignName || "a campaign")
                  .join(", ")}
                . Duplicate Reels within the same campaign are blocked.
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#64748B]">Campaign</label>
                <select
                  value={campaignId}
                  onChange={(e) => setCampaignId(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-[#D4D4D8] bg-white px-3 text-sm text-[#18181B] focus:border-[#FA7929] focus:outline-none"
                >
                  {campaigns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#64748B]">Influencer</label>
                <select
                  value={influencerId}
                  onChange={(e) => setInfluencerId(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-[#D4D4D8] bg-white px-3 text-sm text-[#18181B] focus:border-[#FA7929] focus:outline-none"
                >
                  {influencers.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name} (@{i.handle})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <button
              type="submit"
              disabled={pending || !campaignId || !influencerId}
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-[#FA7929] px-5 text-sm font-medium text-white transition hover:bg-[#EA6817] disabled:opacity-50"
            >
              {pending ? "Adding..." : "Add Reel to Campaign"}
            </button>
          </form>
        </div>
      )}

      <section className="rounded-[20px] border border-[#E4E4E7] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:p-5">
        <h2 className="text-sm font-semibold text-[#18181B]">Recent Additions</h2>
        {recent.length === 0 ? (
          <p className="mt-2 text-xs text-[#64748B]">No recent influencers or Reels yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-[#F4F4F5]">
            {recent.map((item) => (
              <li key={`${item.kind}-${item.id}`}>
                <Link
                  href={item.href}
                  className="flex min-h-[48px] items-center justify-between gap-3 py-2.5 transition hover:text-[#FA7929]"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-[#18181B]">{item.title}</div>
                    <div className="truncate text-xs text-[#64748B]">{item.subtitle}</div>
                  </div>
                  <span className="shrink-0 rounded-full bg-[#F4F4F5] px-2.5 py-0.5 text-[11px] font-medium text-[#475569]">
                    {item.kind === "influencer" ? "Influencer" : "Reel"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
