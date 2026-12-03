import { buildGoogleMapsCoordsUrl, haversineDistanceMeters, sanitizeHttpUrl } from "../geo";
import { BudgetTier, RealCandidate, VenueCategory, VerifiedLink } from "../types";

export async function fetchTicketmasterEvents(
  lat: number,
  lon: number,
  apiKey?: string,
  radiusKm = 15
): Promise<RealCandidate[]> {
  if (!apiKey) return [];

  const url = new URL("https://app.ticketmaster.com/discovery/v2/events.json");
  url.searchParams.set("apikey", apiKey);
  url.searchParams.set("latlong", `${lat},${lon}`);
  url.searchParams.set("radius", String(radiusKm));
  url.searchParams.set("unit", "km");
  url.searchParams.set("size", "15");
  url.searchParams.set("sort", "date,asc");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);

  try {
    const res = await fetch(url.toString(), { signal: controller.signal });
    if (!res.ok) return [];

    const data = (await res.json()) as {
      _embedded?: {
        events?: Array<{
          id: string;
          name: string;
          url?: string;
          dates?: { start?: { dateTime?: string; localDate?: string; localTime?: string } };
          priceRanges?: Array<{ min?: number; max?: number; currency?: string }>;
          classifications?: Array<{ segment?: { name?: string }; genre?: { name?: string } }>;
          _embedded?: {
            venues?: Array<{
              name?: string;
              address?: { line1?: string };
              city?: { name?: string };
              location?: { latitude?: string; longitude?: string };
            }>;
          };
        }>;
      };
    };

    const events = data._embedded?.events ?? [];
    const results: RealCandidate[] = [];

    for (const ev of events) {
      const venue = ev._embedded?.venues?.[0];
      const evLat = venue?.location?.latitude ? parseFloat(venue.location.latitude) : lat;
      const evLon = venue?.location?.longitude ? parseFloat(venue.location.longitude) : lon;

      const ticketUrl = sanitizeHttpUrl(ev.url);
      if (!ticketUrl) continue;

      const links: VerifiedLink[] = [
        { label: "Tickets / Event Page", url: ticketUrl, kind: "tickets" },
        {
          label: "Google Maps",
          url: buildGoogleMapsCoordsUrl(evLat, evLon, venue?.name || ev.name),
          kind: "maps",
        },
      ];

      const minPrice = ev.priceRanges?.[0]?.min;
      let priceTier: BudgetTier = "$$";
      if (minPrice !== undefined) {
        if (minPrice === 0) priceTier = "free";
        else if (minPrice < 25) priceTier = "$";
        else if (minPrice > 80) priceTier = "$$$";
      }

      const segment = ev.classifications?.[0]?.segment?.name ?? "Event";
      const genre = ev.classifications?.[0]?.genre?.name;

      results.push({
        id: `tm:${ev.id}`,
        source: "ticketmaster",
        kind: "event",
        name: venue?.name ? `${ev.name} @ ${venue.name}` : ev.name,
        category: "event",
        rawCategory: genre ? `${segment} (${genre})` : segment,
        description: genre ? `Live ${segment.toLowerCase()} — ${genre}` : `Live ${segment.toLowerCase()}`,
        address: [venue?.address?.line1, venue?.city?.name].filter(Boolean).join(", ") || undefined,
        lat: evLat,
        lon: evLon,
        distanceMeters: haversineDistanceMeters(lat, lon, evLat, evLon),
        indoor: true,
        priceTier,
        startTimeIso: ev.dates?.start?.dateTime,
        links,
        tags: ["event", "live", segment.toLowerCase(), ...(genre ? [genre.toLowerCase()] : [])],
      });
    }

    return results;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchGooglePlacesVenues(
  lat: number,
  lon: number,
  apiKey?: string,
  radiusMeters = 2000
): Promise<RealCandidate[]> {
  if (!apiKey) return [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);

  try {
    const res = await fetch("https://places.googleapis.com/v1/places:searchNearby", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask":
          "places.id,places.displayName,places.formattedAddress,places.location,places.types,places.priceLevel,places.rating,places.websiteUri,places.googleMapsUri",
      },
      body: JSON.stringify({
        includedTypes: [
          "restaurant",
          "cafe",
          "bar",
          "museum",
          "art_gallery",
          "park",
          "movie_theater",
        ],
        maxResultCount: 20,
        locationRestriction: {
          circle: {
            center: { latitude: lat, longitude: lon },
            radius: radiusMeters,
          },
        },
      }),
      signal: controller.signal,
    });

    if (!res.ok) return [];

    const data = (await res.json()) as {
      places?: Array<{
        id: string;
        displayName?: { text?: string };
        formattedAddress?: string;
        location?: { latitude: number; longitude: number };
        types?: string[];
        priceLevel?: string;
        rating?: number;
        websiteUri?: string;
        googleMapsUri?: string;
      }>;
    };

    const places = data.places ?? [];
    const results: RealCandidate[] = [];

    for (const p of places) {
      const name = p.displayName?.text;
      if (!name || !p.location) continue;

      const primaryType = p.types?.[0] ?? "restaurant";
      let category: VenueCategory = "restaurant";
      if (primaryType === "cafe") category = "cafe";
      else if (primaryType === "bar") category = "bar";
      else if (primaryType === "museum") category = "museum";
      else if (primaryType === "art_gallery") category = "gallery";
      else if (primaryType === "park") category = "park";
      else if (primaryType === "movie_theater") category = "cinema";

      let priceTier: BudgetTier = "$$";
      if (p.priceLevel === "PRICE_LEVEL_FREE") priceTier = "free";
      else if (p.priceLevel === "PRICE_LEVEL_INEXPENSIVE") priceTier = "$";
      else if (p.priceLevel === "PRICE_LEVEL_EXPENSIVE" || p.priceLevel === "PRICE_LEVEL_VERY_EXPENSIVE") {
        priceTier = "$$$";
      }

      const links: VerifiedLink[] = [];
      const official = sanitizeHttpUrl(p.websiteUri);
      if (official) links.push({ label: "Official Website", url: official, kind: "official" });
      const maps = sanitizeHttpUrl(p.googleMapsUri) || buildGoogleMapsCoordsUrl(p.location.latitude, p.location.longitude, name);
      links.push({ label: "Google Maps", url: maps, kind: "maps" });

      results.push({
        id: `gplaces:${p.id}`,
        source: "google_places",
        kind: "venue",
        name,
        category,
        rawCategory: primaryType,
        address: p.formattedAddress,
        lat: p.location.latitude,
        lon: p.location.longitude,
        distanceMeters: haversineDistanceMeters(lat, lon, p.location.latitude, p.location.longitude),
        indoor: category !== "park",
        priceTier,
        rating: p.rating,
        links,
        tags: p.types ?? [primaryType],
      });
    }

    return results;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}
