import { estimateWalkMinutes, haversineDistanceMeters } from "../geo";

export interface WalkRouteResult {
  distanceMeters: number;
  durationMinutes: number;
  source: "osrm" | "haversine";
}

/**
 * Fetches real street-network walking time and distance via OSRM public router,
 * falling back to Haversine urban estimate if OSRM is unavailable or times out.
 */
export async function getWalkingRoute(
  fromLat: number,
  fromLon: number,
  toLat: number,
  toLon: number
): Promise<WalkRouteResult> {
  const fallbackDist = haversineDistanceMeters(fromLat, fromLon, toLat, toLon);
  const fallbackMins = estimateWalkMinutes(fallbackDist);

  const url = `https://router.project-osrm.org/route/v1/foot/${fromLon},${fromLat};${toLon},${toLat}?overview=false`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      return { distanceMeters: fallbackDist, durationMinutes: fallbackMins, source: "haversine" };
    }
    const data = (await res.json()) as {
      code?: string;
      routes?: Array<{ distance?: number; duration?: number }>;
    };
    const route = data.routes?.[0];
    if (data.code !== "Ok" || !route?.distance || !route?.duration) {
      return { distanceMeters: fallbackDist, durationMinutes: fallbackMins, source: "haversine" };
    }
    return {
      distanceMeters: Math.round(route.distance),
      durationMinutes: Math.max(1, Math.round(route.duration / 60)),
      source: "osrm",
    };
  } catch {
    return { distanceMeters: fallbackDist, durationMinutes: fallbackMins, source: "haversine" };
  } finally {
    clearTimeout(timer);
  }
}
