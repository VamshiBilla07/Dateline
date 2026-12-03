import { estimateWalkMinutes, haversineDistanceMeters } from "../geo";
import { getWalkingRoute } from "../providers/osrm";
import {
  ApiKeysOverride,
  BudgetTier,
  DatePlan,
  DatePreferences,
  GeoLocation,
  PlannedStop,
  RealCandidate,
  VenueCategory,
  WeatherSnapshot,
} from "../types";
import { callLlmJson } from "./llm";
import { verifyDatePlanGrounding } from "./verifier";

const BUDGET_RANK: Record<BudgetTier, number> = {
  free: 0,
  $: 1,
  $$: 2,
  $$$: 3,
};

function formatClock(totalMinutes: number): string {
  const normalized = ((totalMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

interface DateSlot {
  role: string;
  categories: VenueCategory[];
  durationMinutes: number;
}

function getDateArc(prefs: DatePreferences): DateSlot[] {
  const isLate = prefs.startHour >= 20;
  if (isLate) {
    return [
      {
        role: "Dinner or Live Spot",
        categories: ["restaurant", "event", "theatre", "cinema", "bar"],
        durationMinutes: 75,
      },
      {
        role: "Drinks & Conversation",
        categories: ["bar", "music_venue", "cafe", "event"],
        durationMinutes: 60,
      },
      {
        role: "Late Treat or Night Stroll",
        categories: ["dessert", "bar", "viewpoint", "cafe"],
        durationMinutes: 45,
      },
    ];
  }

  return [
    {
      role: "Warm-Up & Culture",
      categories: ["cafe", "museum", "gallery", "bookshop", "park", "activity", "landmark", "event"],
      durationMinutes: 60,
    },
    {
      role: "Main Meal or Experience",
      categories: ["restaurant", "event", "theatre", "cinema", "bar"],
      durationMinutes: 80,
    },
    {
      role: "Sweet Finish or Nightcap",
      categories: ["dessert", "bar", "viewpoint", "park", "music_venue", "cafe"],
      durationMinutes: 50,
    },
  ];
}

function scoreCandidate(
  c: RealCandidate,
  slotCategories: VenueCategory[],
  prefs: DatePreferences,
  weather: WeatherSnapshot | undefined,
  prevStop?: RealCandidate
): number {
  let score = 0;

  // Category fit
  const catIdx = slotCategories.indexOf(c.category);
  if (catIdx !== -1) {
    score += 40 - catIdx * 4;
  } else {
    score -= 25;
  }

  // Preferred categories boost
  if (prefs.preferredCategories.includes(c.category)) {
    score += 20;
  }

  // Budget match
  const targetRank = BUDGET_RANK[prefs.budget];
  const candRank = BUDGET_RANK[c.priceTier];
  if (candRank <= targetRank) {
    score += 18 - (targetRank - candRank) * 2;
  } else {
    score -= (candRank - targetRank) * 28;
  }

  // Indoor / Outdoor & Weather
  if (prefs.indoorOnly && !c.indoor) {
    return -1000;
  }
  if (weather && !weather.isOutdoorFriendly && !c.indoor) {
    score -= 45;
  }
  if (prefs.outdoorPreferred && !c.indoor) {
    score += 18;
  }

  // Late-night suitability: avoid daytime-only museums/parks after 20:00
  if (prefs.startHour >= 20 && (c.category === "museum" || c.category === "gallery" || c.category === "park")) {
    score -= 35;
  }

  // Official website / rich metadata bonus
  if (c.links.some((l) => l.kind === "official" || l.kind === "tickets")) {
    score += 10;
  }
  if (c.address) score += 4;
  if (c.rating) score += c.rating;

  // Proximity to previous stop (or center)
  if (prevStop) {
    const dist = haversineDistanceMeters(prevStop.lat, prevStop.lon, c.lat, c.lon);
    const walkMins = estimateWalkMinutes(dist);
    if (walkMins <= prefs.maxWalkMinutes) {
      score += 22 - walkMins;
    } else {
      score -= (walkMins - prefs.maxWalkMinutes) * 3;
    }
  } else {
    score += Math.max(0, 15 - Math.round(c.distanceMeters / 150));
  }

  return score;
}

function buildWhyItFits(c: RealCandidate, prefs: DatePreferences, weather?: WeatherSnapshot): string {
  const parts: string[] = [];
  parts.push(
    c.indoor
      ? `Indoor ${c.rawCategory.replace(/_/g, " ")}`
      : `Outdoor ${c.rawCategory.replace(/_/g, " ")}`
  );
  if (c.cuisine) parts.push(`cuisine: ${c.cuisine.replace(/;/g, ", ")}`);
  parts.push(`budget ${c.priceTier}`);
  if (weather && !weather.isOutdoorFriendly && c.indoor) {
    parts.push("great shelter from the weather");
  } else if (prefs.vibe.length > 0) {
    parts.push(`fits a ${prefs.vibe.slice(0, 2).join(" & ")} vibe`);
  }
  return parts.join(" · ");
}

function estimateTotalCostLabel(stops: PlannedStop[]): string {
  if (stops.length === 0) return "$0";
  const maxRank = Math.max(...stops.map((s) => BUDGET_RANK[s.priceTier]));
  if (maxRank === 0) return "Free";
  if (maxRank === 1) return "$15 – $40 for two";
  if (maxRank === 2) return "$50 – $110 for two";
  return "$120+ for two";
}

export async function buildGroundedDatePlan(params: {
  location: GeoLocation;
  weather?: WeatherSnapshot;
  preferences: DatePreferences;
  candidates: RealCandidate[];
  excludedIds?: Set<string>;
  previousStopIds?: Set<string>;
  changesFromPrevious?: string[];
  keys?: ApiKeysOverride;
}): Promise<DatePlan> {
  const {
    location,
    weather,
    preferences,
    candidates,
    excludedIds,
    previousStopIds,
    changesFromPrevious,
    keys,
  } = params;

  const available = candidates.filter((c) => {
    if (excludedIds?.has(c.id)) return false;
    if (preferences.indoorOnly && !c.indoor) return false;
    return true;
  });

  const pool = available.length >= 3 ? available : candidates;
  const arc = getDateArc(preferences);

  // Deterministic selection first (and fallback)
  const chosen: Array<{ candidate: RealCandidate; slot: DateSlot }> = [];
  const usedIds = new Set<string>();

  for (const slot of arc) {
    const prev = chosen[chosen.length - 1]?.candidate;
    const ranked = pool
      .filter((c) => !usedIds.has(c.id))
      .map((c) => {
        let s = scoreCandidate(c, slot.categories, preferences, weather, prev);
        // On conversational refinements (e.g. "something indoors", "cheaper", "more romantic"),
        // strongly prefer fresh matching candidates when alternatives exist in the pool.
        if (previousStopIds?.has(c.id)) {
          s -= 80;
        }
        return { candidate: c, score: s };
      })
      .sort((a, b) => b.score - a.score);

    const pick = ranked[0]?.candidate;
    if (pick) {
      usedIds.add(pick.id);
      chosen.push({ candidate: pick, slot });
    }
  }

  // Optional LLM curation strictly over indexed real candidates
  let llmTitle: string | undefined;
  let llmSummary: string | undefined;
  let llmReasons: Record<number, { role?: string; whyItFits?: string }> = {};

  if (pool.length >= 3) {
    const shortlist = pool.slice(0, 28);
    const indexedPrompt = shortlist
      .map(
        (c, i) =>
          `[${i}] ${c.name} | cat=${c.category} | indoor=${c.indoor} | price=${c.priceTier} | dist=${c.distanceMeters}m${c.cuisine ? ` | cuisine=${c.cuisine}` : ""}`
      )
      .join("\n");

    const llmResult = await callLlmJson<{
      title?: string;
      summary?: string;
      picks?: Array<{ index: number; role: string; whyItFits: string }>;
    }>(
      `You are SparkDate, an AI date planner. Select a cohesive 3-stop date itinerary using ONLY the candidate indices provided.
NEVER invent places. Return JSON:
{ "title": string, "summary": string, "picks": [{ "index": number, "role": string, "whyItFits": string }] }`,
      `Location: ${location.displayName}
Preferences: ${JSON.stringify(preferences)}
Weather: ${weather ? `${weather.conditionLabel}, ${weather.temperatureC}°C` : "Unknown"}
Candidates:
${indexedPrompt}`,
      keys
    );

    if (llmResult?.picks && llmResult.picks.length >= 2) {
      const validPicks = llmResult.picks
        .filter(
          (p) =>
            Number.isInteger(p.index) &&
            p.index >= 0 &&
            p.index < shortlist.length &&
            (!preferences.indoorOnly || shortlist[p.index].indoor)
        )
        .slice(0, 4);

      const uniqueIndices = new Set(validPicks.map((p) => p.index));
      if (uniqueIndices.size >= 2) {
        chosen.length = 0;
        llmReasons = {};
        validPicks.forEach((p, idx) => {
          chosen.push({
            candidate: shortlist[p.index],
            slot: arc[idx] ?? { role: p.role, categories: [], durationMinutes: 60 },
          });
          llmReasons[idx] = { role: p.role, whyItFits: p.whyItFits };
        });
        llmTitle = llmResult.title;
        llmSummary = llmResult.summary;
      }
    }
  }

  // Build timeline with real OSRM street-network walking routes (with Haversine fallback)
  const routeSegments = await Promise.all(
    chosen.map((item, i) => {
      if (i === 0) return Promise.resolve({ distanceMeters: 0, durationMinutes: 0 });
      const prev = chosen[i - 1].candidate;
      return getWalkingRoute(prev.lat, prev.lon, item.candidate.lat, item.candidate.lon);
    })
  );

  let currentMinutes = preferences.startHour * 60 + preferences.startMinute;
  let totalWalkMinutes = 0;
  const stops: PlannedStop[] = [];

  for (let i = 0; i < chosen.length; i++) {
    const { candidate, slot } = chosen[i];
    const seg = routeSegments[i];
    const distFromPrev = seg.distanceMeters;
    const walkFromPrev = seg.durationMinutes;

    if (i > 0) {
      currentMinutes += walkFromPrev;
      totalWalkMinutes += walkFromPrev;
    }

    const startTime = formatClock(currentMinutes);
    const endTime = formatClock(currentMinutes + slot.durationMinutes);
    currentMinutes += slot.durationMinutes;

    stops.push({
      order: i + 1,
      candidateId: candidate.id,
      source: candidate.source,
      kind: candidate.kind,
      name: candidate.name,
      category: candidate.category,
      roleInDate: llmReasons[i]?.role || slot.role,
      startTime,
      endTime,
      durationMinutes: slot.durationMinutes,
      walkMinutesFromPrev: walkFromPrev,
      distanceMetersFromPrev: distFromPrev,
      indoor: candidate.indoor,
      priceTier: candidate.priceTier,
      address: candidate.address,
      lat: candidate.lat,
      lon: candidate.lon,
      whyItFits:
        llmReasons[i]?.whyItFits || buildWhyItFits(candidate, preferences, weather),
      openingHours: candidate.openingHours,
      links: candidate.links,
    });
  }

  const cityLabel = location.city || location.query;
  const vibeLabel = preferences.vibe.slice(0, 2).join(" & ");

  const draftPlan: DatePlan = {
    version: 1,
    title: llmTitle || `${vibeLabel.charAt(0).toUpperCase() + vibeLabel.slice(1)} Date in ${cityLabel}`,
    summary:
      llmSummary ||
      `A ${stops.length}-stop ${vibeLabel} itinerary around ${cityLabel} (${preferences.budget} budget, ~${totalWalkMinutes} min total walking).`,
    location,
    weather,
    preferences,
    stops,
    totalEstimatedCost: estimateTotalCostLabel(stops),
    totalWalkMinutes,
    grounding: {
      totalStops: stops.length,
      verifiedStops: 0,
      allLinksVerified: false,
      rejectedUnverifiedCount: 0,
      sourcesUsed: [],
    },
    changesFromPrevious,
  };

  const verified = verifyDatePlanGrounding(draftPlan, candidates);

  // Grounding gate: if LLM draft had rejected stops or < 2 verified stops, retry pick deterministically
  if (verified.grounding.rejectedUnverifiedCount > 0 || verified.stops.length < Math.min(2, candidates.length)) {
    const retryStops: PlannedStop[] = [];
    const retryUsed = new Set<string>();
    let retryMins = preferences.startHour * 60 + preferences.startMinute;
    let retryWalk = 0;

    for (let i = 0; i < arc.length; i++) {
      const slot = arc[i];
      const prev = retryStops[retryStops.length - 1];
      const prevCand = prev ? candidates.find((c) => c.id === prev.candidateId) : undefined;
      const pick = pool
        .filter((c) => !retryUsed.has(c.id))
        .map((c) => ({
          candidate: c,
          score:
            scoreCandidate(c, slot.categories, preferences, weather, prevCand) -
            (previousStopIds?.has(c.id) ? 80 : 0),
        }))
        .sort((a, b) => b.score - a.score)[0]?.candidate;
      if (!pick) continue;
      retryUsed.add(pick.id);
      const dist = prevCand ? haversineDistanceMeters(prevCand.lat, prevCand.lon, pick.lat, pick.lon) : 0;
      const walk = prevCand ? estimateWalkMinutes(dist) : 0;
      if (prevCand) {
        retryMins += walk;
        retryWalk += walk;
      }
      retryStops.push({
        order: retryStops.length + 1,
        candidateId: pick.id,
        source: pick.source,
        kind: pick.kind,
        name: pick.name,
        category: pick.category,
        roleInDate: slot.role,
        startTime: formatClock(retryMins),
        endTime: formatClock(retryMins + slot.durationMinutes),
        durationMinutes: slot.durationMinutes,
        walkMinutesFromPrev: walk,
        distanceMetersFromPrev: dist,
        indoor: pick.indoor,
        priceTier: pick.priceTier,
        address: pick.address,
        lat: pick.lat,
        lon: pick.lon,
        whyItFits: buildWhyItFits(pick, preferences, weather),
        openingHours: pick.openingHours,
        links: pick.links,
      });
      retryMins += slot.durationMinutes;
    }

    return verifyDatePlanGrounding(
      {
        ...draftPlan,
        stops: retryStops,
        totalWalkMinutes: retryWalk,
        totalEstimatedCost: estimateTotalCostLabel(retryStops),
      },
      candidates
    );
  }

  return verified;
}
