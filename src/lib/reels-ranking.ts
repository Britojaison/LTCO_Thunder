export type ReelQuadrant =
  | "viral_winners"
  | "reach_traps"
  | "hidden_gems"
  | "steady_baseline"
  | "underperformers";

export type ReelSortKey = "score_desc" | "score_asc" | "views" | "likes" | "er";

export type ReelItem = {
  id: string;
  url: string;
  caption: string | null;
  postedAt: string | null;
  thumbnailUrl: string | null;
  brandId: string | null;
  brandName: string | null;
  campaignId: string;
  campaignName: string;
  influencerId: string;
  influencerName: string;
  handle: string | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  reach: number | null;
  engagementRate: number | null;
  hasSnapshot?: boolean;
  isPartialEr?: boolean;
};

export type RankedReel = ReelItem & {
  rank: number;
  score: number;
  quadrant: ReelQuadrant;
  isPartialMetrics?: boolean;
};

export type QuadrantSummary = {
  quadrant: ReelQuadrant;
  label: string;
  description: string;
  count: number;
  avgViews: number | null;
  avgLikes: number | null;
};

export const QUADRANT_META: Record<
  ReelQuadrant,
  {
    label: string;
    description: string;
    badgeCls: string;
    dotCls: string;
    colorHex: string;
  }
> = {
  viral_winners: {
    label: "Crowd Pleasers",
    description: "High views, high likes",
    badgeCls: "border-emerald-200 bg-emerald-50 text-emerald-800",
    dotCls: "bg-emerald-600",
    colorHex: "#059669",
  },
  reach_traps: {
    label: "Views Only",
    description: "High views, low likes",
    badgeCls: "border-amber-200 bg-amber-50 text-amber-800",
    dotCls: "bg-amber-600",
    colorHex: "#d97706",
  },
  hidden_gems: {
    label: "Fan Favorites",
    description: "Low views, high likes",
    badgeCls: "border-cyan-200 bg-cyan-50 text-cyan-800",
    dotCls: "bg-cyan-600",
    colorHex: "#0891b2",
  },
  steady_baseline: {
    label: "Normal",
    description: "Average views, average likes",
    badgeCls: "border-[#E4E4E7] bg-[#F4F4F5] text-[#3F3F46]",
    dotCls: "bg-[#64748B]",
    colorHex: "#64748b",
  },
  underperformers: {
    label: "Misses",
    description: "Low views, low likes",
    badgeCls: "border-rose-200 bg-rose-50 text-rose-800",
    dotCls: "bg-rose-600",
    colorHex: "#e11d48",
  },
};

export const QUADRANT_ORDER: ReelQuadrant[] = [
  "viral_winners",
  "reach_traps",
  "hidden_gems",
  "steady_baseline",
  "underperformers",
];

type Level = "high" | "mid" | "low";

/** Computes 0-100 percentile rank using mid-rank for ties. */
function percentileRankMap(values: Array<{ id: string; value: number | null }>): Map<string, number> {
  const valid = values
    .filter((v): v is { id: string; value: number } => v.value !== null && Number.isFinite(v.value))
    .sort((a, b) => a.value - b.value);

  const result = new Map<string, number>();
  if (valid.length === 0) return result;
  if (valid.length === 1) {
    result.set(valid[0].id, 50);
    return result;
  }

  let i = 0;
  while (i < valid.length) {
    let j = i;
    while (j + 1 < valid.length && valid[j + 1].value === valid[i].value) j++;
    const avgIdx = (i + j) / 2;
    const pct = (avgIdx / (valid.length - 1)) * 100;
    for (let k = i; k <= j; k++) {
      result.set(valid[k].id, pct);
    }
    i = j + 1;
  }
  return result;
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const next = sorted[base + 1] ?? sorted[base];
  return sorted[base] + rest * (next - sorted[base]);
}

function classifyLevels(values: Array<number | null>): {
  classify: (v: number | null) => Level;
  lowThreshold: number | null;
  highThreshold: number | null;
  method: "tertiles" | "median" | "none";
} {
  const valid = values.filter((v): v is number => v !== null && Number.isFinite(v)).sort((a, b) => a - b);
  if (valid.length === 0) {
    return { classify: () => "mid", lowThreshold: null, highThreshold: null, method: "none" };
  }

  // If all values are identical, treat everything as baseline
  if (valid[0] === valid[valid.length - 1]) {
    return { classify: () => "mid", lowThreshold: valid[0], highThreshold: valid[0], method: valid.length >= 6 ? "tertiles" : "median" };
  }

  // Small-sample fallback: split at median
  if (valid.length < 6) {
    const med = quantile(valid, 0.5);
    return {
      classify: (v) => {
        if (v === null) return "mid";
        return v >= med ? "high" : "low";
      },
      lowThreshold: med,
      highThreshold: med,
      method: "median",
    };
  }

  // Standard tertiles (top third = High, bottom third = Low, middle = Average)
  const p33 = quantile(valid, 1 / 3);
  const p67 = quantile(valid, 2 / 3);
  return {
    classify: (v) => {
      if (v === null) return "mid";
      if (v >= p67 && p67 > p33) return "high";
      if (v <= p33 && p67 > p33) return "low";
      if (p67 === p33) return v > p67 ? "high" : v < p33 ? "low" : "mid";
      return "mid";
    },
    lowThreshold: p33,
    highThreshold: p67,
    method: "tertiles",
  };
}

function quadrantFromLevels(viewsLevel: Level, likesLevel: Level): ReelQuadrant {
  if (viewsLevel === "high" && likesLevel === "high") return "viral_winners";
  if (viewsLevel === "high" && likesLevel === "low") return "reach_traps";
  if (viewsLevel === "low" && likesLevel === "high") return "hidden_gems";
  if (viewsLevel === "low" && likesLevel === "low") return "underperformers";
  return "steady_baseline";
}

function average(nums: Array<number | null>): number | null {
  const valid = nums.filter((n): n is number => n !== null && Number.isFinite(n));
  if (valid.length === 0) return null;
  return Math.round(valid.reduce((sum, n) => sum + n, 0) / valid.length);
}

/**
 * Scores, classifies into performance quadrants, and ranks reels from best to worst
 * relative to the provided active dataset.
 */
export function classifyAndRankReels(items: ReelItem[]): {
  ranked: RankedReel[];
  summaries: QuadrantSummary[];
  viewsThresholds: { low: number | null; high: number | null; method: "tertiles" | "median" | "none" };
  likesThresholds: { low: number | null; high: number | null; method: "tertiles" | "median" | "none" };
} {
  const viewsPct = percentileRankMap(items.map((r) => ({ id: r.id, value: r.views })));
  const likesPct = percentileRankMap(items.map((r) => ({ id: r.id, value: r.likes })));
  const erPct = percentileRankMap(items.map((r) => ({ id: r.id, value: r.engagementRate })));

  const viewsClassifier = classifyLevels(items.map((r) => r.views));
  const likesClassifier = classifyLevels(items.map((r) => r.likes));

  const scored = items.map((item) => {
    const vp = viewsPct.get(item.id);
    const lp = likesPct.get(item.id);
    const ep = erPct.get(item.id);

    let score = 0;
    const weights: Array<[number, number]> = [];
    if (vp !== undefined) weights.push([vp, 0.45]);
    if (lp !== undefined) weights.push([lp, 0.35]);
    if (ep !== undefined) weights.push([ep, 0.2]);

    if (weights.length > 0) {
      const totalWeight = weights.reduce((acc, [, w]) => acc + w, 0);
      score = Math.round(weights.reduce((acc, [val, w]) => acc + val * (w / totalWeight), 0));
    }

    const hasMissingCore = item.views === null || item.likes === null;
    const quadrant =
      item.views === null || item.likes === null
        ? "steady_baseline"
        : quadrantFromLevels(viewsClassifier.classify(item.views), likesClassifier.classify(item.likes));

    return {
      ...item,
      score,
      quadrant,
      rank: 0,
      isPartialMetrics: hasMissingCore || Boolean(item.isPartialEr),
    };
  });

  // Sort best to worst by score, breaking ties by views, then likes
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const bv = b.views ?? -1;
    const av = a.views ?? -1;
    if (bv !== av) return bv - av;
    return (b.likes ?? -1) - (a.likes ?? -1);
  });

  const ranked: RankedReel[] = scored.map((r, idx) => ({ ...r, rank: idx + 1 }));

  const summaries: QuadrantSummary[] = QUADRANT_ORDER.map((q) => {
    const group = ranked.filter((r) => r.quadrant === q);
    return {
      quadrant: q,
      label: QUADRANT_META[q].label,
      description: QUADRANT_META[q].description,
      count: group.length,
      avgViews: average(group.map((g) => g.views)),
      avgLikes: average(group.map((g) => g.likes)),
    };
  });

  return {
    ranked,
    summaries,
    viewsThresholds: {
      low: viewsClassifier.lowThreshold,
      high: viewsClassifier.highThreshold,
      method: viewsClassifier.method,
    },
    likesThresholds: {
      low: likesClassifier.lowThreshold,
      high: likesClassifier.highThreshold,
      method: likesClassifier.method,
    },
  };
}
