import { describe, expect, it } from "vitest";
import { estimateWalkMinutes, haversineDistanceMeters, sanitizeHttpUrl } from "../geo";
import { buildGroundedDatePlan } from "../planner/builder";
import {
  deterministicApplyRefinement,
  deterministicParseInitialPrompt,
  extractLocationFromPrompt,
} from "../planner/intent";
import { verifyDatePlanGrounding } from "../planner/verifier";
import { buildGroundedEventsFromChunks } from "../providers/geminiEvents";
import { DatePlan, GeoLocation, RealCandidate } from "../types";

const MOCK_LOCATION: GeoLocation = {
  query: "Shoreditch, London",
  displayName: "Shoreditch, London, United Kingdom",
  lat: 51.5246,
  lon: -0.0786,
  countryCode: "GB",
  city: "London",
};

const MOCK_CANDIDATES: RealCandidate[] = [
  {
    id: "osm:node/101",
    source: "openstreetmap",
    kind: "venue",
    name: "Ozone Coffee Roasters",
    category: "cafe",
    rawCategory: "cafe",
    lat: 51.5252,
    lon: -0.0872,
    distanceMeters: 600,
    indoor: true,
    priceTier: "$",
    links: [
      { label: "Official Website", url: "https://ozonecoffee.co.uk", kind: "official" },
      { label: "OpenStreetMap", url: "https://www.openstreetmap.org/node/101", kind: "osm" },
    ],
    tags: ["cafe"],
  },
  {
    id: "osm:node/102",
    source: "openstreetmap",
    kind: "venue",
    name: "Dishoom Shoreditch",
    category: "restaurant",
    rawCategory: "restaurant",
    cuisine: "indian",
    lat: 51.5245,
    lon: -0.0765,
    distanceMeters: 150,
    indoor: true,
    priceTier: "$$",
    links: [
      { label: "Official Website", url: "https://www.dishoom.com", kind: "official" },
      { label: "OpenStreetMap", url: "https://www.openstreetmap.org/node/102", kind: "osm" },
    ],
    tags: ["restaurant", "indian"],
  },
  {
    id: "osm:node/103",
    source: "openstreetmap",
    kind: "venue",
    name: "Boundary Rooftop",
    category: "bar",
    rawCategory: "bar",
    lat: 51.5248,
    lon: -0.0772,
    distanceMeters: 100,
    indoor: false,
    priceTier: "$$$",
    links: [
      { label: "OpenStreetMap", url: "https://www.openstreetmap.org/node/103", kind: "osm" },
    ],
    tags: ["bar"],
  },
  {
    id: "osm:node/104",
    source: "openstreetmap",
    kind: "venue",
    name: "Nightjar",
    category: "bar",
    rawCategory: "cocktail_bar",
    lat: 51.5266,
    lon: -0.0877,
    distanceMeters: 650,
    indoor: true,
    priceTier: "$$",
    links: [
      { label: "Official Website", url: "https://www.barnightjar.com", kind: "official" },
      { label: "OpenStreetMap", url: "https://www.openstreetmap.org/node/104", kind: "osm" },
    ],
    tags: ["bar", "jazz"],
  },
  {
    id: "osm:node/105",
    source: "openstreetmap",
    kind: "venue",
    name: "Crosstown Doughnuts",
    category: "dessert",
    rawCategory: "bakery",
    lat: 51.5238,
    lon: -0.076,
    distanceMeters: 200,
    indoor: true,
    priceTier: "$",
    links: [
      { label: "OpenStreetMap", url: "https://www.openstreetmap.org/node/105", kind: "osm" },
    ],
    tags: ["dessert"],
  },
  {
    id: "osm:way/201",
    source: "openstreetmap",
    kind: "venue",
    name: "Arnold Circus",
    category: "park",
    rawCategory: "park",
    lat: 51.5256,
    lon: -0.0751,
    distanceMeters: 260,
    indoor: false,
    priceTier: "free",
    links: [
      { label: "OpenStreetMap", url: "https://www.openstreetmap.org/way/201", kind: "osm" },
    ],
    tags: ["park"],
  },
];

describe("geo & url sanitization", () => {
  it("computes realistic Haversine distance and walk minutes", () => {
    const dist = haversineDistanceMeters(51.5246, -0.0786, 51.5266, -0.0877);
    expect(dist).toBeGreaterThan(500);
    expect(dist).toBeLessThan(900);
    const mins = estimateWalkMinutes(dist);
    expect(mins).toBeGreaterThanOrEqual(8);
    expect(mins).toBeLessThanOrEqual(15);
  });

  it("rejects unsafe or invalid URLs", () => {
    expect(sanitizeHttpUrl("javascript:alert(1)")).toBeUndefined();
    expect(sanitizeHttpUrl("not a url")).toBeUndefined();
    expect(sanitizeHttpUrl("https://example.com/place")).toBe("https://example.com/place");
    expect(sanitizeHttpUrl("example.com")).toBe("https://example.com/");
  });
});

describe("global intent parsing & refinements", () => {
  it("extracts global locations from natural prompts", () => {
    expect(extractLocationFromPrompt("I'm in Shoreditch, London. Looking for a cozy date")).toBe(
      "Shoreditch, London"
    );
    expect(extractLocationFromPrompt("Shibuya, Tokyo — romantic ramen night")).toBe(
      "Shibuya, Tokyo"
    );
    expect(extractLocationFromPrompt("in Austin, TX, fun active afternoon under $40")).toBe(
      "Austin, TX"
    );
  });

  it("parses budget, time, and indoor preferences", () => {
    const prefs = deterministicParseInitialPrompt(
      "Le Marais, Paris — rainy day cultural date, cheap"
    );
    expect(prefs.locationQuery).toBe("Le Marais, Paris");
    expect(prefs.indoorOnly).toBe(true);
    expect(prefs.budget).toBe("$");
  });

  it("applies multi-turn refinements cleanly", () => {
    const base = deterministicParseInitialPrompt("Shoreditch, London — romantic evening");
    const r1 = deterministicApplyRefinement(base, "cheaper");
    expect(r1.nextPrefs.budget).toBe("$");

    const r2 = deterministicApplyRefinement(r1.nextPrefs, "something indoors");
    expect(r2.nextPrefs.indoorOnly).toBe(true);

    const r3 = deterministicApplyRefinement(r2.nextPrefs, "later in the evening");
    expect(r3.nextPrefs.startHour).toBeGreaterThanOrEqual(20);
  });
});

describe("grounding verifier & itinerary builder", () => {
  it("rejects fabricated stops and restores canonical candidate fields", () => {
    const tamperedPlan: DatePlan = {
      version: 1,
      title: "Test",
      summary: "Test",
      location: MOCK_LOCATION,
      preferences: deterministicParseInitialPrompt("Shoreditch, London"),
      totalEstimatedCost: "$$",
      totalWalkMinutes: 5,
      grounding: {
        totalStops: 2,
        verifiedStops: 0,
        allLinksVerified: false,
        rejectedUnverifiedCount: 0,
        sourcesUsed: [],
      },
      stops: [
        {
          order: 1,
          candidateId: "osm:node/101",
          source: "openstreetmap",
          kind: "venue",
          name: "HALLUCINATED NAME",
          category: "cafe",
          roleInDate: "Coffee",
          startTime: "18:30",
          endTime: "19:30",
          durationMinutes: 60,
          walkMinutesFromPrev: 0,
          distanceMetersFromPrev: 0,
          indoor: true,
          priceTier: "$",
          lat: 0,
          lon: 0,
          whyItFits: "Cozy",
          links: [{ label: "Fake", url: "https://fake-url-hallucinated.com", kind: "official" }],
        },
        {
          order: 2,
          candidateId: "invented:9999",
          source: "openstreetmap",
          kind: "venue",
          name: "Nonexistent Bar",
          category: "bar",
          roleInDate: "Drinks",
          startTime: "19:40",
          endTime: "20:40",
          durationMinutes: 60,
          walkMinutesFromPrev: 5,
          distanceMetersFromPrev: 300,
          indoor: true,
          priceTier: "$$",
          lat: 51.5,
          lon: -0.07,
          whyItFits: "Fake",
          links: [{ label: "Fake", url: "https://fake.example", kind: "official" }],
        },
      ],
    };

    const verified = verifyDatePlanGrounding(tamperedPlan, MOCK_CANDIDATES);
    expect(verified.stops).toHaveLength(1);
    expect(verified.stops[0].name).toBe("Ozone Coffee Roasters");
    expect(verified.stops[0].links.some((l) => l.url.includes("fake-url"))).toBe(false);
    expect(verified.grounding.rejectedUnverifiedCount).toBe(1);
    expect(verified.grounding.allLinksVerified).toBe(true);
  });

  it("builds a grounded indoor-only cheaper plan when requested", async () => {
    const prefs = deterministicParseInitialPrompt(
      "Shoreditch, London — indoor date, cheap"
    );
    const plan = await buildGroundedDatePlan({
      location: MOCK_LOCATION,
      preferences: prefs,
      candidates: MOCK_CANDIDATES,
    });

    expect(plan.stops.length).toBeGreaterThanOrEqual(3);
    expect(plan.grounding.verifiedStops).toBe(plan.stops.length);
    expect(plan.grounding.allLinksVerified).toBe(true);
    for (const stop of plan.stops) {
      expect(stop.indoor).toBe(true);
      expect(stop.links.length).toBeGreaterThan(0);
    }
  });

  it("extracts Gemini Google Search events only when backed by real grounding chunks", () => {
    const raw = JSON.stringify([
      {
        name: "Late Night Jazz",
        venue: "Ronnie Scott's",
        category: "music",
        indoor: true,
        priceTier: "$$",
        timeHint: "Tonight 9 PM",
      },
    ]);

    // No chunks -> 0 events (never hallucinate)
    expect(buildGroundedEventsFromChunks(raw, [], MOCK_LOCATION)).toHaveLength(0);

    // Valid chunk -> 1 grounded event with verified URL
    const events = buildGroundedEventsFromChunks(
      raw,
      [{ web: { uri: "https://www.ronniescotts.co.uk/events", title: "Ronnie Scott's" } }],
      MOCK_LOCATION
    );
    expect(events).toHaveLength(1);
    expect(events[0].source).toBe("gemini_search");
    expect(events[0].links[0].url).toBe("https://www.ronniescotts.co.uk/events");
  });
});
