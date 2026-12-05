export type BudgetTier = "free" | "$" | "$$" | "$$$";

export type VenueCategory =
  | "cafe"
  | "restaurant"
  | "bar"
  | "museum"
  | "gallery"
  | "park"
  | "viewpoint"
  | "cinema"
  | "theatre"
  | "music_venue"
  | "dessert"
  | "bookshop"
  | "activity"
  | "landmark"
  | "event";

export type ProviderSource =
  | "openstreetmap"
  | "ticketmaster"
  | "google_places"
  | "foursquare"
  | "gemini_search";

export interface VerifiedLink {
  label: string;
  url: string;
  kind: "official" | "maps" | "osm" | "tickets" | "event";
}

export interface RealCandidate {
  /** Unique deterministic ID prefixed by provider, e.g. "osm:node/12345" or "wiki:98765" or "tm:vvG1..." */
  id: string;
  source: ProviderSource;
  kind: "venue" | "event";
  name: string;
  category: VenueCategory;
  rawCategory: string;
  description?: string;
  cuisine?: string;
  address?: string;
  lat: number;
  lon: number;
  distanceMeters: number;
  indoor: boolean;
  priceTier: BudgetTier;
  openingHours?: string;
  /** For events */
  startTimeIso?: string;
  endTimeIso?: string;
  rating?: number;
  /** Strictly verified URLs from provider data or canonical IDs */
  links: VerifiedLink[];
  tags: string[];
}

export interface GeoLocation {
  query: string;
  displayName: string;
  lat: number;
  lon: number;
  countryCode?: string;
  city?: string;
}

export interface WeatherSnapshot {
  temperatureC: number;
  apparentTempC: number;
  precipitationProb: number;
  weatherCode: number;
  conditionLabel: string;
  isOutdoorFriendly: boolean;
  windKmh: number;
}

export interface DatePreferences {
  locationQuery: string;
  vibe: string[];
  budget: BudgetTier;
  indoorOnly: boolean;
  outdoorPreferred: boolean;
  startHour: number; // 0-23, e.g. 18 for 6:00 PM
  startMinute: number; // 0 or 30
  durationHours: number;
  dietary?: string[];
  maxWalkMinutes: number;
  avoidCategories: VenueCategory[];
  preferredCategories: VenueCategory[];
  dateIso?: string; // YYYY-MM-DD
  rawPrompt: string;
}

export interface PlannedStop {
  order: number;
  candidateId: string;
  source: ProviderSource;
  kind: "venue" | "event";
  name: string;
  category: VenueCategory;
  roleInDate: string; // e.g. "Warm-up & Conversation", "Main Dinner", "Nightcap & Dessert"
  startTime: string; // "18:30"
  endTime: string; // "19:45"
  durationMinutes: number;
  walkMinutesFromPrev: number;
  distanceMetersFromPrev: number;
  indoor: boolean;
  priceTier: BudgetTier;
  address?: string;
  lat: number;
  lon: number;
  whyItFits: string;
  openingHours?: string;
  links: VerifiedLink[];
}

export interface GroundingReport {
  totalStops: number;
  verifiedStops: number;
  allLinksVerified: boolean;
  rejectedUnverifiedCount: number;
  sourcesUsed: ProviderSource[];
}

export interface DatePlan {
  version: number;
  title: string;
  summary: string;
  location: GeoLocation;
  weather?: WeatherSnapshot;
  preferences: DatePreferences;
  stops: PlannedStop[];
  totalEstimatedCost: string;
  totalWalkMinutes: number;
  grounding: GroundingReport;
  changesFromPrevious?: string[];
}

export interface ChatTurn {
  id: string;
  role: "user" | "assistant";
  text: string;
  timestamp: string;
  changes?: string[];
}

export interface PlannerSession {
  id: string;
  createdAt: string;
  updatedAt: string;
  location: GeoLocation;
  weather?: WeatherSnapshot;
  preferences: DatePreferences;
  candidates: RealCandidate[];
  plan: DatePlan;
  history: ChatTurn[];
}

export interface ApiKeysOverride {
  geminiApiKey?: string;
  openaiApiKey?: string;
  ticketmasterApiKey?: string;
  googlePlacesApiKey?: string;
}
