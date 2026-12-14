import "server-only";
import { extractInstagramSearchHandle } from "@/lib/reel-links";
import { instagramEnabled, lookupProfile, type ProfileLookup } from "./instagram";

export type DiscoveryCandidate = {
  handle: string;
  name: string | null;
  sourceText?: string;
  regionScore?: number;
  countryMatched?: boolean;
  cityMatched?: boolean;
  nicheMatched?: boolean;
};

export type DiscoveredCreator = {
  handle: string;
  name: string | null;
  bio: string | null;
  followers: number | null;
  engagement_rate: number | null;
  avg_reel_views: number | null;
  instagram_cover_url?: string;
};

export type DiscoverySource = "apify" | "serper" | "wikimedia";

const USER_AGENT = "LTCO-Thunder/1.0 (influencer-discovery)";
const CANDIDATE_TTL_MS = 30 * 60 * 1000;
const PROFILE_TTL_MS = 15 * 60 * 1000;
const INDIA_QID = "Q668";
const HUMAN_QID = "Q5";

const INDIAN_REGION_WORDS = new Set([
  "india", "indian", "chennai", "madras", "coimbatore", "bangalore", "bengaluru", "mumbai", "bombay",
  "delhi", "ncr", "new delhi", "hyderabad", "kolkata", "calcutta", "pune", "kochi", "cochin",
  "ahmedabad", "jaipur", "surat", "lucknow", "chandigarh", "indore", "tamil nadu", "kerala",
  "karnataka", "maharashtra", "telangana", "gujarat", "rajasthan", "punjab",
  "andhra pradesh", "uttar pradesh", "madhya pradesh", "west bengal",
]);

const REGION_ALIASES: Record<string, string[]> = {
  bengaluru: ["bengaluru", "bangalore"],
  bangalore: ["bangalore", "bengaluru"],
  mumbai: ["mumbai", "bombay"],
  chennai: ["chennai", "madras"],
  kolkata: ["kolkata", "calcutta"],
  kochi: ["kochi", "cochin"],
  delhi: ["delhi", "new delhi", "ncr"],
};

const CREATOR_OCCUPATION_QIDS: Record<string, Set<string>> = {
  gaming: new Set(["Q4379701", "Q20058759"]), // esports gamer, Twitch streamer
  food: new Set(["Q3499072", "Q156839"]), // chef, cook
  fashion: new Set(["Q3501317", "Q4610556"]), // fashion designer, model
  beauty: new Set(["Q935666"]), // makeup artist
  comedy: new Set(["Q245068"]), // comedian
  tech: new Set(["Q82594", "Q183888"]), // computer scientist, software developer
  fitness: new Set(["Q2066131"]), // athlete
  finance: new Set(["Q188094"]), // economist
  education: new Set(["Q37226", "Q1622272"]), // teacher, university teacher
};

const NICHE_PATTERNS: Record<string, RegExp> = {
  gaming: /\b(gam(e|er|ers|ing)|esports?|e-sports?|streamer|streaming|twitch|bgmi|pubg|valorant|free\s*fire|minecraft|fortnite|cs2|csgo|dota|chess|playstation|xbox)\b/i,
  food: /\b(food|foodie|recipe|recipes|chef|cook|cooking|culinary|baker|baking|cafe|restaurant|eats?|biryani|kitchen|cuisine)\b/i,
  fashion: /\b(fashion|style|stylist|outfit|outfits|ootd|apparel|clothing|designer|model|runway|couture|menswear|womenswear)\b/i,
  beauty: /\b(beauty|makeup|skincare|cosmetics?|mua|glam|haircare)\b/i,
  tech: /\b(tech|technology|gadget|gadgets|unbox|unboxing|software|coding|developer|programming|hardware|smartphone|laptop|ai)\b/i,
  fitness: /\b(fitness|gym|workout|workouts|yoga|athlete|bodybuilding|health|nutrition|marathon|coach|calisthenics)\b/i,
  travel: /\b(travel|travell?er|wanderlust|backpacking|aviation|trips?|tourism|explorer|nomad|expedition)\b/i,
  comedy: /\b(comedy|comedian|stand-?up|comic|skits?|memes?|humour|humor|parody|satire)\b/i,
  finance: /\b(finance|fintech|investing|stocks?|mutual\s*funds?|crypto|trading|trader|wealth|tax)\b/i,
  education: /\b(educat(ion|or)|teacher|professor|tutor|study|physics|math|science|upsc|jee|neet)\b/i,
  lifestyle: /\b(lifestyle|vlog|vlogger|grwm|fashion|beauty|travel|decor)\b/i,
  parenting: /\b(mom|mama|motherhood|dad|father|parent(ing)?|family|toddler|baby)\b/i,
};

const NICHE_SEARCH_QUERIES: Record<string, string> = {
  gaming: "gaming YouTuber OR esports player OR BGMI",
  food: "food YouTuber OR food vlogger OR celebrity chef",
  fashion: "fashion YouTuber OR fashion blogger OR stylist",
  beauty: "beauty YouTuber OR makeup artist",
  tech: "tech YouTuber OR technology reviewer",
  fitness: "fitness YouTuber OR fitness influencer",
  travel: "travel vlogger OR travel YouTuber",
  comedy: "comedy YouTuber OR stand-up comedian",
  finance: "personal finance YouTuber OR investing",
  education: "educational YouTuber OR science YouTuber",
  lifestyle: "lifestyle vlogger OR lifestyle YouTuber",
  parenting: "parenting vlogger OR family YouTuber",
};

const candidateCache = new Map<string, { expiresAt: number; source: DiscoverySource; candidates: DiscoveryCandidate[] }>();
const profileCache = new Map<string, { expiresAt: number; profile: ProfileLookup | null }>();

export function normalizeRegionFilter(raw?: string | null): string | undefined {
  const clean = raw?.trim().toLowerCase();
  if (!clean || clean === "global" || clean === "worldwide" || clean === "all" || clean === "any") return undefined;
  return clean === "indian" ? "india" : clean;
}

function sanitizeHandle(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().replace(/^@/, "").toLowerCase();
  return /^[a-z0-9._]{2,30}$/.test(trimmed) ? trimmed : null;
}

function regionTerms(region?: string): string[] {
  if (!region) return [];
  return REGION_ALIASES[region] ?? [region];
}

function nicheRegexFor(niche: string): RegExp {
  const key = niche.trim().toLowerCase();
  if (NICHE_PATTERNS[key]) return NICHE_PATTERNS[key];
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}`, "i");
}

function dedupeCandidates(items: DiscoveryCandidate[]): DiscoveryCandidate[] {
  const byHandle = new Map<string, DiscoveryCandidate>();
  for (const item of items) {
    const prev = byHandle.get(item.handle);
    if (!prev || (item.regionScore ?? 0) > (prev.regionScore ?? 0)) {
      byHandle.set(item.handle, item);
    }
  }
  return [...byHandle.values()];
}

async function discoverViaApify(niche: string, token: string, region?: string): Promise<DiscoveryCandidate[]> {
  const search = region ? `${region} ${niche}` : niche;
  const url = `https://api.apify.com/v2/acts/apify~instagram-search-scraper/run-sync-get-dataset-items?token=${encodeURIComponent(token)}&timeout=20`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ search, searchType: "user", searchLimit: 18 }),
    cache: "no-store",
    signal: AbortSignal.timeout(22000),
  });
  if (!res.ok) return [];
  const rows = (await res.json().catch(() => [])) as Array<{ username?: string; fullName?: string; biography?: string }>;
  return dedupeCandidates(
    rows.flatMap((row) => {
      const handle = sanitizeHandle(row.username);
      return handle ? [{ handle, name: row.fullName?.trim() || null, sourceText: row.biography ?? "" }] : [];
    }),
  );
}

async function discoverViaSerper(niche: string, apiKey: string, region?: string): Promise<DiscoveryCandidate[]> {
  const q = region
    ? `site:instagram.com "${niche}" "${region}" (creator OR influencer)`
    : `site:instagram.com "${niche}" (creator OR influencer)`;
  const isIndia = region ? INDIAN_REGION_WORDS.has(region) : false;
  const res = await fetch("https://google.serper.dev/search", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-API-KEY": apiKey },
    body: JSON.stringify({ q, num: 20, ...(isIndia ? { gl: "in" } : {}) }),
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) return [];
  const data = (await res.json().catch(() => ({}))) as {
    organic?: Array<{ link?: string; title?: string; snippet?: string }>;
  };
  const candidates: DiscoveryCandidate[] = [];
  for (const item of data.organic ?? []) {
    const parsed = extractInstagramSearchHandle(item.link);
    if (!parsed) continue;
    const name = item.title?.split(/[(@•|–-]/)[0]?.trim() || null;
    candidates.push({ handle: parsed.handle, name, sourceText: `${item.title ?? ""} ${item.snippet ?? ""}` });
  }
  return dedupeCandidates(candidates);
}

async function queryWikidataSparqlCreators(niche: string, isIndiaRegion: boolean): Promise<DiscoveryCandidate[]> {
  const occSet = CREATOR_OCCUPATION_QIDS[niche];
  const occValues = occSet && occSet.size > 0
    ? [...occSet].map((qid) => `wd:${qid}`).join(" ")
    : "wd:Q17125263 wd:Q29043794";
  const countryClause = isIndiaRegion ? `?item wdt:P27 wd:${INDIA_QID} .` : "";
  const sparql = `SELECT DISTINCT ?itemLabel ?ig ?desc WHERE {
    ?item wdt:P31 wd:${HUMAN_QID} ; wdt:P2003 ?ig .
    ${countryClause}
    VALUES ?occ { ${occValues} }
    ?item wdt:P106 ?occ .
    OPTIONAL { ?item schema:description ?desc . FILTER(LANG(?desc)="en") }
    SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
  } LIMIT 25`;
  const url = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`;
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/sparql-results+json" },
    cache: "no-store",
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) return [];
  const body = (await res.json().catch(() => ({}))) as {
    results?: { bindings?: Array<{ ig?: { value?: string }; itemLabel?: { value?: string }; desc?: { value?: string } }> };
  };
  const pattern = nicheRegexFor(niche);
  return dedupeCandidates(
    (body.results?.bindings ?? []).flatMap((b) => {
      const handle = sanitizeHandle(b.ig?.value);
      if (!handle) return [];
      const desc = b.desc?.value ?? "";
      return [{
        handle,
        name: b.itemLabel?.value?.trim() || null,
        sourceText: desc,
        countryMatched: isIndiaRegion,
        nicheMatched: Boolean(occSet) || pattern.test(desc),
        regionScore: isIndiaRegion ? 2 : 0,
      }];
    }),
  );
}

async function fetchWikipediaHumanCandidates(
  wikiQuery: string,
  niche: string,
  region?: string,
): Promise<DiscoveryCandidate[]> {
  const wikiUrl = `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(wikiQuery)}&gsrlimit=25&prop=pageprops&ppprop=wikibase_item&format=json`;
  const wikiRes = await fetch(wikiUrl, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!wikiRes.ok) return [];
  const wikiBody = (await wikiRes.json().catch(() => ({}))) as {
    query?: { pages?: Record<string, { title?: string; pageprops?: { wikibase_item?: string } }> };
  };
  const pages = Object.values(wikiBody.query?.pages ?? {});
  const titleByQid = new Map<string, string>();
  for (const p of pages) {
    if (p.pageprops?.wikibase_item && p.title) titleByQid.set(p.pageprops.wikibase_item, p.title);
  }
  const qids = [...titleByQid.keys()];
  if (!qids.length) return [];

  const wdUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(qids.join("|"))}&props=labels|descriptions|claims&languages=en&format=json`;
  const wdRes = await fetch(wdUrl, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!wdRes.ok) return [];
  const wdBody = (await wdRes.json().catch(() => ({}))) as {
    entities?: Record<string, {
      id?: string;
      labels?: { en?: { value?: string } };
      descriptions?: { en?: { value?: string } };
      claims?: {
        P31?: Array<{ mainsnak?: { datavalue?: { value?: { id?: string } } } }>;
        P106?: Array<{ mainsnak?: { datavalue?: { value?: { id?: string } } } }>;
        P2003?: Array<{ mainsnak?: { datavalue?: { value?: string } } }>;
        P27?: Array<{ mainsnak?: { datavalue?: { value?: { id?: string } } } }>;
        P495?: Array<{ mainsnak?: { datavalue?: { value?: { id?: string } } } }>;
      };
    }>;
  };

  const isIndiaRegion = region ? INDIAN_REGION_WORDS.has(region) : false;
  const terms = regionTerms(region);
  const occSet = CREATOR_OCCUPATION_QIDS[niche];
  const pattern = nicheRegexFor(niche);

  const candidates: DiscoveryCandidate[] = [];
  for (const [qid, entity] of Object.entries(wdBody.entities ?? {})) {
    const p31Ids = (entity.claims?.P31 ?? []).map((c) => c.mainsnak?.datavalue?.value?.id);
    if (!p31Ids.includes(HUMAN_QID)) continue; // Exclude companies, brands, films, events

    const rawHandle = entity.claims?.P2003?.[0]?.mainsnak?.datavalue?.value;
    const handle = sanitizeHandle(rawHandle);
    if (!handle) continue;

    const occIds = (entity.claims?.P106 ?? []).map((c) => c.mainsnak?.datavalue?.value?.id).filter(Boolean) as string[];
    const desc = entity.descriptions?.en?.value ?? "";
    const title = titleByQid.get(qid) ?? "";
    const combinedText = `${desc} ${title}`;
    const lowerText = combinedText.toLowerCase();

    const occMatch = Boolean(occSet && occIds.some((id) => occSet.has(id)));
    const textMatch = pattern.test(combinedText);
    const countryIds = [
      ...(entity.claims?.P27 ?? []).map((c) => c.mainsnak?.datavalue?.value?.id),
      ...(entity.claims?.P495 ?? []).map((c) => c.mainsnak?.datavalue?.value?.id),
    ];

    const countryMatched = isIndiaRegion
      ? countryIds.includes(INDIA_QID) || /\b(india|indian)\b/i.test(lowerText)
      : !region || terms.some((t) => lowerText.includes(t));
    const cityMatched = Boolean(region && terms.some((t) => lowerText.includes(t)));

    let regionScore = 0;
    if (cityMatched) regionScore += 4;
    if (countryMatched) regionScore += 2;

    candidates.push({
      handle,
      name: entity.labels?.en?.value?.trim() || null,
      sourceText: combinedText,
      regionScore,
      countryMatched,
      cityMatched,
      nicheMatched: occMatch || textMatch,
    });
  }
  return dedupeCandidates(candidates);
}

async function discoverViaWikimedia(niche: string, region?: string): Promise<DiscoveryCandidate[]> {
  const base = NICHE_SEARCH_QUERIES[niche] ?? `${niche} YouTuber OR ${niche} influencer`;
  const isIndiaRegion = region ? INDIAN_REGION_WORDS.has(region) : false;

  const queries: Promise<DiscoveryCandidate[]>[] = [];
  if (isIndiaRegion) {
    queries.push(queryWikidataSparqlCreators(niche, true).catch(() => []));
    queries.push(fetchWikipediaHumanCandidates(`Indian ${base}`, niche, region).catch(() => []));
    if (region && region !== "india") {
      queries.push(fetchWikipediaHumanCandidates(`${region} ${niche} YouTuber OR ${niche} influencer`, niche, region).catch(() => []));
    }
  } else if (region) {
    queries.push(fetchWikipediaHumanCandidates(`${region} ${base}`, niche, region).catch(() => []));
  } else {
    queries.push(queryWikidataSparqlCreators(niche, false).catch(() => []));
    queries.push(fetchWikipediaHumanCandidates(base, niche).catch(() => []));
  }

  const all = dedupeCandidates((await Promise.all(queries)).flat());
  // If region is India/Indian city, avoid returning unrelated non-Indian creators.
  const regionFiltered = isIndiaRegion ? all.filter((c) => c.countryMatched) : all;
  const pool = regionFiltered.length > 0 ? regionFiltered : all;

  return pool.sort((a, b) => {
    const na = a.nicheMatched ? 1 : 0;
    const nb = b.nicheMatched ? 1 : 0;
    if (nb !== na) return nb - na;
    return (b.regionScore ?? 0) - (a.regionScore ?? 0);
  });
}

async function getCandidatesForNiche(niche: string, region?: string): Promise<{ source: DiscoverySource; candidates: DiscoveryCandidate[] }> {
  const cleanNiche = niche.trim().toLowerCase();
  const cleanRegion = normalizeRegionFilter(region);
  const key = `${cleanNiche}::${cleanRegion ?? "global"}`;
  const hit = candidateCache.get(key);
  if (hit && hit.expiresAt > Date.now()) {
    return { source: hit.source, candidates: hit.candidates };
  }

  let source: DiscoverySource = "wikimedia";
  let candidates: DiscoveryCandidate[] = [];

  if (process.env.APIFY_API_TOKEN) {
    source = "apify";
    candidates = await discoverViaApify(cleanNiche, process.env.APIFY_API_TOKEN, cleanRegion).catch(() => []);
  }
  if (!candidates.length && process.env.SERPER_API_KEY) {
    source = "serper";
    candidates = await discoverViaSerper(cleanNiche, process.env.SERPER_API_KEY, cleanRegion).catch(() => []);
  }
  if (!candidates.length) {
    source = "wikimedia";
    candidates = await discoverViaWikimedia(cleanNiche, cleanRegion).catch(() => []);
  }

  if (candidates.length > 0) {
    candidateCache.set(key, { expiresAt: Date.now() + CANDIDATE_TTL_MS, source, candidates });
  }
  return { source, candidates };
}

async function lookupCachedProfile(handle: string): Promise<ProfileLookup | null> {
  const hit = profileCache.get(handle);
  if (hit && hit.expiresAt > Date.now()) return hit.profile;
  const profile = await lookupProfile(handle, []).catch(() => null);
  profileCache.set(handle, { expiresAt: Date.now() + PROFILE_TTL_MS, profile });
  return profile;
}

export type DiscoverOptions = {
  region?: string;
  minFollowers?: number;
  maxFollowers?: number;
  limit?: number;
};

/**
 * Discovers external Instagram creators for a niche/category, region, and follower band
 * using free APIs (Apify free tier / Serper free tier / zero-key Wikipedia+Wikidata),
 * then enriches candidate handles via Meta Business Discovery and filters by niche relevance & followers.
 */
export async function discoverExternalCreatorsByNiche(
  niche: string,
  excludeHandles: ReadonlySet<string>,
  optionsOrLimit: number | DiscoverOptions = 6,
): Promise<{ creators: DiscoveredCreator[]; source: DiscoverySource; checkedCount: number; regionNote?: string }> {
  const opts: DiscoverOptions = typeof optionsOrLimit === "number" ? { limit: optionsOrLimit } : optionsOrLimit;
  const limit = opts.limit ?? 6;
  const cleanNiche = niche.trim().toLowerCase();
  const region = normalizeRegionFilter(opts.region);
  const { source, candidates } = await getCandidatesForNiche(cleanNiche, region);
  const fresh = candidates.filter((c) => !excludeHandles.has(c.handle)).slice(0, 16);
  if (!fresh.length) return { creators: [], source, checkedCount: 0 };

  if (!instagramEnabled()) {
    const basic = fresh
      .filter((c) => c.nicheMatched !== false)
      .slice(0, limit)
      .map((c) => ({
        handle: c.handle,
        name: c.name,
        bio: null,
        followers: null,
        engagement_rate: null,
        avg_reel_views: null,
      }));
    return { source, creators: basic, checkedCount: basic.length };
  }

  const pattern = nicheRegexFor(cleanNiche);
  const terms = regionTerms(region);

  const enrichedPairs = await Promise.all(
    fresh.map(async (c) => {
      const p = await lookupCachedProfile(c.handle);
      if (!p) return null;
      const creator: DiscoveredCreator = {
        handle: p.handle,
        name: p.name ?? c.name,
        bio: p.bio,
        followers: p.followers,
        engagement_rate: p.engagement_rate,
        avg_reel_views: p.avg_reel_views,
        instagram_cover_url: p.instagram_cover_url,
      };
      const bioAndName = `${creator.bio ?? ""} ${creator.name ?? ""}`;
      const isNicheRelevant = Boolean(c.nicheMatched) || pattern.test(bioAndName) || pattern.test(c.sourceText ?? "");
      const hasBioCityMatch = Boolean(region && terms.some((t) => bioAndName.toLowerCase().includes(t)));
      return {
        creator,
        isNicheRelevant,
        cityMatched: Boolean(c.cityMatched || hasBioCityMatch),
        regionScore: (c.regionScore ?? 0) + (hasBioCityMatch ? 4 : 0),
      };
    }),
  );

  const verified = enrichedPairs.filter((item): item is NonNullable<typeof item> => item !== null);
  const nicheRelevant = verified.filter((item) => item.isNicheRelevant);
  const followerMatched = nicheRelevant.filter(({ creator: c }) => {
    if (opts.minFollowers !== undefined && (c.followers === null || c.followers < opts.minFollowers)) return false;
    if (opts.maxFollowers !== undefined && (c.followers === null || c.followers > opts.maxFollowers)) return false;
    return true;
  });

  const isSpecificIndianCity = Boolean(region && INDIAN_REGION_WORDS.has(region) && region !== "india");
  const cityMatches = isSpecificIndianCity ? followerMatched.filter((item) => item.cityMatched) : followerMatched;
  const finalPool = cityMatches.length > 0 ? cityMatches : followerMatched;

  let regionNote: string | undefined;
  if (isSpecificIndianCity && cityMatches.length === 0 && followerMatched.length > 0) {
    regionNote = `No ${region}-specific ${cleanNiche} creators found in free Wikidata records — showing India ${cleanNiche} creators instead. Add a free SERPER_API_KEY in .env.local for city-level Instagram search.`;
  }

  const sorted = finalPool
    .sort((a, b) => {
      if (b.regionScore !== a.regionScore) return b.regionScore - a.regionScore;
      if (opts.minFollowers !== undefined && opts.maxFollowers === undefined) {
        return (b.creator.engagement_rate ?? 0) - (a.creator.engagement_rate ?? 0);
      }
      return (b.creator.followers ?? 0) - (a.creator.followers ?? 0);
    })
    .slice(0, limit)
    .map((item) => item.creator);

  return { creators: sorted, source, checkedCount: verified.length, regionNote };
}
