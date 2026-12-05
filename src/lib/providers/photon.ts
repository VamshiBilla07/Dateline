import { buildGoogleMapsCoordsUrl, haversineDistanceMeters } from "../geo";
import { BudgetTier, RealCandidate, VenueCategory } from "../types";

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    osm_id?: number;
    osm_type?: "N" | "W" | "R";
    osm_key?: string;
    osm_value?: string;
    name?: string;
    street?: string;
    housenumber?: string;
    city?: string;
    district?: string;
    country?: string;
  };
}

const PHOTON_QUERIES: Array<{
  q: string;
  category: VenueCategory;
  indoor: boolean;
  priceTier: BudgetTier;
}> = [
  { q: "restaurant", category: "restaurant", indoor: true, priceTier: "$$" },
  { q: "cafe", category: "cafe", indoor: true, priceTier: "$" },
  { q: "bar", category: "bar", indoor: true, priceTier: "$$" },
  { q: "museum", category: "museum", indoor: true, priceTier: "$" },
  { q: "park", category: "park", indoor: false, priceTier: "free" },
  { q: "cinema", category: "cinema", indoor: true, priceTier: "$$" },
];

function osmTypePath(t?: "N" | "W" | "R"): "node" | "way" | "relation" {
  if (t === "W") return "way";
  if (t === "R") return "relation";
  return "node";
}

/**
 * Fast global POI discovery backed by Komoot Photon (OpenStreetMap index).
 * Runs around (lat, lon) in ~200-500ms with no API key required.
 */
export async function fetchPhotonVenues(
  lat: number,
  lon: number,
  maxRadiusMeters = 4500
): Promise<RealCandidate[]> {
  const requests = PHOTON_QUERIES.map(async (spec) => {
    const url = new URL("https://photon.komoot.io/api/");
    url.searchParams.set("q", spec.q);
    url.searchParams.set("lat", String(lat));
    url.searchParams.set("lon", String(lon));
    url.searchParams.set("limit", "10");
    url.searchParams.set("lang", "en");

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);

    try {
      const res = await fetch(url.toString(), {
        headers: { "User-Agent": "DatelinePlanner/1.0" },
        signal: controller.signal,
      });
      if (!res.ok) return [];

      const data = (await res.json()) as { features?: PhotonFeature[] };
      const features = data.features ?? [];
      const items: RealCandidate[] = [];

      for (const f of features) {
        const coords = f.geometry?.coordinates;
        const props = f.properties;
        const name = props?.name?.trim();
        if (!coords || !props?.osm_id || !name) continue;

        const [fLon, fLat] = coords;
        const dist = haversineDistanceMeters(lat, lon, fLat, fLon);
        if (dist > maxRadiusMeters) continue;

        const osmKind = osmTypePath(props.osm_type);
        const address = [
          [props.housenumber, props.street].filter(Boolean).join(" "),
          props.district || props.city,
        ]
          .filter(Boolean)
          .join(", ");

        items.push({
          id: `osm:${osmKind}/${props.osm_id}`,
          source: "openstreetmap",
          kind: "venue",
          name,
          category: spec.category,
          rawCategory: props.osm_value || spec.q,
          address: address || undefined,
          lat: fLat,
          lon: fLon,
          distanceMeters: dist,
          indoor: spec.indoor,
          priceTier: spec.priceTier,
          links: [
            {
              label: "OpenStreetMap",
              url: `https://www.openstreetmap.org/${osmKind}/${props.osm_id}`,
              kind: "osm",
            },
            {
              label: "Google Maps",
              url: buildGoogleMapsCoordsUrl(fLat, fLon, name),
              kind: "maps",
            },
          ],
          tags: [spec.q, props.osm_value || spec.q],
        });
      }

      return items;
    } catch {
      return [];
    } finally {
      clearTimeout(timer);
    }
  });

  const settled = await Promise.all(requests);
  return settled.flat().sort((a, b) => a.distanceMeters - b.distanceMeters);
}
