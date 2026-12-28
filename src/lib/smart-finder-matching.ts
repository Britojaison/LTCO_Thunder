export type LocationVerificationStatus = "verified" | "needs_verification" | "unknown";
export type EligibilityStatus = "eligible" | "unverified" | "rejected";

export type FinderCriteria = {
  niches: string[];
  city?: string;
  state?: string;
  keywords?: string;
  hashtags: string[];
  minFollowers?: number;
  maxFollowers?: number;
  minEngagementRate?: number;
  minAvgReelViews?: number;
  limit: number;
};

export type FinderProfileInput = {
  handle: string;
  fullName: string | null;
  biography: string | null;
  recentCaptions?: string[];
  followersCount: number | null;
  followingCount: number | null;
  mediaCount: number | null;
  engagementRate: number | null;
  avgReelViews: number | null;
  nicheTags: string[];
  city: string | null;
  state: string | null;
  matchedHashtags: string[];
};

export type MatchEvaluation = {
  matchScore: number;
  confidence: number;
  matchReasons: string[];
  missingFields: string[];
  locationVerificationStatus: LocationVerificationStatus;
  eligibilityStatus: EligibilityStatus;
  rejectionReason: string | null;
};

const WEIGHTS = {
  niche: 30,
  engagement: 20,
  followers: 15,
  location: 15,
  reelViews: 20,
} as const;

const CITY_ALIASES: Record<string, string[]> = {
  bengaluru: ["bengaluru", "bangalore", "blr"],
  bangalore: ["bangalore", "bengaluru", "blr"],
  mumbai: ["mumbai", "bombay"],
  delhi: ["delhi", "new delhi", "ncr"],
  chennai: ["chennai", "madras"],
  kolkata: ["kolkata", "calcutta"],
  kochi: ["kochi", "cochin"],
};

function matchesToken(haystack: string, needle: string): boolean {
  const clean = needle.trim().toLowerCase();
  if (!clean) return false;
  const variants = CITY_ALIASES[clean] ?? [clean];
  return variants.some((v) => {
    const escaped = v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`\\b${escaped}\\b`, "i").test(haystack);
  });
}

const KNOWN_CITIES = [
  "bengaluru",
  "bangalore",
  "chennai",
  "mumbai",
  "delhi",
  "hyderabad",
  "kolkata",
  "pune",
  "kochi",
  "ahmedabad",
  "jaipur",
  "surat",
  "lucknow",
  "chandigarh",
  "indore",
  "coimbatore",
] as const;

function canonicalCity(c: string): string {
  const low = c.trim().toLowerCase();
  if (low === "bangalore") return "bengaluru";
  if (low === "bombay") return "mumbai";
  if (low === "madras") return "chennai";
  if (low === "calcutta") return "kolkata";
  if (low === "cochin") return "kochi";
  if (low === "new delhi" || low === "ncr") return "delhi";
  return low;
}

/**
 * Determines location verification status from profile bio, captions, and stored fields.
 * Never assumes location from hashtags alone. Detects conflicting cities so e.g. Bangalore
 * profiles are rejected when searching for Chennai.
 */
export function evaluateLocationVerification(
  profile: Pick<FinderProfileInput, "biography" | "recentCaptions" | "city" | "state">,
  targetCity?: string,
  targetState?: string,
): { status: LocationVerificationStatus; matchedTarget: boolean; conflictingCity: string | null } {
  const text = [profile.biography ?? "", ...(profile.recentCaptions ?? [])].join(" ").trim();
  const storedLocation = [profile.city, profile.state].filter(Boolean).join(" ").trim();
  const hasStored = Boolean(profile.city?.trim() || profile.state?.trim());

  const cleanCity = targetCity?.trim();
  const cleanState = targetState?.trim();

  if (hasStored) {
    const cityOk = !cleanCity || matchesToken(storedLocation, cleanCity);
    const stateOk = !cleanState || matchesToken(storedLocation, cleanState);
    if (!cityOk || !stateOk) {
      return { status: "verified", matchedTarget: false, conflictingCity: profile.city ?? profile.state ?? storedLocation };
    }
    return { status: "verified", matchedTarget: true, conflictingCity: null };
  }

  if (text) {
    const cityInText = cleanCity ? matchesToken(text, cleanCity) : false;
    const stateInText = cleanState ? matchesToken(text, cleanState) : false;
    if (cityInText || stateInText) {
      return { status: "needs_verification", matchedTarget: true, conflictingCity: null };
    }
    if (cleanCity) {
      const targetCanon = canonicalCity(cleanCity);
      const otherCity = KNOWN_CITIES.find(
        (c) => canonicalCity(c) !== targetCanon && matchesToken(text, c),
      );
      if (otherCity) {
        return { status: "needs_verification", matchedTarget: false, conflictingCity: otherCity };
      }
    }
    return { status: "unknown", matchedTarget: false, conflictingCity: null };
  }

  return { status: "unknown", matchedTarget: false, conflictingCity: null };
}

/**
 * Enforces mandatory targeting conditions (Location, Follower Count, Target Niche)
 * and classifies profiles into Eligible, Unverified, or Rejected.
 * Hashtags never override location or niche.
 */
export function evaluateMandatoryTargeting(
  profile: FinderProfileInput,
  criteria: FinderCriteria,
): { eligibilityStatus: EligibilityStatus; rejectionReason: string | null } {
  const reasons: string[] = [];
  let hasUnverified = false;

  // 1. Follower range gate
  if (criteria.minFollowers !== undefined || criteria.maxFollowers !== undefined) {
    if (profile.followersCount === null || !Number.isFinite(profile.followersCount)) {
      hasUnverified = true;
    } else {
      if (criteria.minFollowers !== undefined && profile.followersCount < criteria.minFollowers) {
        reasons.push(`Followers (${profile.followersCount.toLocaleString("en-IN")}) below min ${criteria.minFollowers.toLocaleString("en-IN")}`);
      }
      if (criteria.maxFollowers !== undefined && profile.followersCount > criteria.maxFollowers) {
        reasons.push(`Followers (${profile.followersCount.toLocaleString("en-IN")}) above max ${criteria.maxFollowers.toLocaleString("en-IN")}`);
      }
    }
  }

  // 2. Engagement & Reel views gates
  if (criteria.minEngagementRate !== undefined) {
    if (profile.engagementRate === null || !Number.isFinite(profile.engagementRate)) {
      hasUnverified = true;
    } else if (profile.engagementRate < criteria.minEngagementRate) {
      reasons.push(`Engagement (${profile.engagementRate}%) below min ${criteria.minEngagementRate}%`);
    }
  }
  if (criteria.minAvgReelViews !== undefined) {
    if (profile.avgReelViews === null || !Number.isFinite(profile.avgReelViews)) {
      hasUnverified = true;
    } else if (profile.avgReelViews < criteria.minAvgReelViews) {
      reasons.push(`Avg reel views (${profile.avgReelViews.toLocaleString("en-IN")}) below min ${criteria.minAvgReelViews.toLocaleString("en-IN")}`);
    }
  }

  // 3. Location mandatory gate
  const hasLocationFilter = Boolean(criteria.city?.trim() || criteria.state?.trim());
  if (hasLocationFilter) {
    const loc = evaluateLocationVerification(profile, criteria.city, criteria.state);
    if (loc.conflictingCity) {
      reasons.push(`Location mismatch: profile indicates ${loc.conflictingCity} (target: ${[criteria.city, criteria.state].filter(Boolean).join(", ")})`);
    } else if (loc.status !== "verified" || !loc.matchedTarget) {
      hasUnverified = true;
    }
  }

  // 4. Target Niche mandatory gate (never satisfied by hashtags alone)
  const targetNiches = criteria.niches.map((n) => n.trim().toLowerCase()).filter(Boolean);
  if (targetNiches.length > 0) {
    const contentText = [profile.biography ?? "", ...(profile.recentCaptions ?? [])].join(" ").toLowerCase();
    const tagSet = new Set(profile.nicheTags.map((t) => t.toLowerCase()));
    const hasProofText = tagSet.size > 0 || contentText.trim().length > 0;
    if (!hasProofText) {
      hasUnverified = true;
    } else {
      const matched = targetNiches.some((n) => tagSet.has(n) || contentText.includes(n));
      if (!matched) {
        reasons.push(`Niche mismatch: profile bio/content does not match ${targetNiches.join(", ")}`);
      }
    }
  }

  if (reasons.length > 0) {
    return { eligibilityStatus: "rejected", rejectionReason: reasons.join("; ") };
  }
  if (hasUnverified) {
    return { eligibilityStatus: "unverified", rejectionReason: null };
  }
  return { eligibilityStatus: "eligible", rejectionReason: null };
}

/**
 * Deterministic matching algorithm (0-100) across 5 weighted dimensions:
 * Niche (30%), Engagement Rate (20%), Follower Range (15%), Location (15%), Avg Reel Views (20%).
 * Never invents missing metrics; tracks missing fields and confidence transparently.
 */
export function scoreDiscoveredInfluencer(
  profile: FinderProfileInput,
  criteria: FinderCriteria,
): MatchEvaluation {
  const reasons: string[] = [];
  const missingFields: string[] = [];

  let earned = 0;
  let availableWeight = 0;

  // 1. Niche relevance (30%) — evaluated from bio, tags, and captions (not hashtags)
  const targetNiches = criteria.niches.map((n) => n.trim().toLowerCase()).filter(Boolean);
  const contentText = [profile.biography ?? "", ...(profile.recentCaptions ?? [])].join(" ").toLowerCase();
  if (targetNiches.length > 0) {
    const tagSet = new Set(profile.nicheTags.map((t) => t.toLowerCase()));

    if (tagSet.size > 0 || contentText.trim().length > 0) {
      availableWeight += WEIGHTS.niche;
      const matched = targetNiches.filter((n) => tagSet.has(n) || contentText.includes(n));
      if (matched.length > 0) {
        const ratio = Math.min(1, matched.length / targetNiches.length);
        earned += WEIGHTS.niche * ratio;
        reasons.push(`Niche match: ${matched.join(", ")}`);
      }
    } else {
      missingFields.push("niche");
    }
  } else {
    availableWeight += WEIGHTS.niche;
    if (profile.nicheTags.length > 0) {
      earned += WEIGHTS.niche * 0.8;
    }
  }

  // Keyword relevance bonus inside bio/captions
  if (criteria.keywords?.trim()) {
    const kw = criteria.keywords.trim().toLowerCase();
    if (contentText.includes(kw)) {
      reasons.push(`Keyword match: "${criteria.keywords.trim()}"`);
    }
  }

  // 2. Engagement rate (20%)
  if (profile.engagementRate !== null && Number.isFinite(profile.engagementRate)) {
    availableWeight += WEIGHTS.engagement;
    const minEr = criteria.minEngagementRate ?? 2.0;
    if (profile.engagementRate >= minEr) {
      earned += WEIGHTS.engagement;
      reasons.push(`Engagement rate ${profile.engagementRate}% meets ≥${minEr}%`);
    } else if (minEr > 0) {
      const ratio = Math.max(0, profile.engagementRate / minEr);
      earned += WEIGHTS.engagement * ratio * 0.7;
    }
  } else {
    missingFields.push("engagement_rate");
  }

  // 3. Follower range (15%)
  if (profile.followersCount !== null && Number.isFinite(profile.followersCount)) {
    availableWeight += WEIGHTS.followers;
    const minF = criteria.minFollowers ?? 0;
    const maxF = criteria.maxFollowers ?? Number.POSITIVE_INFINITY;
    if (profile.followersCount >= minF && profile.followersCount <= maxF) {
      earned += WEIGHTS.followers;
      reasons.push(`Followers (${profile.followersCount.toLocaleString("en-IN")}) within range`);
    } else if (profile.followersCount < minF && minF > 0) {
      earned += WEIGHTS.followers * Math.max(0, profile.followersCount / minF) * 0.5;
    } else if (profile.followersCount > maxF && maxF > 0) {
      earned += WEIGHTS.followers * Math.max(0, maxF / profile.followersCount) * 0.5;
    }
  } else {
    missingFields.push("followers");
  }

  // 4. Location relevance (15%) — never assumed from hashtags alone
  const loc = evaluateLocationVerification(profile, criteria.city, criteria.state);
  const hasLocationFilter = Boolean(criteria.city?.trim() || criteria.state?.trim());
  if (!hasLocationFilter) {
    availableWeight += WEIGHTS.location;
    if (loc.status === "verified") earned += WEIGHTS.location;
    else if (loc.status === "needs_verification") earned += WEIGHTS.location * 0.6;
  } else if (loc.status === "verified") {
    availableWeight += WEIGHTS.location;
    if (loc.matchedTarget) {
      earned += WEIGHTS.location;
      reasons.push(`Verified location: ${[profile.city, profile.state].filter(Boolean).join(", ")}`);
    }
  } else if (loc.status === "needs_verification") {
    availableWeight += WEIGHTS.location;
    if (loc.matchedTarget) {
      earned += WEIGHTS.location * 0.7;
      reasons.push("Bio mentions target location (needs verification)");
    }
  } else {
    missingFields.push("location");
  }

  // 5. Average Reel performance (20%)
  if (profile.avgReelViews !== null && Number.isFinite(profile.avgReelViews)) {
    availableWeight += WEIGHTS.reelViews;
    const minViews = criteria.minAvgReelViews ?? 5000;
    if (profile.avgReelViews >= minViews) {
      earned += WEIGHTS.reelViews;
      reasons.push(`Avg reel views (${profile.avgReelViews.toLocaleString("en-IN")}) meets ≥${minViews.toLocaleString("en-IN")}`);
    } else if (minViews > 0) {
      earned += WEIGHTS.reelViews * Math.max(0, profile.avgReelViews / minViews) * 0.7;
    }
  } else {
    missingFields.push("avg_reel_views");
  }

  const totalWeight =
    WEIGHTS.niche + WEIGHTS.engagement + WEIGHTS.followers + WEIGHTS.location + WEIGHTS.reelViews;
  const confidence = Math.round((availableWeight / totalWeight) * 100);
  const matchScore = availableWeight > 0 ? Math.round((earned / totalWeight) * 100) : 0;
  const targeting = evaluateMandatoryTargeting(profile, criteria);

  return {
    matchScore: Math.min(100, Math.max(0, matchScore)),
    confidence,
    matchReasons: reasons,
    missingFields,
    locationVerificationStatus: loc.status,
    eligibilityStatus: targeting.eligibilityStatus,
    rejectionReason: targeting.rejectionReason,
  };
}
