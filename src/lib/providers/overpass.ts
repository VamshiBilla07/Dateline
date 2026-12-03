import { buildGoogleMapsCoordsUrl, haversineDistanceMeters, sanitizeHttpUrl } from "../geo";
import { BudgetTier, RealCandidate, VenueCategory, VerifiedLink } from "../types";

const OVERPASS_MIRRORS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

interface OverpassElement {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

const AMENITY_TO_CATEGORY: Record<string, VenueCategory> = {
  restaurant: "restaurant",
  cafe: "cafe",
  bar: "bar",
  pub: "bar",
  wine_bar: "bar",
  cocktail_bar: "bar",
  cinema: "cinema",
  theatre: "theatre",
  arts_centre: "gallery",
  ice_cream: "dessert",
  music_venue: "music_venue",
  nightclub: "music_venue",
};

const TOURISM_TO_CATEGORY: Record<string, VenueCategory> = {
  museum: "museum",
  gallery: "gallery",
  viewpoint: "viewpoint",
  attraction: "landmark",
};

const LEISURE_TO_CATEGORY: Record<string, VenueCategory> = {
  park: "park",
  garden: "park",
  bowling_alley: "activity",
  escape_game: "activity",
};

function classifyElement(tags: Record<string, string>): {
  category: VenueCategory;
  rawCategory: string;
  indoor: boolean;
  priceTier: BudgetTier;
} | null {
  let category: VenueCategory | undefined;
  let rawCategory = "";

  if (tags.amenity && AMENITY_TO_CATEGORY[tags.amenity]) {
    category = AMENITY_TO_CATEGORY[tags.amenity];
    rawCategory = tags.amenity;
  } else if (tags.tourism && TOURISM_TO_CATEGORY[tags.tourism]) {
    category = TOURISM_TO_CATEGORY[tags.tourism];
    rawCategory = tags.tourism;
  } else if (tags.leisure && LEISURE_TO_CATEGORY[tags.leisure]) {
    category = LEISURE_TO_CATEGORY[tags.leisure];
    rawCategory = tags.leisure;
  } else if (tags.shop === "books") {
    category = "bookshop";
    rawCategory = "bookshop";
  } else if (tags.shop === "bakery" || tags.shop === "pastry" || tags.shop === "chocolate") {
    category = "dessert";
    rawCategory = tags.shop;
  }

  if (!category) return null;

  // Determine indoor/outdoor
  let indoor = true;
  if (tags.indoor === "no" || tags.outdoor_seating === "only") {
    indoor = false;
  } else if (category === "park" || category === "viewpoint") {
    indoor = false;
  } else if (tags.indoor === "yes") {
    indoor = true;
  }

  // Estimate price tier from OSM tags and venue type
  let priceTier: BudgetTier = "$$";
  if (category === "park" || category === "viewpoint" || category === "landmark") {
    priceTier = "free";
  } else if (
    category === "cafe" ||
    category === "dessert" ||
    category === "bookshop" ||
    tags.cuisine?.includes("coffee") ||
    tags.cuisine?.includes("ice_cream")
  ) {
    priceTier = "$";
  } else if (category === "museum" || category === "gallery") {
    priceTier = tags.fee === "no" ? "free" : "$";
  } else if (category === "theatre" || category === "music_venue") {
    priceTier = "$$";
  } else if (
    tags.cuisine?.includes("fine_dining") ||
    tags.stars ||
    tags.michelin
  ) {
    priceTier = "$$$";
  }

  return { category, rawCategory, indoor, priceTier };
}

function formatAddress(tags: Record<string, string>): string | undefined {
  const street = [tags["addr:housenumber"], tags["addr:street"]]
    .filter(Boolean)
    .join(" ");
  const parts = [street, tags["addr:suburb"] || tags["addr:city"]].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : undefined;
}

function buildLinks(
  el: OverpassElement,
  tags: Record<string, string>,
  lat: number,
  lon: number,
  name: string
): VerifiedLink[] {
  const links: VerifiedLink[] = [];

  const official = sanitizeHttpUrl(
    tags.website || tags["contact:website"] || tags.url
  );
  if (official) {
    links.push({ label: "Official Website", url: official, kind: "official" });
  }

  links.push({
    label: "OpenStreetMap",
    url: `https://www.openstreetmap.org/${el.type}/${el.id}`,
    kind: "osm",
  });

  links.push({
    label: "Google Maps",
    url: buildGoogleMapsCoordsUrl(lat, lon, name),
    kind: "maps",
  });

  return links;
}

function buildOverpassQuery(lat: number, lon: number, radiusMeters: number): string {
  return `
[out:json][timeout:12];
(
  nwr["amenity"~"^(restaurant|cafe|bar|pub|wine_bar|cocktail_bar|cinema|theatre|arts_centre|ice_cream|music_venue|nightclub)$"]["name"](around:${radiusMeters},${lat},${lon});
  nwr["tourism"~"^(museum|gallery|viewpoint|attraction)$"]["name"](around:${radiusMeters},${lat},${lon});
  nwr["leisure"~"^(park|garden|bowling_alley|escape_game)$"]["name"](around:${radiusMeters},${lat},${lon});
  nwr["shop"~"^(books|bakery|pastry|chocolate)$"]["name"](around:${radiusMeters},${lat},${lon});
);
out center 180;
`.trim();
}

export async function fetchOverpassVenues(
  lat: number,
  lon: number,
  radiusMeters = 2200
): Promise<RealCandidate[]> {
  const query = buildOverpassQuery(lat, lon, radiusMeters);

  let elements: OverpassElement[] = [];
  let lastError: unknown;

  for (const endpoint of OVERPASS_MIRRORS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": "SparkDatePlanner/1.0",
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller.signal,
      });

      if (!res.ok) {
        lastError = new Error(`Overpass ${endpoint} HTTP ${res.status}`);
        continue;
      }

      const json = (await res.json()) as { elements?: OverpassElement[] };
      elements = json.elements ?? [];
      break;
    } catch (err) {
      lastError = err;
    } finally {
      clearTimeout(timer);
    }
  }

  if (elements.length === 0 && lastError) {
    // Return empty rather than crashing so Wikipedia / other providers can still contribute
    return [];
  }

  const seenNames = new Set<string>();
  const candidates: RealCandidate[] = [];

  for (const el of elements) {
    const tags = el.tags ?? {};
    const name = tags.name?.trim();
    if (!name) continue;

    const elLat = el.lat ?? el.center?.lat;
    const elLon = el.lon ?? el.center?.lon;
    if (elLat === undefined || elLon === undefined) continue;

    const classified = classifyElement(tags);
    if (!classified) continue;

    const dedupeKey = `${name.toLowerCase()}::${classified.category}`;
    if (seenNames.has(dedupeKey)) continue;
    seenNames.add(dedupeKey);

    const distanceMeters = haversineDistanceMeters(lat, lon, elLat, elLon);
    const derivedTags: string[] = [classified.rawCategory];
    if (tags.cuisine) derivedTags.push(...tags.cuisine.split(";").map((s) => s.trim()));
    if (tags.outdoor_seating === "yes") derivedTags.push("outdoor_seating");
    if (tags["diet:vegan"] === "yes" || tags["diet:vegan"] === "only") derivedTags.push("vegan");
    if (tags["diet:vegetarian"] === "yes" || tags["diet:vegetarian"] === "only") derivedTags.push("vegetarian");

    candidates.push({
      id: `osm:${el.type}/${el.id}`,
      source: "openstreetmap",
      kind: "venue",
      name,
      category: classified.category,
      rawCategory: classified.rawCategory,
      cuisine: tags.cuisine,
      address: formatAddress(tags),
      lat: elLat,
      lon: elLon,
      distanceMeters,
      indoor: classified.indoor,
      priceTier: classified.priceTier,
      openingHours: tags.opening_hours,
      links: buildLinks(el, tags, elLat, elLon, name),
      tags: derivedTags,
    });
  }

  return candidates.sort((a, b) => a.distanceMeters - b.distanceMeters);
}
