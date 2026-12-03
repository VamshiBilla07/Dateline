import { ApiKeysOverride, BudgetTier, DatePreferences, VenueCategory } from "../types";
import { callLlmJson } from "./llm";

const BUDGET_ORDER: BudgetTier[] = ["free", "$", "$$", "$$$"];

export function extractLocationFromPrompt(prompt: string): string {
  const cleaned = prompt.trim();

  // Pattern 1: "I'm in <location>." or "in <location>," or "near <location>"
  const withCity = cleaned.match(
    /(?:i'm in|i am in|we're in|we are in|located in|in|near|around|visiting|at)\s+([A-Za-zÀ-ÿ0-9\s'-]+,\s*[A-Za-zÀ-ÿ0-9\s'-]{2,30}?)(?=\s*(?:\.|,|;|\n|looking|want|for|this|tonight|today|tomorrow|with|-|—|$))/i
  );
  if (withCity?.[1]) return withCity[1].trim().replace(/[,.;]+$/, "");

  const prepositional = cleaned.match(
    /(?:i'm in|i am in|we're in|we are in|located in|in|near|around|visiting|at)\s+([A-Za-zÀ-ÿ0-9\s,'-]{2,60}?)(?=\s*(?:\.|,|;|\n|looking|want|for|this|tonight|today|tomorrow|with|on\b|and\b|$))/i
  );
  if (prepositional?.[1]) {
    const candidate = prepositional[1].trim().replace(/[,.;]+$/, "");
    if (candidate.length >= 2) return candidate;
  }

  // Pattern 2: "<City/Neighborhood> - <rest>" or "<City/Neighborhood>: <rest>"
  const prefixSep = cleaned.match(/^([A-Za-zÀ-ÿ0-9\s,'-]{2,55}?)\s*(?:[-–—:]|\|)\s+/);
  if (prefixSep?.[1]) {
    return prefixSep[1].trim().replace(/[,.;]+$/, "");
  }

  // Fallback: take first clause before period or "looking for"
  const firstClause = cleaned.split(/\.|\blooking for\b|\bwant\b/i)[0]?.trim();
  return firstClause && firstClause.length <= 60 ? firstClause : cleaned.slice(0, 50);
}

function detectBudget(lower: string): BudgetTier {
  if (/\b(free|no money|zero budget|\$0)\b/.test(lower)) return "free";
  if (/\b(cheap|cheaper|budget|affordable|inexpensive|low cost|under \$?30|under \$?40|under \$?50)\b/.test(lower)) {
    return "$";
  }
  if (/\b(luxury|upscale|fancy|splurge|fine dining|expensive|high[- ]end|\$\$\$)\b/.test(lower)) {
    return "$$$";
  }
  return "$$";
}

function detectTime(lower: string): { startHour: number; startMinute: number } {
  const explicit = lower.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/);
  if (explicit) {
    let hour = parseInt(explicit[1], 10);
    const minute = explicit[2] ? parseInt(explicit[2], 10) : 0;
    if (explicit[3] === "pm" && hour < 12) hour += 12;
    if (explicit[3] === "am" && hour === 12) hour = 0;
    return { startHour: hour, startMinute: minute >= 30 ? 30 : 0 };
  }

  if (/\b(late night|late evening|nightcap|midnight)\b/.test(lower)) {
    return { startHour: 21, startMinute: 0 };
  }
  if (/\b(morning|brunch)\b/.test(lower)) {
    return { startHour: 10, startMinute: 30 };
  }
  if (/\b(afternoon|lunch|matinee)\b/.test(lower)) {
    return { startHour: 14, startMinute: 0 };
  }
  if (/\b(sunset|golden hour|early evening)\b/.test(lower)) {
    return { startHour: 17, startMinute: 30 };
  }
  // Default romantic/casual evening date
  return { startHour: 18, startMinute: 30 };
}

function detectVibesAndCategories(lower: string): {
  vibe: string[];
  preferredCategories: VenueCategory[];
} {
  const vibe: string[] = [];
  const preferredCategories: VenueCategory[] = [];

  const rules: Array<{
    pattern: RegExp;
    vibe: string;
    cats: VenueCategory[];
  }> = [
    { pattern: /\b(artsy|art|museum|gallery|culture|cultural)\b/, vibe: "artsy", cats: ["museum", "gallery", "theatre"] },
    { pattern: /\b(cozy|intimate|quiet|chill|relaxed|coffee|tea)\b/, vibe: "cozy", cats: ["cafe", "bookshop", "bar"] },
    { pattern: /\b(romantic|date night|anniversary|candlelight|wine)\b/, vibe: "romantic", cats: ["restaurant", "bar", "viewpoint"] },
    { pattern: /\b(foodie|dinner|ramen|sushi|tacos|pasta|food|eat)\b/, vibe: "foodie", cats: ["restaurant", "dessert"] },
    { pattern: /\b(active|fun|playful|games|bowling|escape|walk)\b/, vibe: "active", cats: ["activity", "park", "viewpoint"] },
    { pattern: /\b(music|jazz|concert|live|lively|drinks|cocktail)\b/, vibe: "lively", cats: ["music_venue", "bar", "event"] },
    { pattern: /\b(movie|film|cinema|show|theatre|theater)\b/, vibe: "cinema", cats: ["cinema", "theatre"] },
    { pattern: /\b(dessert|ice cream|gelato|sweet|bakery|pastry)\b/, vibe: "sweet", cats: ["dessert", "cafe"] },
  ];

  for (const r of rules) {
    if (r.pattern.test(lower)) {
      vibe.push(r.vibe);
      for (const c of r.cats) {
        if (!preferredCategories.includes(c)) preferredCategories.push(c);
      }
    }
  }

  if (vibe.length === 0) vibe.push("balanced", "romantic");
  return { vibe, preferredCategories };
}

export function deterministicParseInitialPrompt(prompt: string): DatePreferences {
  const lower = prompt.toLowerCase();
  const locationQuery = extractLocationFromPrompt(prompt);
  const budget = detectBudget(lower);
  const { startHour, startMinute } = detectTime(lower);
  const { vibe, preferredCategories } = detectVibesAndCategories(lower);

  const indoorOnly = /\b(indoor|indoors|inside|rainy|rain|cold|bad weather)\b/.test(lower);
  const outdoorPreferred = !indoorOnly && /\b(outdoor|outdoors|outside|park|stroll|scenic|sunset|picnic)\b/.test(lower);

  return {
    locationQuery,
    vibe,
    budget,
    indoorOnly,
    outdoorPreferred,
    startHour,
    startMinute,
    durationHours: 3.5,
    maxWalkMinutes: /\b(less walking|short walk|close by)\b/.test(lower) ? 10 : 18,
    avoidCategories: [],
    preferredCategories,
    rawPrompt: prompt,
  };
}

export async function parseInitialPrompt(
  prompt: string,
  keys?: ApiKeysOverride
): Promise<DatePreferences> {
  const fallback = deterministicParseInitialPrompt(prompt);

  const llmParsed = await callLlmJson<Partial<DatePreferences>>(
    `You extract structured date-planning preferences from a user's message.
Return ONLY JSON with keys:
- locationQuery (string: city/neighborhood/place, e.g. "Shoreditch, London")
- vibe (string[], e.g. ["cozy", "artsy"])
- budget ("free" | "$" | "$$" | "$$$")
- indoorOnly (boolean)
- outdoorPreferred (boolean)
- startHour (integer 0-23)
- startMinute (0 or 30)
- durationHours (number, default 3.5)
- preferredCategories (array of: "cafe","restaurant","bar","museum","gallery","park","viewpoint","cinema","theatre","music_venue","dessert","bookshop","activity","landmark","event")`,
    prompt,
    keys
  );

  if (!llmParsed || !llmParsed.locationQuery) {
    return fallback;
  }

  return {
    ...fallback,
    locationQuery: llmParsed.locationQuery.trim() || fallback.locationQuery,
    vibe: Array.isArray(llmParsed.vibe) && llmParsed.vibe.length > 0 ? llmParsed.vibe : fallback.vibe,
    budget: BUDGET_ORDER.includes(llmParsed.budget as BudgetTier)
      ? (llmParsed.budget as BudgetTier)
      : fallback.budget,
    indoorOnly: typeof llmParsed.indoorOnly === "boolean" ? llmParsed.indoorOnly : fallback.indoorOnly,
    outdoorPreferred:
      typeof llmParsed.outdoorPreferred === "boolean"
        ? llmParsed.outdoorPreferred
        : fallback.outdoorPreferred,
    startHour:
      typeof llmParsed.startHour === "number" && llmParsed.startHour >= 0 && llmParsed.startHour <= 23
        ? Math.floor(llmParsed.startHour)
        : fallback.startHour,
    startMinute: llmParsed.startMinute === 30 ? 30 : fallback.startMinute,
    durationHours:
      typeof llmParsed.durationHours === "number" && llmParsed.durationHours >= 1
        ? llmParsed.durationHours
        : fallback.durationHours,
    preferredCategories: Array.isArray(llmParsed.preferredCategories)
      ? llmParsed.preferredCategories
      : fallback.preferredCategories,
  };
}

export interface RefinementResult {
  nextPrefs: DatePreferences;
  changes: string[];
  locationChanged: boolean;
  swapStopIndex?: number;
}

export function deterministicApplyRefinement(
  current: DatePreferences,
  reply: string
): RefinementResult {
  const lower = reply.toLowerCase();
  const next: DatePreferences = {
    ...current,
    vibe: [...current.vibe],
    avoidCategories: [...current.avoidCategories],
    preferredCategories: [...current.preferredCategories],
  };
  const changes: string[] = [];
  let locationChanged = false;
  let swapStopIndex: number | undefined;

  // Location change
  const locChangeMatch = reply.match(
    /(?:move to|switch to|change location to|try|go to|instead in|in)\s+([A-Z][A-Za-zÀ-ÿ0-9\s,'-]{2,45})/
  );
  if (
    locChangeMatch?.[1] &&
    /\b(move to|switch to|change location|different area|neighborhood)\b/i.test(reply)
  ) {
    next.locationQuery = locChangeMatch[1].trim();
    locationChanged = true;
    changes.push(`Changed location to ${next.locationQuery}`);
  }

  // Budget adjustments
  if (/\b(cheaper|more affordable|less expensive|budget|save money|too pricey|too expensive)\b/.test(lower)) {
    const idx = BUDGET_ORDER.indexOf(next.budget);
    const nextIdx = Math.max(0, idx - 1);
    if (nextIdx !== idx) {
      next.budget = BUDGET_ORDER[nextIdx];
      changes.push(`Lowered budget to ${next.budget}`);
    } else {
      next.budget = "free";
      changes.push("Prioritized free & ultra-budget spots");
    }
  } else if (/\b(free|no cost)\b/.test(lower)) {
    next.budget = "free";
    changes.push("Set budget to free");
  } else if (/\b(fancier|upscale|nicer|splurge|more expensive|higher end)\b/.test(lower)) {
    const idx = BUDGET_ORDER.indexOf(next.budget);
    const nextIdx = Math.min(BUDGET_ORDER.length - 1, idx + 1);
    next.budget = BUDGET_ORDER[nextIdx];
    changes.push(`Upgraded budget to ${next.budget}`);
  }

  // Indoor / Outdoor
  if (/\b(indoor|indoors|inside|rain|raining|cold|warm inside)\b/.test(lower)) {
    next.indoorOnly = true;
    next.outdoorPreferred = false;
    changes.push("Switched to indoor-only venues");
  } else if (/\b(outdoor|outdoors|outside|fresh air|park|walk)\b/.test(lower)) {
    next.indoorOnly = false;
    next.outdoorPreferred = true;
    changes.push("Prioritized outdoor-friendly stops");
  }

  // Time shifts
  if (/\b(later|evening|night|push back|after work|nightcap)\b/.test(lower)) {
    const bumped = Math.min(22, Math.max(20, current.startHour + 2));
    if (bumped !== current.startHour) {
      next.startHour = bumped;
      next.startMinute = 0;
      changes.push(`Shifted start time later to ${String(bumped).padStart(2, "0")}:00`);
    }
  } else if (/\b(earlier|afternoon|daytime|sooner|morning)\b/.test(lower)) {
    const earlier = Math.max(10, current.startHour - 2);
    if (earlier !== current.startHour) {
      next.startHour = earlier;
      next.startMinute = 0;
      changes.push(`Shifted start time earlier to ${String(earlier).padStart(2, "0")}:00`);
    }
  }

  // Walking distance
  if (/\b(less walking|closer|shorter walk|tired|heels)\b/.test(lower)) {
    next.maxWalkMinutes = 8;
    changes.push("Tightened walking radius to <= 8 min between stops");
  }

  // Swap specific stop
  const swapMatch = lower.match(/\b(?:swap|replace|change)\s+(?:stop\s*)?(#?1|#?2|#?3|#?4|first|second|third)\b/);
  if (swapMatch) {
    const token = swapMatch[1].replace("#", "");
    const map: Record<string, number> = { first: 0, "1": 0, second: 1, "2": 1, third: 2, "3": 2, "4": 3 };
    if (token in map) {
      swapStopIndex = map[token];
      changes.push(`Replacing stop #${swapStopIndex + 1}`);
    }
  }

  // Additional vibes / categories
  const { vibe, preferredCategories } = detectVibesAndCategories(lower);
  for (const c of preferredCategories) {
    if (!next.preferredCategories.includes(c)) {
      next.preferredCategories.unshift(c);
    }
  }
  if (preferredCategories.length > 0 && changes.length === 0) {
    changes.push(`Added preference for ${preferredCategories.slice(0, 2).join(", ")}`);
  }
  if (vibe.length > 0 && !vibe.every((v) => next.vibe.includes(v))) {
    next.vibe = Array.from(new Set([...vibe, ...next.vibe])).slice(0, 4);
  }

  if (changes.length === 0) {
    changes.push(`Refined plan based on: "${reply.trim()}"`);
  }

  return { nextPrefs: next, changes, locationChanged, swapStopIndex };
}

export async function applyRefinement(
  current: DatePreferences,
  reply: string,
  keys?: ApiKeysOverride
): Promise<RefinementResult> {
  const det = deterministicApplyRefinement(current, reply);

  const llm = await callLlmJson<{
    budget?: BudgetTier;
    indoorOnly?: boolean;
    outdoorPreferred?: boolean;
    startHour?: number;
    maxWalkMinutes?: number;
    preferredCategories?: VenueCategory[];
    locationQuery?: string;
    changes?: string[];
  }>(
    `You update date-planning preferences based on a user's follow-up request.
Current preferences: ${JSON.stringify(current)}
Return ONLY JSON with the updated fields (budget, indoorOnly, outdoorPreferred, startHour, maxWalkMinutes, preferredCategories, locationQuery) and a "changes" array of short human-readable descriptions of what changed.`,
    reply,
    keys
  );

  if (!llm) return det;

  const nextPrefs: DatePreferences = {
    ...det.nextPrefs,
    budget: BUDGET_ORDER.includes(llm.budget as BudgetTier)
      ? (llm.budget as BudgetTier)
      : det.nextPrefs.budget,
    indoorOnly: typeof llm.indoorOnly === "boolean" ? llm.indoorOnly : det.nextPrefs.indoorOnly,
    outdoorPreferred:
      typeof llm.outdoorPreferred === "boolean"
        ? llm.outdoorPreferred
        : det.nextPrefs.outdoorPreferred,
    startHour:
      typeof llm.startHour === "number" && llm.startHour >= 0 && llm.startHour <= 23
        ? Math.floor(llm.startHour)
        : det.nextPrefs.startHour,
    maxWalkMinutes:
      typeof llm.maxWalkMinutes === "number" && llm.maxWalkMinutes >= 3
        ? llm.maxWalkMinutes
        : det.nextPrefs.maxWalkMinutes,
    preferredCategories:
      Array.isArray(llm.preferredCategories) && llm.preferredCategories.length > 0
        ? llm.preferredCategories
        : det.nextPrefs.preferredCategories,
    locationQuery: llm.locationQuery?.trim() || det.nextPrefs.locationQuery,
  };

  return {
    nextPrefs,
    changes: Array.isArray(llm.changes) && llm.changes.length > 0 ? llm.changes : det.changes,
    locationChanged:
      nextPrefs.locationQuery.toLowerCase() !== current.locationQuery.toLowerCase(),
    swapStopIndex: det.swapStopIndex,
  };
}
