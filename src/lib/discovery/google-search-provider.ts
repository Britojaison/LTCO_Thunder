import "server-only";

export type SearchProviderQuery = {
  niche: string[];
  location?: string;
  keywords?: string;
  limit?: number;
};

export type SearchResultItem = {
  title: string;
  url: string;
  snippet: string;
  source: "google_cse" | "serper";
};

export type SearchProviderResponse = {
  available: boolean;
  provider: string;
  items: SearchResultItem[];
  note?: string;
};

export interface SearchProvider {
  readonly name: string;
  isConfigured(): boolean;
  search(query: SearchProviderQuery): Promise<SearchProviderResponse>;
}

function buildInstagramQuery(q: SearchProviderQuery): string {
  const parts: string[] = ["site:instagram.com"];
  if (q.niche.length > 0) parts.push(q.niche.join(" OR "));
  if (q.location?.trim()) parts.push(`"${q.location.trim()}"`);
  if (q.keywords?.trim()) parts.push(q.keywords.trim());
  return parts.join(" ");
}

/**
 * Replaceable Search Provider that uses legitimate configured search APIs
 * (Google Custom Search JSON API when GOOGLE_SEARCH_API_KEY + GOOGLE_SEARCH_CX are set,
 * or Serper API when SERPER_API_KEY is set). Never scrapes Google HTML pages and
 * degrades gracefully when unconfigured.
 */
export class ConfiguredSearchProvider implements SearchProvider {
  readonly name = "configured_search";

  isConfigured(): boolean {
    const hasGoogle = Boolean(process.env.GOOGLE_SEARCH_API_KEY && process.env.GOOGLE_SEARCH_CX);
    const hasSerper = Boolean(process.env.SERPER_API_KEY);
    return hasGoogle || hasSerper;
  }

  async search(query: SearchProviderQuery): Promise<SearchProviderResponse> {
    const qStr = buildInstagramQuery(query);
    const num = Math.min(20, Math.max(5, query.limit ?? 10));

    if (process.env.GOOGLE_SEARCH_API_KEY && process.env.GOOGLE_SEARCH_CX) {
      try {
        const url = new URL("https://www.googleapis.com/customsearch/v1");
        url.searchParams.set("key", process.env.GOOGLE_SEARCH_API_KEY);
        url.searchParams.set("cx", process.env.GOOGLE_SEARCH_CX);
        url.searchParams.set("q", qStr);
        url.searchParams.set("num", String(Math.min(10, num)));

        const res = await fetch(url.toString(), { cache: "no-store", signal: AbortSignal.timeout(10000) });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || body.error) {
          return {
            available: false,
            provider: "google_cse",
            items: [],
            note: body.error?.message ?? `Google Search API returned HTTP ${res.status}`,
          };
        }
        const items: SearchResultItem[] = ((body.items ?? []) as Array<{ title?: string; link?: string; snippet?: string }>)
          .filter((i) => typeof i.link === "string")
          .map((i) => ({
            title: i.title ?? "",
            url: i.link!,
            snippet: i.snippet ?? "",
            source: "google_cse",
          }));
        return { available: true, provider: "google_cse", items };
      } catch {
        return { available: false, provider: "google_cse", items: [], note: "Google Search API request failed." };
      }
    }

    if (process.env.SERPER_API_KEY) {
      try {
        const res = await fetch("https://google.serper.dev/search", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-API-KEY": process.env.SERPER_API_KEY,
          },
          body: JSON.stringify({ q: qStr, num }),
          cache: "no-store",
          signal: AbortSignal.timeout(10000),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          return {
            available: false,
            provider: "serper",
            items: [],
            note: `Serper Search API returned HTTP ${res.status}`,
          };
        }
        const items: SearchResultItem[] = ((body.organic ?? []) as Array<{ title?: string; link?: string; snippet?: string }>)
          .filter((i) => typeof i.link === "string")
          .map((i) => ({
            title: i.title ?? "",
            url: i.link!,
            snippet: i.snippet ?? "",
            source: "serper",
          }));
        return { available: true, provider: "serper", items };
      } catch {
        return { available: false, provider: "serper", items: [], note: "Serper Search API request failed." };
      }
    }

    return {
      available: false,
      provider: "none",
      items: [],
      note: "Google/Serper Search API is not configured; continuing with Meta API and manual/CSV inputs.",
    };
  }
}

export const defaultSearchProvider: SearchProvider = new ConfiguredSearchProvider();
