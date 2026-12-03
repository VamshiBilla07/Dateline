import { sanitizeHttpUrl } from "../geo";
import { DatePlan, PlannedStop, ProviderSource, RealCandidate } from "../types";

/**
 * Strictly verifies that every stop in a DatePlan is 100% grounded in the
 * retrieved RealCandidate pool and that every link is an exact, valid HTTP(S) URL
 * from the candidate record. Any ungrounded stop or unverified link is rejected.
 */
export function verifyDatePlanGrounding(
  plan: DatePlan,
  candidates: RealCandidate[]
): DatePlan {
  const byId = new Map<string, RealCandidate>();
  for (const c of candidates) {
    byId.set(c.id, c);
  }

  const verifiedStops: PlannedStop[] = [];
  let rejectedUnverifiedCount = 0;
  const sourcesSet = new Set<ProviderSource>();
  let allLinksVerified = true;

  for (const stop of plan.stops) {
    const sourceRecord = byId.get(stop.candidateId);
    if (!sourceRecord) {
      rejectedUnverifiedCount++;
      continue;
    }

    const allowedUrls = new Set(sourceRecord.links.map((l) => l.url));
    const verifiedLinks = sourceRecord.links.filter((l) => {
      const clean = sanitizeHttpUrl(l.url);
      return Boolean(clean && allowedUrls.has(l.url));
    });

    if (verifiedLinks.length === 0) {
      allLinksVerified = false;
      rejectedUnverifiedCount++;
      continue;
    }

    sourcesSet.add(sourceRecord.source);

    // Hydrate canonical fields from the verified source record so nothing can be fabricated
    verifiedStops.push({
      ...stop,
      order: verifiedStops.length + 1,
      candidateId: sourceRecord.id,
      source: sourceRecord.source,
      kind: sourceRecord.kind,
      name: sourceRecord.name,
      category: sourceRecord.category,
      indoor: sourceRecord.indoor,
      priceTier: sourceRecord.priceTier,
      address: sourceRecord.address,
      lat: sourceRecord.lat,
      lon: sourceRecord.lon,
      openingHours: sourceRecord.openingHours,
      links: verifiedLinks,
    });
  }

  return {
    ...plan,
    stops: verifiedStops,
    grounding: {
      totalStops: verifiedStops.length,
      verifiedStops: verifiedStops.length,
      allLinksVerified: allLinksVerified && verifiedStops.length > 0,
      rejectedUnverifiedCount,
      sourcesUsed: Array.from(sourcesSet),
    },
  };
}
