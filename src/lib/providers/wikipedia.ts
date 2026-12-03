import { buildGoogleMapsCoordsUrl, haversineDistanceMeters } from "../geo";
import { RealCandidate, VenueCategory } from "../types";

interface WikiGeoItem {
  pageid: number;
  title: string;
  lat: number;
  lon: number;
  dist: number;
}

function inferWikiCategory(title: string): {
  category: VenueCategory;
  indoor: boolean;
} {
  const lower = title.toLowerCase();
  if (lower.includes("museum")) return { category: "museum", indoor: true };
  if (lower.includes("gallery") || lower.includes("art")) {
    return { category: "gallery", indoor: true };
  }
  if (lower.includes("theatre") || lower.includes("theater") || lower.includes("opera")) {
    return { category: "theatre", indoor: true };
  }
  if (lower.includes("park") || lower.includes("garden") || lower.includes("square")) {
    return { category: "park", indoor: false };
  }
  if (lower.includes("bridge") || lower.includes("tower") || lower.includes("view")) {
    return { category: "viewpoint", indoor: false };
  }
  return { category: "landmark", indoor: false };
}

export async function fetchWikipediaLandmarks(
  lat: number,
  lon: number,
  radiusMeters = 2500
): Promise<RealCandidate[]> {
  const url = new URL("https://en.wikipedia.org/w/api.php");
  url.searchParams.set("action", "query");
  url.searchParams.set("list", "geosearch");
  url.searchParams.set("gscoord", `${lat}|${lon}`);
  url.searchParams.set("gsradius", String(Math.min(radiusMeters, 10000)));
  url.searchParams.set("gslimit", "20");
  url.searchParams.set("format", "json");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);

  try {
    const res = await fetch(url.toString(), {
      headers: { "User-Agent": "SparkDatePlanner/1.0" },
      signal: controller.signal,
    });
    if (!res.ok) return [];

    const data = (await res.json()) as {
      query?: { geosearch?: WikiGeoItem[] };
    };
    const items = data.query?.geosearch ?? [];

    return items.map((item) => {
      const { category, indoor } = inferWikiCategory(item.title);
      return {
        id: `wiki:${item.pageid}`,
        source: "wikipedia",
        kind: "venue",
        name: item.title,
        category,
        rawCategory: "wikipedia_landmark",
        lat: item.lat,
        lon: item.lon,
        distanceMeters:
          item.dist ?? haversineDistanceMeters(lat, lon, item.lat, item.lon),
        indoor,
        priceTier: category === "museum" || category === "theatre" ? "$" : "free",
        links: [
          {
            label: "Wikipedia",
            url: `https://en.wikipedia.org/?curid=${item.pageid}`,
            kind: "wikipedia",
          },
          {
            label: "Google Maps",
            url: buildGoogleMapsCoordsUrl(item.lat, item.lon, item.title),
            kind: "maps",
          },
        ],
        tags: ["landmark", "cultural", "wikipedia"],
      };
    });
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}
