import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SubmitButton } from "@/components/ui/submit-button";
import { StagePending, ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import { requireWorkspace } from "@/lib/auth";
import { cap } from "@/lib/format";
import { extractInstagramSearchHandle } from "@/lib/reel-links";
import {
  filterChips,
  filtersFromParams,
  filtersToQuery,
  parseCreatorSearchQuery,
  parseFollowerRange,
  withoutKeys,
  SORTS,
} from "@/lib/services/filters";
import { searchInfluencers, countPending, findByHandle, loadCreatorCardImages, PAGE_SIZE } from "@/lib/services/influencers";
import { instagramEnabled, lookupProfile } from "@/lib/services/instagram";
import { workspaceVocab } from "@/lib/services/lists";
import { listSavedSearches } from "@/lib/services/saved-searches";
import { listOpenCampaigns } from "@/lib/services/campaigns";
import { briefSearchEnabled } from "@/lib/services/brief-search";
import { listFavouriteInfluencerIds } from "@/lib/services/productivity";
import { BriefSearchForm } from "./brief-search-form";
import {
  BulkDeleteIconButton,
  BulkInstagramRefreshBanner,
  BulkInstagramRefreshButton,
  ClearSelectionButton,
  InfluencersDirectoryProvider,
  SelectModeButton,
} from "./bulk-instagram-refresh";
import { CreatorSearchBar } from "./creator-search-bar";
import { ExternalCategoryCreators } from "./external-category-creators";
import { FilterPanel } from "./filter-panel";
import { InstagramDiscoveryCard } from "./instagram-discovery-card";
import { MobileFilterSheet } from "./mobile-filter-sheet";
import { ResultsTable } from "./results-table";
import { SaveSearchForm } from "./save-search-form";
import { deleteSavedSearchAction } from "./actions";
import "./directory.css";

export const metadata = { title: "Influencers" };

export default function InfluencersPage({ searchParams }: PageProps<"/influencers">) {
  return (
    <section className="influencer-directory">
      <ThunderLoadingBoundary message="Checking workspace...">
        <SearchViewGate searchParams={searchParams} />
      </ThunderLoadingBoundary>
    </section>
  );
}

const SORT_LABELS = { fit: "Best fit", followers: "Followers", er: "Engagement", rate: "Lowest rate", recent: "Recently added" } as const;
type Sort = keyof typeof SORT_LABELS;
type View = "list" | "grid";

async function SearchViewGate({ searchParams }: { searchParams: PageProps<"/influencers">["searchParams"] }) {
  const [sp, auth] = await Promise.all([searchParams, requireWorkspace()]);
  return (
    <Suspense fallback={<StagePending value={45} label="Loading influencers..." />}>
      <SearchPrimary sp={sp} auth={auth} />
    </Suspense>
  );
}

async function SearchPrimary({
  sp,
  auth,
}: {
  sp: Awaited<PageProps<"/influencers">["searchParams"]>;
  auth: Awaited<ReturnType<typeof requireWorkspace>>;
}) {
  const { db, workspace } = auth;
  const filters = filtersFromParams(sp);
  const sort: Sort = SORTS.find((option) => option === sp.sort) ?? "fit";
  const requestedPage = typeof sp.page === "string" ? Number(sp.page) : 1;
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 && (requestedPage - 1) * PAGE_SIZE <= 2_147_483_647
    ? requestedPage : 1;
  const view: View = sp.view === "list" ? "list" : "grid";
  const favouritesOnly = sp.favourites === "1";
  const brief = typeof sp.brief === "string" ? sp.brief.slice(0, 300) : undefined;
  const vocab = await workspaceVocab(db, workspace.id);
  const boxFollowers = parseFollowerRange(filters.followers);
  const parsedQuery = parseCreatorSearchQuery(filters.q, vocab.niches, vocab.cities);
  const effectiveMinFollowers = filters.followers_min ?? boxFollowers.min ?? parsedQuery.followersMin;
  const effectiveMaxFollowers = filters.followers_max ?? boxFollowers.max ?? parsedQuery.followersMax;
  const effectiveRegion = filters.region?.trim() || parsedQuery.region;

  const baseLocalFilters = withoutKeys(filters, ["region", "followers"]);
  if (effectiveMinFollowers !== undefined) baseLocalFilters.followers_min = effectiveMinFollowers;
  if (effectiveMaxFollowers !== undefined) baseLocalFilters.followers_max = effectiveMaxFollowers;

  const cleanRegion = effectiveRegion?.toLowerCase();
  const isBroadRegion = !cleanRegion || ["india", "indian", "global", "worldwide", "all", "usa", "uk"].includes(cleanRegion);
  if (cleanRegion && !isBroadRegion && !baseLocalFilters.cities?.length) {
    baseLocalFilters.cities = [cleanRegion];
  }

  let results: Awaited<ReturnType<typeof searchInfluencers>>;
  if (parsedQuery.isStructured && page === 1) {
    const structuredFilters = withoutKeys(baseLocalFilters, ["q"]);
    if (parsedQuery.matchedNiches.length && !structuredFilters.niches?.length) {
      structuredFilters.niches = parsedQuery.matchedNiches;
    }
    const [directResults, structuredResults, topicResults] = await Promise.all([
      searchInfluencers(db, workspace.id, baseLocalFilters, sort, page),
      structuredFilters.niches?.length || structuredFilters.followers_min !== undefined || structuredFilters.followers_max !== undefined || structuredFilters.cities?.length
        ? searchInfluencers(db, workspace.id, structuredFilters, sort, 1)
        : null,
      parsedQuery.topic && parsedQuery.topic !== filters.q?.trim().toLowerCase()
        ? searchInfluencers(db, workspace.id, { ...baseLocalFilters, q: parsedQuery.topic }, sort, 1)
        : null,
    ]);
    const merged = [...directResults.rows];
    const seen = new Set(merged.map((row) => row.id));
    for (const extra of [structuredResults, topicResults]) {
      if (!extra) continue;
      for (const row of extra.rows) {
        if (!seen.has(row.id)) {
          seen.add(row.id);
          merged.push(row);
        }
      }
    }
    const sliced = merged.slice(0, PAGE_SIZE);
    results = {
      rows: sliced,
      total: merged.length < PAGE_SIZE
        ? merged.length
        : Math.max(directResults.total, structuredResults?.total ?? 0, topicResults?.total ?? 0, merged.length),
    };
  } else {
    results = await searchInfluencers(db, workspace.id, baseLocalFilters, sort, page);
  }

  const discoveryTopic = filters.niches?.length === 1 ? filters.niches[0] : parsedQuery.isStructured ? parsedQuery.topic : undefined;
  const discovery = discoveryTopic
    ? { niche: discoveryTopic, region: effectiveRegion, minFollowers: effectiveMinFollowers, maxFollowers: effectiveMaxFollowers }
    : null;

  if (!results.rows.length && page > 1) {
    redirect(`/influencers${filtersToQuery(filters, { sort, brief, view: view === "list" ? view : undefined })}`);
  }

  return (
    <Suspense fallback={<StagePending value={80} label="Loading directory..." />}>
      <SearchView auth={auth} filters={filters} effectiveFilters={baseLocalFilters} sort={sort} page={page} view={view} favouritesOnly={favouritesOnly} brief={brief} results={results} vocab={vocab} discovery={discovery} />
    </Suspense>
  );
}

function ToolPanel({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <details className="creator-tool" name="creator-directory-tools">
      <summary className="creator-control">{label}</summary>
      <div className="creator-tool-content">{children}</div>
    </details>
  );
}

async function SearchView({
  auth, filters, effectiveFilters, sort, page, view, favouritesOnly, brief, results: { rows, total }, vocab, discovery,
}: {
  auth: Awaited<ReturnType<typeof requireWorkspace>>;
  filters: ReturnType<typeof filtersFromParams>;
  effectiveFilters: ReturnType<typeof filtersFromParams>;
  sort: Sort;
  page: number;
  view: View;
  favouritesOnly: boolean;
  brief: string | undefined;
  results: Awaited<ReturnType<typeof searchInfluencers>>;
  vocab: Awaited<ReturnType<typeof workspaceVocab>>;
  discovery: { niche: string; region?: string; minFollowers?: number; maxFollowers?: number } | null;
}) {
  const { db, workspace, user } = auth;
  const igEnabled = instagramEnabled();
  const igQuery = igEnabled ? extractInstagramSearchHandle(filters.q) : null;
  const shouldLookupIg = Boolean(igQuery && (igQuery.explicit || rows.length === 0) && !rows.some((r) => r.handle === igQuery.handle));

  const [saved, campaigns, pending, favouriteIds, images, igMatch] = await Promise.all([
    listSavedSearches(db, workspace.id).catch(() => []),
    listOpenCampaigns(db, workspace.id).catch(() => []),
    countPending(db, workspace.id).catch(() => 0),
    listFavouriteInfluencerIds(db, workspace.id, user.id).catch(() => [] as string[]),
    view === "grid" ? loadCreatorCardImages(db, workspace.id, rows.map((row) => row.id)).catch(() => ({})) : {},
    shouldLookupIg && igQuery
      ? findByHandle(db, workspace.id, igQuery.handle)
        .then((existing) => (existing ? null : lookupProfile(igQuery.handle, [])))
        .catch(() => null)
      : null,
  ]);
  const favouriteSet = new Set(favouriteIds);
  const displayRows = favouritesOnly ? rows.filter((r) => favouriteSet.has(r.id)) : rows;

  const viewParam = view === "list" ? view : undefined;
  const favParam = favouritesOnly ? "1" : undefined;
  const brandName = vocab.brands.find((b) => b.id === filters.competitor_brand_id)?.name;
  const chips = filterChips(filters, brandName);
  const query = filtersToQuery(filters);
  const link = (extra: Record<string, string | undefined> = {}) =>
    `/influencers${filtersToQuery(filters, { sort, view: viewParam, favourites: favParam, brief, ...extra })}`;
  const clearLink = `/influencers${filtersToQuery({}, { view: viewParam })}`;
  const pages = Math.max(1, Math.ceil((favouritesOnly ? displayRows.length : total) / PAGE_SIZE));

  return (
    <InfluencersDirectoryProvider>
      <div className="creator-directory-content">
        {/* Mobile Header & Search Toolbar */}
        <div className="space-y-3 md:hidden">
          <div className="flex items-center justify-between gap-3">
            <h1 className="text-[22px] font-semibold leading-tight tracking-tight text-[#18181B]">
              Influencers
            </h1>
            <Link
              href="/influencers/new"
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-full bg-[#FB923C] px-4 text-sm font-medium text-white transition hover:bg-[#F97316] active:scale-[0.98]"
            >
              + Add
            </Link>
          </div>

          <div className="flex items-center gap-2" key={`mob-${link()}`}>
            <form action="/influencers" method="get" className="min-w-0 flex-1">
              {Array.from(new URLSearchParams(filtersToQuery(withoutKeys(filters, ["q"]), { sort, view: viewParam, favourites: favParam }))).map(([k, v]) => (
                <input key={`${k}-${v}`} type="hidden" name={k} value={v} />
              ))}
              <div className="flex min-h-[44px] items-center gap-2 rounded-xl border border-[#E5E7EB] bg-white px-3 focus-within:border-[#FB923C]">
                <svg
                  className="h-4 w-4 shrink-0 text-[#64748B]"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="8" />
                  <path d="m21 21-4.3-4.3" />
                </svg>
                <input
                  type="search"
                  name="q"
                  defaultValue={filters.q ?? ""}
                  placeholder="Search name, @handle, city..."
                  aria-label="Search influencers"
                  className="h-full min-w-0 flex-1 bg-transparent text-sm text-[#18181B] placeholder:text-[#94A3B8] focus:outline-none"
                />
              </div>
            </form>

            <MobileFilterSheet iconOnly activeCount={chips.filter((chip) => chip.key !== "q").length}>
              <FilterPanel filters={filters} vocab={vocab} sort={sort} view={viewParam} />
            </MobileFilterSheet>

            <Link
              href={link({ favourites: favouritesOnly ? undefined : "1", page: undefined })}
              aria-pressed={favouritesOnly}
              aria-label={favouritesOnly ? "Show all influencers" : "Show favourite influencers"}
              className={`inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl border transition ${
                favouritesOnly
                  ? "border-[#FB923C] bg-[#FFF0E3] text-[#FB923C]"
                  : "border-[#E5E7EB] bg-white text-[#475569]"
              }`}
            >
              <svg
                className="h-4 w-4"
                viewBox="0 0 24 24"
                fill={favouritesOnly ? "currentColor" : "none"}
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
              </svg>
            </Link>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SelectModeButton />
            <ClearSelectionButton />
            <BulkDeleteIconButton />
            <Link
              href="/influencers/finder"
              className="inline-flex min-h-[36px] items-center rounded-xl border border-[#E5E7EB] bg-white px-3 text-xs font-medium text-[#475569]"
            >
              Smart Finder
            </Link>
          </div>
        </div>

        {/* Desktop Header & Toolbar */}
        <div className="creator-heading !hidden md:!flex">
          <h1 className="creator-display">Influencers</h1>
          <div className="creator-heading-actions">
            <Link href="/influencers/new" className="creator-control creator-primary">
              Add influencer <span aria-hidden="true" className="text-lg leading-none">+</span>
            </Link>
            <Link href="/influencers/finder" className="creator-control">
              Smart Finder
            </Link>
            <Link href="/influencers/pending" className="creator-control">
              Review queue{pending ? <span className="creator-count">{pending}</span> : null}
            </Link>
            <BulkInstagramRefreshButton filters={effectiveFilters} />
            <SelectModeButton />
          </div>
        </div>

      <div className="creator-toolbar !hidden md:!flex flex-wrap items-center justify-between gap-2.5" key={link()}>
        <CreatorSearchBar
          defaultQuery={filters.q}
          hiddenParams={Array.from(new URLSearchParams(filtersToQuery(withoutKeys(filters, ["q"]), { sort, view: viewParam })))}
          igEnabled={igEnabled}
        />
        <div className="flex flex-wrap items-center gap-2.5">
          <ClearSelectionButton />
          <BulkDeleteIconButton />
          <Link
            href={link({ favourites: favouritesOnly ? undefined : "1", page: undefined })}
            aria-pressed={favouritesOnly}
            className={`creator-control inline-flex items-center gap-1.5 ${
              favouritesOnly ? "!border-[#FB923C] !bg-[#FFF0E3] !text-[#C2410C]" : ""
            }`}
          >
            <svg
              className="h-3.5 w-3.5"
              viewBox="0 0 24 24"
              fill={favouritesOnly ? "currentColor" : "none"}
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
            </svg>
            <span>Favourites</span>
          </Link>
          <MobileFilterSheet activeCount={chips.filter((chip) => chip.key !== "q").length}>
            <FilterPanel filters={filters} vocab={vocab} sort={sort} view={viewParam} />
          </MobileFilterSheet>
          <div className="hidden md:block">
            <ToolPanel label={<>Filters{chips.some((chip) => chip.key !== "q") && <span className="creator-count">{chips.filter((chip) => chip.key !== "q").length}</span>}</>}>
              <FilterPanel filters={filters} vocab={vocab} sort={sort} view={viewParam} />
            </ToolPanel>
          </div>
          <ToolPanel label="Saved searches">
            {saved.length === 0 && <p className="mb-3 text-sm text-stone-600">No saved searches yet.</p>}
            <ul className="mb-3 space-y-1">
              {saved.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-2 border-b border-stone-200 text-sm last:border-0">
                  <Link href={`/influencers${filtersToQuery(item.filters, { view: viewParam })}`} className="min-w-0 py-2 font-semibold hover:underline">{item.name}</Link>
                  <form action={deleteSavedSearchAction}>
                    <input type="hidden" name="id" value={item.id} />
                    <SubmitButton className="min-h-9 px-2 text-sm text-stone-700 hover:text-red-700" aria-label={`Delete ${item.name}`}>×</SubmitButton>
                  </form>
                </li>
              ))}
            </ul>
            {query && <SaveSearchForm query={query.slice(1)} />}
          </ToolPanel>
          <ToolPanel label={<><span className="sr-only">Sort by </span>{SORT_LABELS[sort]}</>}>
            <ul className="space-y-1">
              {SORTS.map((option) => (
                <li key={option}>
                  <Link href={link({ sort: option })} aria-current={option === sort ? "true" : undefined}
                    className="creator-sort-option">{SORT_LABELS[option]}</Link>
                </li>
              ))}
            </ul>
          </ToolPanel>
          <ToolPanel label="Search by brief">
            <BriefSearchForm initial={brief} enabled={briefSearchEnabled()} view={viewParam} />
          </ToolPanel>
        </div>
      </div>

      {chips.length > 0 && (
        <div className="creator-active-filters" aria-label="Active filters">
          {chips.map((chip) => (
            <Link key={chip.key} href={`/influencers${filtersToQuery(withoutKeys(filters, chip.remove), { sort, view: viewParam })}`}
              className="creator-chip" aria-label={`Remove filter: ${chip.label}`}>
              {chip.label} <span aria-hidden="true">×</span>
            </Link>
          ))}
          <Link href={clearLink} className="creator-text-link">Clear all</Link>
        </div>
      )}

      {igMatch && <InstagramDiscoveryCard profile={igMatch} />}

      <BulkInstagramRefreshBanner />

      {displayRows.length === 0 ? (
        <div className="creator-empty">
          <h2>{favouritesOnly ? "No favourite influencers match" : chips.length ? "No influencers match these filters" : "No influencers yet"}</h2>
          {filters.niches?.length ? (
            <p className="text-xs text-[#64748B]">
              No influencers are tagged with {filters.niches.map(cap).join(", ")} yet. Open an influencer profile → Edit to add niche tags{igEnabled ? ", or search an exact @handle to add from Instagram." : "."}
            </p>
          ) : igEnabled && filters.q && !igMatch ? (
            <p className="text-xs text-[#64748B]">
              {igQuery
                ? `Couldn't find @${igQuery.handle} as a public Instagram Creator or Business account.`
                : "No local profiles match yet (tag creators under Edit → Niche tags to find them by category, or search an exact @handle to add from Instagram)."}
            </p>
          ) : null}
          <Link href={chips.length ? clearLink : "/influencers/new"} className="creator-control creator-primary">
            {chips.length ? "Clear filters" : "Add your first influencer"}
          </Link>
        </div>
      ) : (
        <ResultsTable key={filtersToQuery(filters, { sort, page: String(page), favourites: favParam })} rows={displayRows} campaigns={campaigns}
          rateFormat={filters.rate_format ?? "reel"} view={view} images={images} favouriteIds={favouriteIds} />
      )}

      {discovery && (
        <ExternalCategoryCreators
          key={`${discovery.niche}:${discovery.region ?? ""}:${discovery.minFollowers ?? ""}:${discovery.maxFollowers ?? ""}`}
          {...discovery}
        />
      )}

      {pages > 1 && (
        <nav aria-label="Influencer results pages" className="creator-pagination">
          <span>Page {page} of {pages}</span>
          {page > 1 && <Link href={link({ page: String(page - 1) })} className="creator-control">Previous</Link>}
          {page < pages && <Link href={link({ page: String(page + 1) })} className="creator-control creator-primary">Next <span aria-hidden="true">→</span></Link>}
        </nav>
      )}
      </div>
    </InfluencersDirectoryProvider>
  );
}
