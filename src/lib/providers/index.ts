import { ApiKeysOverride, GeoLocation, RealCandidate, WeatherSnapshot } from "../types";
import { fetchGooglePlacesVenues, fetchTicketmasterEvents } from "./events";
import { fetchGeminiGroundedEvents } from "./geminiEvents";
import { geocodeLocation } from "./nominatim";
import { fetchOverpassVenues } from "./overpass";
import { fetchPhotonVenues } from "./photon";
import { fetchWeather } from "./weather";

export interface GroundedRetrievalResult {
  location: GeoLocation;
  weather?: WeatherSnapshot;
  candidates: RealCandidate[];
}

const CANDIDATE_TTL_MS = 1000 * 60 * 15; // 15-minute candidate cache (TTL)
const retrievalCache = new Map<
  string,
  { value: GroundedRetrievalResult; expiresAt: number }
>();

export async function retrieveGroundedData(
  locationQuery: string,
  keys?: ApiKeysOverride
): Promise<GroundedRetrievalResult> {
  const cacheKey = locationQuery.trim().toLowerCase();
  const hasCustomKeys = Boolean(
    keys?.ticketmasterApiKey || keys?.googlePlacesApiKey || keys?.geminiApiKey
  );
  if (!hasCustomKeys) {
    const cached = retrievalCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now() && cached.value.candidates.length > 0) {
      return cached.value;
    }
  }

  const location = await geocodeLocation(locationQuery);
  if (!location) {
    throw new Error(
      `Could not find location "${locationQuery}". Try adding a city or neighborhood (e.g., "Shoreditch, London" or "Shibuya, Tokyo").`
    );
  }

  const tmKey = keys?.ticketmasterApiKey || process.env.TICKETMASTER_API_KEY;
  const gpKey = keys?.googlePlacesApiKey || process.env.GOOGLE_PLACES_API_KEY;
  const geminiKey = keys?.geminiApiKey || process.env.GEMINI_API_KEY;

  const [weather, osmInitial, photonVenues, tmEvents, gpVenues, geminiEvents] =
    await Promise.all([
      fetchWeather(location.lat, location.lon),
      fetchOverpassVenues(location.lat, location.lon, 2200),
      fetchPhotonVenues(location.lat, location.lon, 4500),
      fetchTicketmasterEvents(location.lat, location.lon, tmKey),
      fetchGooglePlacesVenues(location.lat, location.lon, gpKey),
      fetchGeminiGroundedEvents(location, geminiKey),
    ]);

  let osm = osmInitial;
  if (osm.length < 8 && photonVenues.length < 8) {
    const wider = await fetchOverpassVenues(location.lat, location.lon, 5500);
    if (wider.length > osm.length) {
      osm = wider;
    }
  }

  // Merge and deduplicate (prefer google_places > ticketmaster > gemini_search > overpass > photon)
  const merged: RealCandidate[] = [];
  const seen = new Set<string>();

  for (const list of [tmEvents, geminiEvents, gpVenues, osm, photonVenues]) {
    for (const item of list) {
      const key = item.name.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (!key || seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
  }

  const result: GroundedRetrievalResult = {
    location,
    weather,
    candidates: merged,
  };

  if (!hasCustomKeys && merged.length > 0) {
    retrievalCache.set(cacheKey, {
      value: result,
      expiresAt: Date.now() + CANDIDATE_TTL_MS,
    });
  }

  return result;
}
