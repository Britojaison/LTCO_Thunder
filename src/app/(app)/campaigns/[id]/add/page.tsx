import Form from "next/form";
import { SubmitButton } from "@/components/ui/submit-button";
import { ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/auth";
import { getCampaign, campaignInfluencerIds, previousCampaigns, previousCampaignInfluencers } from "@/lib/services/campaigns";
import { searchInfluencers, normalizeHandle, PAGE_SIZE } from "@/lib/services/influencers";
import { filtersFromParams, filtersToQuery, type Filters } from "@/lib/services/filters";
import { workspaceVocab } from "@/lib/services/lists";
import { ServiceError } from "@/lib/services/errors";
import { btnPrimary, btnSecondary, Card, Checkbox, Field, filterSelectCls, inputCls } from "@/components/ui";
import { CampaignPicker } from "./picker";
import { PreviousPicker } from "./previous-picker";
import { brandProducts } from "@/lib/services/deals";
import { listFavouriteInfluencerIds } from "@/lib/services/productivity";
import { dateIN } from "@/lib/format";
import { AddHeader } from "./add-header";
import { SelectChevron } from "../auto-submit-select";

export const metadata = { title: "Add influencers" };

export default function AddInfluencersPage({ params, searchParams }: PageProps<"/campaigns/[id]/add">) {
  return (
    <section className="space-y-4">
      <ThunderLoadingBoundary>
        <Picker params={params} searchParams={searchParams} />
      </ThunderLoadingBoundary>
    </section>
  );
}

/** One page to add influencers: search the databank, or pick a previous campaign in the same
 *  filter bar to list who worked on it (with how they did). Quick add for new people. */
async function Picker({ params, searchParams }: { params: PageProps<"/campaigns/[id]/add">["params"]; searchParams: PageProps<"/campaigns/[id]/add">["searchParams"] }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const { db, workspace, user } = await requireWorkspace();
  const campaign = await getCampaign(db, workspace.id, id).catch((e) => {
    if (e instanceof ServiceError && e.code === "not_found") notFound();
    throw e;
  });
  const here = `/campaigns/${id}/add`;

  // Competitor rule for this campaign's brand is on unless the user turns it off.
  const hideCompetitors = sp.competitors !== "show";
  const favouritesOnly = sp.favourites === "1";
  const base = filtersFromParams(sp);
  const filters: Filters = {
    ...base,
    ...(hideCompetitors ? { competitor_brand_id: campaign.brand_id, competitor_days: base.competitor_days ?? 90 } : { competitor_brand_id: undefined }),
  };
  const page = Math.max(1, Number(sp.page) || 1);
  const [inCampaign, vocab, products, options, favouriteIds] = await Promise.all([
    campaignInfluencerIds(db, workspace.id, id),
    workspaceVocab(db, workspace.id),
    brandProducts(db, workspace.id, campaign.brand_id),
    previousCampaigns(db, workspace.id, id, campaign.brand_id),
    listFavouriteInfluencerIds(db, workspace.id, user.id).catch(() => [] as string[]),
  ]);
  const favouriteSet = new Set(favouriteIds);

  // Previous-campaign mode: ?from=<campaign id> (older links with ?tab=previous pick the latest one).
  const fromParam = typeof sp.from === "string" ? sp.from : sp.tab === "previous" ? options[0]?.id ?? "" : "";
  const source = options.find((o) => o.id === fromParam);
  const q = base.q ? normalizeHandle(base.q) : "";
  const prevRowsAll = source
    ? (await previousCampaignInfluencers(db, workspace.id, source.id)).filter((r) => !q || (r.influencer.handle ?? "").includes(q) || r.influencer.name.toLowerCase().includes(base.q!.toLowerCase()))
    : [];
  const prevRows = favouritesOnly ? prevRowsAll.filter((r) => favouriteSet.has(r.influencer.id)) : prevRowsAll;
  const searchRes = source ? { rows: [], total: 0 } : await searchInfluencers(db, workspace.id, filters, "fit", page);
  const rows = favouritesOnly ? searchRes.rows.filter((r) => favouriteSet.has(r.id)) : searchRes.rows;
  const total = favouritesOnly ? rows.length : searchRes.total;

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const keep = (extra: Record<string, string | undefined>) =>
    `${here}${filtersToQuery({ ...base, competitor_brand_id: undefined }, { competitors: hideCompetitors ? undefined : "show", favourites: favouritesOnly ? "1" : undefined, ...extra })}`;
  const join = (a?: string[]) => (a ?? []).join(", ");
  const label = (o: (typeof options)[number]) => `${o.name}${o.start_date ? ` (${dateIN(o.start_date)})` : ""} · ${o.count}`;
  const same = options.filter((o) => o.sameBrand), other = options.filter((o) => !o.sameBrand);

  return (
    <div className="space-y-6">
      <AddHeader
        campaignId={id}
        campaignName={campaign.name}
        products={products}
        defaultOpen={!source && rows.length === 0 && Boolean(base.q)}
        defaultHandle={!source && rows.length === 0 && base.q ? base.q : ""}
      />

      <Form action={here} className="space-y-4">
        <div className="grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-7">
          <Field label="Import from past campaign">
            <div className="relative">
              <select name="from" defaultValue={source?.id ?? ""} className={`${filterSelectCls} appearance-none pr-9`}>
                <option value="">All creators</option>
                {same.length > 0 && <optgroup label={campaign.brand?.name ?? "This brand"}>{same.map((o) => <option key={o.id} value={o.id}>{label(o)}</option>)}</optgroup>}
                {other.length > 0 && <optgroup label="Other brands">{other.map((o) => <option key={o.id} value={o.id}>{o.brand} · {label(o)}</option>)}</optgroup>}
              </select>
              <SelectChevron />
            </div>
          </Field>
          <Field label="Name or handle"><input name="q" defaultValue={base.q ?? ""} className={inputCls} /></Field>
          <Field label="Niches">
            <input name="niches" defaultValue={join(base.niches)} list="pick-niches" className={inputCls} />
            <datalist id="pick-niches">{vocab.niches.map((n) => <option key={n} value={n} />)}</datalist>
          </Field>
          <Field label="Cities">
            <input name="cities" defaultValue={join(base.cities)} list="pick-cities" className={inputCls} />
            <datalist id="pick-cities">{vocab.cities.map((n) => <option key={n} value={n} />)}</datalist>
          </Field>
          <Field label="Languages"><input name="languages" defaultValue={join(base.languages)} className={inputCls} /></Field>
          <Field label="Min followers"><input name="followers_min" type="number" min={0} defaultValue={base.followers_min ?? ""} className={inputCls} /></Field>
          <Field label="Max followers"><input name="followers_max" type="number" min={0} defaultValue={base.followers_max ?? ""} className={inputCls} /></Field>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-wrap items-end gap-5">
            <div className="w-44">
              <Field label="Max reel rate ₹"><input name="rate_max" type="number" min={0} defaultValue={base.rate_max ?? ""} className={inputCls} /></Field>
            </div>
            <label className="flex cursor-pointer items-center gap-2 pb-2 text-xs text-[#475569]">
              <Checkbox name="competitors" value="show" defaultChecked={!hideCompetitors} />
              Include influencers who promoted {campaign.brand?.name}’s competitors in the last 90 days
            </label>
            <label className="flex cursor-pointer items-center gap-2 pb-2 text-xs text-[#475569]">
              <Checkbox name="favourites" value="1" defaultChecked={favouritesOnly} />
              Favourites only
            </label>
          </div>
          <div className="flex items-center gap-2.5">
            <SubmitButton className={btnPrimary}>Search</SubmitButton>
            <Link href={here} className={btnSecondary}>Clear</Link>
          </div>
        </div>
      </Form>

      {source ? (
        <>
          <p className="text-sm text-[#64748B]">
            {prevRows.length} from <span className="font-medium text-[#18181B]">{source.brand} · {source.name}</span>
            {q && <> matching “{base.q}”</>}. Only name or handle applies here; other filters apply to the databank.
          </p>
          {prevRows.length === 0
            ? <Card><p className="text-sm text-[#64748B]">No influencers match in that campaign.</p></Card>
            : <PreviousPicker key={source.id} campaignId={id} sourceId={source.id} sourceName={source.name} rows={prevRows} inCampaign={[...inCampaign]} />}
        </>
      ) : (
        <>
          <p className="text-sm text-[#64748B]">
            {total.toLocaleString("en-IN")} {total === 1 ? "match" : "matches"}, best fit first. Not in the databank? Use Quick add above.
          </p>
          {rows.length === 0 ? (
            <Card><p className="text-sm text-[#64748B]">No influencers match. Add them with Quick add above, clear a filter, or include competitor promoters.</p></Card>
          ) : (
            <CampaignPicker campaignId={id} rows={rows} inCampaign={[...inCampaign]} />
          )}
          {pages > 1 && (
            <div className="flex items-center justify-between text-sm">
              {page > 1 ? <Link href={keep({ page: String(page - 1) })} className={btnSecondary}>Previous</Link> : <span />}
              <span className="text-[#64748B]">Page {page} of {pages}</span>
              {page < pages ? <Link href={keep({ page: String(page + 1) })} className={btnSecondary}>Next</Link> : <span />}
            </div>
          )}
        </>
      )}
    </div>
  );
}
