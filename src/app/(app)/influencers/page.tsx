import { Suspense, type ReactNode } from "react";
import Form from "next/form";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SubmitButton } from "@/components/ui/submit-button";
import { StagePending, ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import { requireWorkspace } from "@/lib/auth";
import { filterChips, filtersFromParams, filtersToQuery, withoutKeys, SORTS } from "@/lib/services/filters";
import { searchInfluencers, countPending, loadCreatorCardImages, PAGE_SIZE } from "@/lib/services/influencers";
import { workspaceVocab } from "@/lib/services/lists";
import { listSavedSearches } from "@/lib/services/saved-searches";
import { listOpenCampaigns } from "@/lib/services/campaigns";
import { briefSearchEnabled } from "@/lib/services/brief-search";
import { BriefSearchForm } from "./brief-search-form";
import { FilterPanel } from "./filter-panel";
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
  const brief = typeof sp.brief === "string" ? sp.brief.slice(0, 300) : undefined;
  const results = await searchInfluencers(db, workspace.id, filters, sort, page);

  if (!results.rows.length && page > 1) {
    redirect(`/influencers${filtersToQuery(filters, { sort, brief, view: view === "list" ? view : undefined })}`);
  }

  return (
    <Suspense fallback={<StagePending value={80} label="Loading directory..." />}>
      <SearchView auth={auth} filters={filters} sort={sort} page={page} view={view} brief={brief} results={results} />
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
  auth, filters, sort, page, view, brief, results: { rows, total },
}: {
  auth: Awaited<ReturnType<typeof requireWorkspace>>;
  filters: ReturnType<typeof filtersFromParams>;
  sort: Sort;
  page: number;
  view: View;
  brief: string | undefined;
  results: Awaited<ReturnType<typeof searchInfluencers>>;
}) {
  const { db, workspace } = auth;
  const [vocab, saved, campaigns, pending, images] = await Promise.all([
    workspaceVocab(db, workspace.id),
    listSavedSearches(db, workspace.id).catch(() => []),
    listOpenCampaigns(db, workspace.id).catch(() => []),
    countPending(db, workspace.id).catch(() => 0),
    view === "grid" ? loadCreatorCardImages(db, workspace.id, rows.map((row) => row.id)).catch(() => ({})) : {},
  ]);

  const viewParam = view === "list" ? view : undefined;
  const brandName = vocab.brands.find((b) => b.id === filters.competitor_brand_id)?.name;
  const chips = filterChips(filters, brandName);
  const query = filtersToQuery(filters);
  const link = (extra: Record<string, string | undefined> = {}) =>
    `/influencers${filtersToQuery(filters, { sort, view: viewParam, brief, ...extra })}`;
  const clearLink = `/influencers${filtersToQuery({}, { view: viewParam })}`;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="creator-directory-content">
      <div className="creator-heading">
        <h1 className="creator-display">Influencers</h1>
        <div className="creator-heading-actions">
          <Link href="/influencers/pending" className="creator-control">
            Review queue{pending ? <span className="creator-count">{pending}</span> : null}
          </Link>
          <Link href="/influencers/new" className="creator-control creator-primary">
            <span aria-hidden="true" className="text-xl leading-none">+</span> Add influencer
          </Link>
        </div>
      </div>

      <div className="creator-toolbar" key={link()}>
        <Form action="/influencers" role="search" aria-label="Search influencers" className="creator-search">
          {Array.from(new URLSearchParams(filtersToQuery(withoutKeys(filters, ["q"]), { sort, view: viewParam })), ([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          <input type="search" name="q" aria-label="Name or Instagram handle" placeholder="Search name or @handle" defaultValue={filters.q} maxLength={100} />
          <button type="submit" aria-label="Search">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
              <circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 4.5 4.5" />
            </svg>
          </button>
        </Form>
        <ToolPanel label={<>Filters{chips.some((chip) => chip.key !== "q") && <span className="creator-count">{chips.filter((chip) => chip.key !== "q").length}</span>}</>}>
          <FilterPanel filters={filters} vocab={vocab} sort={sort} view={viewParam} />
        </ToolPanel>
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

      <div className="creator-results-header">
        <p>{total.toLocaleString("en-IN")} {total === 1 ? "match" : "matches"}</p>
        <nav aria-label="Results view" className="creator-view-controls">
          <Link href={link({ view: undefined, page: page > 1 ? String(page) : undefined })} className="creator-control"
            aria-current={view === "grid" ? "true" : undefined}>Grid</Link>
          <Link href={link({ view: "list", page: page > 1 ? String(page) : undefined })} className="creator-control"
            aria-current={view === "list" ? "true" : undefined}>List</Link>
        </nav>
      </div>

      {rows.length === 0 ? (
        <div className="creator-empty">
          <h2>{chips.length ? "No influencers match these filters" : "No influencers yet"}</h2>
          <Link href={chips.length ? clearLink : "/influencers/new"} className="creator-control creator-primary">
            {chips.length ? "Clear filters" : "Add your first influencer"}
          </Link>
        </div>
      ) : (
        <ResultsTable key={filtersToQuery(filters, { sort, page: String(page) })} rows={rows} campaigns={campaigns}
          rateFormat={filters.rate_format ?? "reel"} view={view} images={images} />
      )}

      {pages > 1 && (
        <nav aria-label="Influencer results pages" className="creator-pagination">
          <span>Page {page} of {pages}</span>
          {page > 1 && <Link href={link({ page: String(page - 1) })} className="creator-control">Previous</Link>}
          {page < pages && <Link href={link({ page: String(page + 1) })} className="creator-control creator-primary">Next <span aria-hidden="true">→</span></Link>}
        </nav>
      )}
    </div>
  );
}
