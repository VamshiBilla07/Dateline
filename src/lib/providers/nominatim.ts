import { GeoLocation } from "../types";

const USER_AGENT = "SparkDatePlanner/1.0 (https://github.com/spark-date-planner)";

interface CacheEntry {
  value: GeoLocation;
  expiresAt: number;
}

const geoCache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 1000 * 60 * 60; // 1 hour

export async function geocodeLocation(query: string): Promise<GeoLocation | null> {
  const normalized = query.trim();
  if (!normalized) return null;

  const cacheKey = normalized.toLowerCase();
  const cached = geoCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", normalized);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("limit", "1");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(url.toString(), {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json",
      },
      signal: controller.signal,
    });

    if (!res.ok) {
      throw new Error(`Nominatim HTTP ${res.status}`);
    }

    const data = (await res.json()) as Array<{
      lat: string;
      lon: string;
      display_name: string;
      address?: {
        country_code?: string;
        city?: string;
        town?: string;
        village?: string;
        suburb?: string;
      };
    }>;

    if (!Array.isArray(data) || data.length === 0) {
      return null;
    }

    const top = data[0];
    const location: GeoLocation = {
      query: normalized,
      displayName: top.display_name,
      lat: parseFloat(top.lat),
      lon: parseFloat(top.lon),
      countryCode: top.address?.country_code?.toUpperCase(),
      city:
        top.address?.city ||
        top.address?.town ||
        top.address?.village ||
        top.address?.suburb,
    };

    geoCache.set(cacheKey, {
      value: location,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });

    return location;
  } finally {
    clearTimeout(timer);
  }
}
