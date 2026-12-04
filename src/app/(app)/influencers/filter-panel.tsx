import Form from "next/form";
import { SubmitButton } from "@/components/ui/submit-button";
import { CriteriaDisclosure } from "@/components/ui/criteria-disclosure";
import { filtersToQuery, withoutKeys, type Filters } from "@/lib/services/filters";
import { compactInputCls, Field, filterSelectCls } from "@/components/ui";
import Link from "next/link";
import { CheckboxFilter } from "./checkbox-filter";

type Vocab = { niches: string[]; cities: string[]; languages: string[]; brands: { id: string; name: string }[] };

/** Plain GET form: filters live in the URL, so every search is shareable and bookmarkable. */
export function FilterPanel({ filters: f, vocab, sort, view }: { filters: Filters; vocab: Vocab; sort: string; view?: string }) {
  const join = (a?: string[]) => (a ?? []).join(", ");
  const activeCriteriaCount = [
    Boolean(f.languages?.length),
    Boolean(f.gender),
    f.followers_min !== undefined || f.followers_max !== undefined,
    f.worked_before !== undefined,
    Boolean(f.competitor_brand_id),
  ].filter(Boolean).length;
  const preserved = withoutKeys(f, ["niches", "cities", "states", "languages", "gender", "followers_min", "followers_max",
    "worked_before", "competitor_brand_id", "competitor_days", "include_blacklisted"]);
  return (
    <Form action="/influencers" className="creator-filter-form space-y-3.5">
      {Array.from(new URLSearchParams(filtersToQuery(preserved, { sort, view })), ([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <Field label="Niches">
        <input name="niches" defaultValue={join(f.niches)} placeholder="Comma separated" list="niche-list" className={compactInputCls} />
        <datalist id="niche-list">{vocab.niches.map((n) => <option key={n} value={n} />)}</datalist>
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Cities">
          <input name="cities" defaultValue={join(f.cities)} placeholder="e.g. Delhi" list="city-list" className={compactInputCls} />
          <datalist id="city-list">{vocab.cities.map((n) => <option key={n} value={n} />)}</datalist>
        </Field>
        <Field label="States">
          <input name="states" defaultValue={join(f.states)} placeholder="e.g. NCR" className={compactInputCls} />
        </Field>
      </div>
      <CriteriaDisclosure title="Creator criteria" count={activeCriteriaCount || undefined} countLabel={`${activeCriteriaCount} active criteria`}>
        <CheckboxFilter key={`languages:${join(f.languages)}`} label="Languages" name="languages" options={vocab.languages} defaultSelected={f.languages} />
        <Field label="Creator gender">
          <select name="gender" defaultValue={f.gender ?? ""} className={filterSelectCls}>
            <option value="">Any</option>
            <option value="female">Female</option>
            <option value="male">Male</option>
            <option value="other">Other</option>
            <option value="mixed">Mixed (couple / group)</option>
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Followers min"><input name="followers_min" type="number" min={0} defaultValue={f.followers_min ?? ""} className={compactInputCls} /></Field>
          <Field label="Followers max"><input name="followers_max" type="number" min={0} defaultValue={f.followers_max ?? ""} className={compactInputCls} /></Field>
        </div>
        <Field label="Worked with us before">
          <select name="worked_before" defaultValue={f.worked_before === undefined ? "" : String(f.worked_before)} className={filterSelectCls}>
            <option value="">Any</option><option value="true">Yes</option><option value="false">No, new to us</option>
          </select>
        </Field>
        <div className="grid grid-cols-3 gap-2">
          <div className="col-span-2">
            <Field label="No competitor promotion for">
              <select name="competitor_brand_id" defaultValue={f.competitor_brand_id ?? ""} className={compactInputCls}>
                <option value="">No rule</option>
                {vocab.brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </Field>
          </div>
          <Field label="In last days"><input name="competitor_days" type="number" min={1} defaultValue={f.competitor_days ?? 90} className={compactInputCls} /></Field>
        </div>
      </CriteriaDisclosure>
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" name="include_blacklisted" value="true" defaultChecked={f.include_blacklisted} /> Include blacklisted
      </label>
      <div className="grid grid-cols-2 items-stretch gap-2">
        <SubmitButton className="creator-control creator-primary">Apply filters</SubmitButton>
        <Link href={`/influencers${filtersToQuery({}, { view })}`} className="creator-control">Clear</Link>
      </div>
    </Form>
  );
}
