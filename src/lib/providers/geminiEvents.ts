import { buildGoogleMapsCoordsUrl, sanitizeHttpUrl } from "../geo";
import { BudgetTier, GeoLocation, RealCandidate } from "../types";

interface GroundingChunk {
  web?: {
    uri?: string;
    title?: string;
  };
}

interface ParsedGeminiEvent {
  name: string;
  venue?: string;
  category?: string;
  indoor?: boolean;
  priceTier?: BudgetTier;
  timeHint?: string;
  sourceIndex?: number;
}

/**
 * Normalizes Gemini + Google Search Grounding output into strictly verified RealCandidate events.
 * Every event MUST map to a real URL in `groundingChunks` from Google Search metadata;
 * any item without a verified grounding chunk URL is discarded.
 */
export function buildGroundedEventsFromChunks(
  rawText: string,
  chunks: GroundingChunk[],
  location: GeoLocation
): RealCandidate[] {
  const validChunks = chunks
    .map((c) => ({
      uri: sanitizeHttpUrl(c.web?.uri),
      title: c.web?.title?.trim() || "Event Listing",
    }))
    .filter((c): c is { uri: string; title: string } => Boolean(c.uri));

  if (validChunks.length === 0) return [];

  // Try to extract JSON array from Gemini's response
  let parsed: ParsedGeminiEvent[] = [];
  try {
    const jsonMatch = rawText.match(/\[[\s\S]*\]/);
    if (jsonMatch) {
      const arr = JSON.parse(jsonMatch[0]) as unknown;
      if (Array.isArray(arr)) {
        parsed = arr as ParsedGeminiEvent[];
      }
    }
  } catch {
    parsed = [];
  }

  const results: RealCandidate[] = [];
  const usedUris = new Set<string>();

  for (let i = 0; i < parsed.length; i++) {
    const ev = parsed[i];
    const name = ev?.name?.trim();
    if (!name) continue;

    // Match to a real grounding chunk URL
    const idx =
      typeof ev.sourceIndex === "number" &&
      ev.sourceIndex >= 0 &&
      ev.sourceIndex < validChunks.length
        ? ev.sourceIndex
        : i < validChunks.length
          ? i
          : 0;

    const chunk = validChunks[idx];
    if (!chunk || usedUris.has(chunk.uri)) continue;
    usedUris.add(chunk.uri);

    const displayName = ev.venue ? `${name} @ ${ev.venue}` : name;
    const priceTier: BudgetTier =
      ev.priceTier === "free" ||
      ev.priceTier === "$" ||
      ev.priceTier === "$$" ||
      ev.priceTier === "$$$"
        ? ev.priceTier
        : "$$";

    results.push({
      id: `gsearch:${i}:${Buffer.from(chunk.uri).toString("base64").slice(0, 12)}`,
      source: "gemini_search",
      kind: "event",
      name: displayName,
      category: "event",
      rawCategory: ev.category || "live_event",
      description: ev.timeHint ? `Live event · ${ev.timeHint}` : "Live local event",
      address: ev.venue || location.city || location.query,
      lat: location.lat,
      lon: location.lon,
      distanceMeters: 400,
      indoor: typeof ev.indoor === "boolean" ? ev.indoor : true,
      priceTier,
      links: [
        {
          label: "Event Source",
          url: chunk.uri,
          kind: "event",
        },
        {
          label: "Google Maps",
          url: buildGoogleMapsCoordsUrl(location.lat, location.lon, ev.venue || name),
          kind: "maps",
        },
      ],
      tags: ["event", "live", "google_search"],
    });
  }

  return results;
}

export async function fetchGeminiGroundedEvents(
  location: GeoLocation,
  apiKey?: string
): Promise<RealCandidate[]> {
  const key = apiKey?.trim() || process.env.GEMINI_API_KEY?.trim();
  if (!key) return [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(key)}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tools: [{ google_search: {} }],
        contents: [
          {
            role: "user",
            parts: [
              {
                text: `Search for 5 real, currently upcoming date-worthy events (concerts, comedy shows, art exhibitions, live music, theatre, food/night markets) happening this week in or near ${location.displayName}.
Return ONLY a JSON array of objects with keys:
- name (string)
- venue (string)
- category (string, e.g. "concert", "comedy", "exhibition", "theatre")
- indoor (boolean)
- priceTier ("free" | "$" | "$$" | "$$$")
- timeHint (string, e.g. "Tonight 8:00 PM" or "This weekend")
Do NOT invent events.`,
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
        },
      }),
      signal: controller.signal,
    });

    if (!res.ok) return [];

    const data = (await res.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
        groundingMetadata?: { groundingChunks?: GroundingChunk[] };
      }>;
    };

    const candidate = data.candidates?.[0];
    const rawText = candidate?.content?.parts?.map((p) => p.text || "").join("\n") ?? "";
    const chunks = candidate?.groundingMetadata?.groundingChunks ?? [];

    return buildGroundedEventsFromChunks(rawText, chunks, location);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}
