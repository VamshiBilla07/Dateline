"use client";

import React, { useRef, useState } from "react";
import {
  ArrowUpRight,
  Clock,
  CloudRain,
  Compass,
  Footprints,
  Globe2,
  KeyRound,
  Loader2,
  MapPin,
  Send,
  ShieldCheck,
  Sparkles,
  Sun,
  Wallet,
} from "lucide-react";
import type { ApiKeysOverride, PlannerSession } from "@/lib/types";

const GLOBAL_PRESETS = [
  {
    city: "Shoreditch, London",
    code: "LDN",
    coords: "51.52°N · 0.08°W",
    vibe: "Cozy & Artsy",
    glow: "group-hover:border-rose-400/50",
    prompt:
      "I'm in Shoreditch, London. Looking for a cozy, artsy first date this evening.",
  },
  {
    city: "Shibuya, Tokyo",
    code: "TYO",
    coords: "35.66°N · 139.70°E",
    vibe: "Foodie & Scenic",
    glow: "group-hover:border-amber-400/50",
    prompt:
      "Shibuya, Tokyo — romantic foodie date with ramen or izakaya and a scenic view",
  },
  {
    city: "Le Marais, Paris",
    code: "PAR",
    coords: "48.86°N · 2.36°E",
    vibe: "Rainy & Cultural",
    glow: "group-hover:border-indigo-400/50",
    prompt: "Le Marais, Paris — rainy day cultural date with galleries and pastries",
  },
  {
    city: "Austin, TX",
    code: "AUS",
    coords: "30.27°N · 97.74°W",
    vibe: "Active & Under $40",
    glow: "group-hover:border-emerald-400/50",
    prompt: "Austin, TX — fun active afternoon date under $40",
  },
  {
    city: "Bandra, Mumbai",
    code: "BOM",
    coords: "19.06°N · 72.83°E",
    vibe: "Coffee & Dinner",
    glow: "group-hover:border-sky-400/50",
    prompt: "Bandra, Mumbai — relaxed seaside coffee and dinner date",
  },
  {
    city: "West Village, NY",
    code: "NYC",
    coords: "40.73°N · 74.00°W",
    vibe: "Late Jazz & Dessert",
    glow: "group-hover:border-fuchsia-400/50",
    prompt: "West Village, New York — late evening jazz and dessert date",
  },
];

const QUICK_REFINEMENTS = [
  "Cheaper",
  "Something indoors",
  "Later in the evening",
  "More romantic",
  "Less walking",
  "Swap stop 2",
];

export default function HomePage() {
  const [prompt, setPrompt] = useState("");
  const [reply, setReply] = useState("");
  const [session, setSession] = useState<PlannerSession | null>(null);
  const [loading, setLoading] = useState(false);
  const [refining, setRefining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showKeys, setShowKeys] = useState(false);
  const [keys, setKeys] = useState<ApiKeysOverride>({});
  const planTopRef = useRef<HTMLDivElement | null>(null);

  const activeKeysPayload = Object.values(keys).some((v) => v?.trim())
    ? keys
    : undefined;

  async function handlePlanSubmit(e?: React.FormEvent, overridePrompt?: string) {
    if (e) e.preventDefault();
    const targetPrompt = (overridePrompt ?? prompt).trim();
    if (!targetPrompt || loading) return;

    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: targetPrompt,
          keys: activeKeysPayload,
        }),
      });
      const data = (await res.json()) as {
        session?: PlannerSession;
        error?: string;
      };
      if (!res.ok || !data.session) {
        throw new Error(data.error || "Failed to generate date plan.");
      }
      setSession(data.session);
      setPrompt(targetPrompt);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  async function handleRefineSubmit(e?: React.FormEvent, quickText?: string) {
    if (e) e.preventDefault();
    const targetReply = (quickText ?? reply).trim();
    if (!targetReply || !session || refining) return;

    setError(null);
    setRefining(true);
    try {
      const res = await fetch(`/api/plans/${session.id}/refine`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session,
          reply: targetReply,
          keys: activeKeysPayload,
        }),
      });
      const data = (await res.json()) as {
        session?: PlannerSession;
        error?: string;
      };
      if (!res.ok || !data.session) {
        throw new Error(data.error || "Failed to update date plan.");
      }
      setSession(data.session);
      if (!quickText) setReply("");
      planTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to refine plan.");
    } finally {
      setRefining(false);
    }
  }

  return (
    <div className="relative min-h-screen bg-[#09090B] text-zinc-100 overflow-x-hidden">
      {/* Ambient Nocturnal Mesh */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_80%_50%_at_50%_-15%,rgba(244,63,94,0.16),transparent),radial-gradient(ellipse_50%_40%_at_85%_15%,rgba(245,158,11,0.09),transparent)]"
      />

      {/* Floating Glass Navbar */}
      <header className="sticky top-0 z-30 pt-3 px-4">
        <div className="mx-auto flex max-w-6xl items-center justify-between rounded-2xl border border-white/10 bg-zinc-900/70 px-5 py-3 backdrop-blur-xl shadow-lg shadow-black/30">
          <button
            type="button"
            onClick={() => {
              setSession(null);
              setError(null);
            }}
            className="group flex items-baseline gap-3 text-left"
          >
            <span className="font-serif text-2xl font-semibold tracking-tight text-white transition group-hover:text-rose-400">
              Dateline
            </span>
            <span className="hidden sm:inline-block font-mono text-[10px] uppercase tracking-[0.2em] text-zinc-400">
              Global Night &amp; Day Guide
            </span>
          </button>

          <div className="flex items-center gap-3">
            <span className="hidden md:inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 py-1 text-[11px] font-medium text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              100% Real, Cited Places
            </span>
            <button
              type="button"
              onClick={() => setShowKeys((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-white/30 hover:bg-white/10"
            >
              <KeyRound className="h-3.5 w-3.5 text-amber-400" />
              {showKeys ? "Close Keys" : "API Keys"}
            </button>
          </div>
        </div>

        {showKeys && (
          <div className="mx-auto mt-2 max-w-6xl rounded-2xl border border-white/10 bg-zinc-900/90 p-4 backdrop-blur-xl">
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <input
                type="password"
                placeholder="Gemini API Key (optional)"
                value={keys.geminiApiKey ?? ""}
                onChange={(e) =>
                  setKeys((k) => ({ ...k, geminiApiKey: e.target.value }))
                }
                className="rounded-xl border border-white/10 bg-zinc-950/80 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-rose-400 focus:outline-none"
              />
              <input
                type="password"
                placeholder="OpenAI API Key (optional)"
                value={keys.openaiApiKey ?? ""}
                onChange={(e) =>
                  setKeys((k) => ({ ...k, openaiApiKey: e.target.value }))
                }
                className="rounded-xl border border-white/10 bg-zinc-950/80 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-rose-400 focus:outline-none"
              />
              <input
                type="password"
                placeholder="Ticketmaster Key (optional)"
                value={keys.ticketmasterApiKey ?? ""}
                onChange={(e) =>
                  setKeys((k) => ({ ...k, ticketmasterApiKey: e.target.value }))
                }
                className="rounded-xl border border-white/10 bg-zinc-950/80 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-rose-400 focus:outline-none"
              />
              <input
                type="password"
                placeholder="Google Places Key (optional)"
                value={keys.googlePlacesApiKey ?? ""}
                onChange={(e) =>
                  setKeys((k) => ({ ...k, googlePlacesApiKey: e.target.value }))
                }
                className="rounded-xl border border-white/10 bg-zinc-950/80 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-rose-400 focus:outline-none"
              />
            </div>
            <p className="mt-2 text-[11px] text-zinc-400">
              Works globally out-of-the-box via OpenStreetMap, Photon Places, OSRM routing, and Open-Meteo.
            </p>
          </div>
        )}
      </header>

      <main className="relative z-10 mx-auto max-w-6xl px-5 py-8">
        {/* Hero / Spotlight Command Input */}
        <section
          className={`transition-all ${
            session ? "mb-8" : "mx-auto max-w-4xl pt-8 pb-12"
          }`}
        >
          {!session && (
            <div className="mb-9 text-center">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3.5 py-1 font-mono text-[11px] uppercase tracking-[0.2em] text-rose-300 backdrop-blur">
                <Globe2 className="h-3.5 w-3.5" />
                Worldwide · Verified Venues · Live Weather
              </div>
              <h1 className="mt-5 font-serif text-4xl sm:text-6xl font-medium tracking-tight text-white leading-[1.08]">
                Design tonight&apos;s{" "}
                <span className="bg-gradient-to-r from-rose-400 via-amber-300 to-rose-300 bg-clip-text text-transparent italic">
                  unforgettable
                </span>{" "}
                route.
              </h1>
              <p className="mx-auto mt-4 max-w-xl text-sm sm:text-base text-zinc-400 leading-relaxed">
                Tell Dateline your neighborhood and vibe. It scouts real local
                spots, checks live weather, maps the walk, and backs every stop
                with verified links.
              </p>
            </div>
          )}

          <form
            onSubmit={(e) => handlePlanSubmit(e)}
            className="flex flex-col gap-2 rounded-2xl border border-white/15 bg-zinc-900/80 p-2 shadow-2xl shadow-rose-950/20 backdrop-blur-xl sm:flex-row sm:items-center focus-within:border-rose-400/60"
          >
            <div className="flex flex-1 items-center gap-3 px-3">
              <MapPin className="h-4 w-4 shrink-0 text-rose-400" />
              <input
                type="text"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Where are you and what kind of date? (e.g. 'Shoreditch, London — cozy artsy evening')"
                className="w-full bg-transparent py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !prompt.trim()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-rose-500 to-amber-500 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-rose-500/20 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Scouting…
                </>
              ) : (
                <>
                  <Compass className="h-4 w-4" />
                  Plan Tonight
                </>
              )}
            </button>
          </form>

          {/* Bento City Grid when no session, compact pills when active */}
          {!session ? (
            <div className="mt-9 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {GLOBAL_PRESETS.map((preset) => (
                <button
                  key={preset.city}
                  type="button"
                  onClick={() => {
                    setPrompt(preset.prompt);
                    void handlePlanSubmit(undefined, preset.prompt);
                  }}
                  className={`group rounded-2xl border border-white/10 bg-zinc-900/60 p-4 text-left backdrop-blur transition duration-200 hover:-translate-y-0.5 hover:bg-zinc-900/90 ${preset.glow}`}
                >
                  <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.18em] text-zinc-500">
                    <span className="text-rose-400 font-semibold">
                      {preset.code}
                    </span>
                    <span>{preset.coords}</span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between">
                    <span className="font-serif text-xl font-medium text-white group-hover:text-rose-300 transition">
                      {preset.city}
                    </span>
                    <ArrowUpRight className="h-4 w-4 text-zinc-500 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-rose-400" />
                  </div>
                  <div className="mt-3 border-t border-white/5 pt-2.5 text-xs text-zinc-400">
                    {preset.vibe}
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="font-mono text-[10px] uppercase tracking-widest text-zinc-500">
                Switch city:
              </span>
              {GLOBAL_PRESETS.map((preset) => (
                <button
                  key={preset.city}
                  type="button"
                  onClick={() => {
                    setPrompt(preset.prompt);
                    void handlePlanSubmit(undefined, preset.prompt);
                  }}
                  className="rounded-full border border-white/10 bg-zinc-900/70 px-3 py-1 text-xs text-zinc-300 transition hover:border-rose-400/50 hover:text-white"
                >
                  {preset.city}
                </button>
              ))}
            </div>
          )}
        </section>

        {error && (
          <div className="mb-6 rounded-xl border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
            {error}
          </div>
        )}

        {/* Active Itinerary Workspace */}
        {session && (
          <div
            ref={planTopRef}
            className="grid gap-8 lg:grid-cols-12 scroll-mt-24"
          >
            {/* Left 7/12: Itinerary */}
            <div
              className={`space-y-5 lg:col-span-7 transition-opacity ${
                refining ? "opacity-60" : "opacity-100"
              }`}
            >
              {refining && (
                <div className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs font-medium text-rose-200">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Updating your route with verified venues…
                </div>
              )}

              {/* Plan Header Card */}
              <div className="rounded-2xl border border-white/10 bg-zinc-900/70 p-6 backdrop-blur-xl">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      {session.plan.grounding.verifiedStops}/
                      {session.plan.grounding.totalStops} Verified ·{" "}
                      {session.plan.grounding.sourcesUsed.join(" + ")}
                    </span>
                    <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 font-mono text-[11px] text-zinc-400">
                      v{session.plan.version ?? 1}
                    </span>
                  </div>

                  {session.weather && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-zinc-300">
                      {session.weather.isOutdoorFriendly ? (
                        <Sun className="h-3.5 w-3.5 text-amber-400" />
                      ) : (
                        <CloudRain className="h-3.5 w-3.5 text-sky-400" />
                      )}
                      {session.weather.temperatureC}°C ·{" "}
                      {session.weather.conditionLabel}
                    </span>
                  )}
                </div>

                <h2 className="mt-4 font-serif text-3xl font-medium tracking-tight text-white">
                  {session.plan.title}
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-zinc-300">
                  {session.plan.summary}
                </p>

                <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 border-t border-white/10 pt-3.5 text-xs text-zinc-400">
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-rose-400" />
                    {session.location.displayName
                      .split(",")
                      .slice(0, 3)
                      .join(",")}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Wallet className="h-3.5 w-3.5 text-emerald-400" />
                    {session.plan.totalEstimatedCost}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Footprints className="h-3.5 w-3.5 text-amber-300" />
                    {session.plan.totalWalkMinutes} min walk
                  </span>
                </div>

                {session.plan.changesFromPrevious &&
                  session.plan.changesFromPrevious.length > 0 && (
                    <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
                      <span className="font-semibold">Updated: </span>
                      {session.plan.changesFromPrevious.join(" · ")}
                    </div>
                  )}
              </div>

              {/* Stop Timeline */}
              <div className="space-y-3.5">
                {session.plan.stops.map((stop, idx) => (
                  <div key={`${stop.order}-${stop.candidateId}`}>
                    {stop.walkMinutesFromPrev > 0 && (
                      <div className="ml-6 flex items-center gap-2.5 py-1.5 text-xs text-zinc-400">
                        <div className="h-5 w-px border-l border-dashed border-zinc-700" />
                        <Footprints className="h-3.5 w-3.5 text-amber-400" />
                        <span className="font-mono text-[11px]">
                          {stop.walkMinutesFromPrev} min walk (
                          {stop.distanceMetersFromPrev}m)
                        </span>
                      </div>
                    )}

                    <article className="rounded-2xl border border-white/10 bg-zinc-900/70 p-5 backdrop-blur transition hover:border-white/20">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex items-start gap-3.5">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-rose-500 to-amber-500 font-mono text-xs font-bold text-white shadow-md shadow-rose-500/20">
                            0{idx + 1}
                          </div>
                          <div>
                            <div className="font-mono text-[11px] uppercase tracking-wider text-rose-400">
                              {stop.roleInDate}
                            </div>
                            <h3 className="mt-0.5 font-serif text-xl font-medium text-white">
                              {stop.name}
                            </h3>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 font-mono text-[11px] text-zinc-200">
                            <Clock className="h-3 w-3 text-zinc-400" />
                            {stop.startTime}–{stop.endTime}
                          </span>
                          <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 font-mono text-[11px] text-zinc-300">
                            {stop.priceTier}
                          </span>
                          <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-zinc-300">
                            {stop.indoor ? "Indoor" : "Outdoor"}
                          </span>
                        </div>
                      </div>

                      <p className="mt-3 text-sm leading-relaxed text-zinc-300">
                        {stop.whyItFits}
                      </p>

                      {(stop.address || stop.openingHours) && (
                        <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-400">
                          {stop.address && <span>{stop.address}</span>}
                          {stop.openingHours && (
                            <span className="font-mono text-[11px]">
                              Hours: {stop.openingHours}
                            </span>
                          )}
                        </div>
                      )}

                      {/* Verified Links */}
                      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
                        {stop.links.map((link) => (
                          <a
                            key={link.url}
                            href={link.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-medium text-zinc-200 transition hover:border-rose-400/60 hover:bg-rose-500/15 hover:text-white"
                          >
                            {link.label}
                            <ArrowUpRight className="h-3 w-3" />
                          </a>
                        ))}
                        <span className="ml-auto font-mono text-[10px] uppercase tracking-wider text-emerald-400">
                          ✓ {stop.source}
                        </span>
                      </div>
                    </article>
                  </div>
                ))}
              </div>
            </div>

            {/* Right 5/12: Nocturnal Concierge Panel */}
            <aside className="lg:col-span-5">
              <div className="sticky top-24 flex flex-col rounded-2xl border border-white/10 bg-zinc-900/75 p-5 backdrop-blur-xl">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-amber-400" />
                  <h3 className="font-serif text-xl font-medium text-white">
                    Tune the Night
                  </h3>
                </div>
                <p className="mt-1 text-xs text-zinc-400">
                  Reply naturally to adjust budget, move indoors, shift timing,
                  or swap any stop.
                </p>

                {/* Quick Chips */}
                <div className="mt-3.5 flex flex-wrap gap-1.5">
                  {QUICK_REFINEMENTS.map((chip) => {
                    const isIndoorActive =
                      chip === "Something indoors" &&
                      session.preferences.indoorOnly;
                    return (
                      <button
                        key={chip}
                        type="button"
                        disabled={refining}
                        onClick={() => void handleRefineSubmit(undefined, chip)}
                        className={`rounded-full border px-3 py-1 text-xs font-medium transition disabled:opacity-50 ${
                          isIndoorActive
                            ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                            : "border-white/10 bg-white/5 text-zinc-300 hover:border-rose-400/50 hover:text-white"
                        }`}
                      >
                        {isIndoorActive ? `✓ ${chip}` : chip}
                      </button>
                    );
                  })}
                </div>

                {/* Conversation Log */}
                <div className="mt-4 max-h-80 space-y-2.5 overflow-y-auto rounded-xl border border-white/10 bg-zinc-950/70 p-3.5">
                  {session.history.map((turn) => (
                    <div
                      key={turn.id}
                      className={`rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                        turn.role === "user"
                          ? "ml-6 bg-gradient-to-r from-rose-500/25 to-amber-500/20 text-white border border-rose-500/25"
                          : "mr-6 border border-white/10 bg-zinc-900 text-zinc-300"
                      }`}
                    >
                      <div className="mb-0.5 font-mono text-[10px] uppercase tracking-wider opacity-60">
                        {turn.role === "user" ? "You" : "Dateline"}
                      </div>
                      {turn.text}
                    </div>
                  ))}
                </div>

                {/* Reply Input */}
                <form
                  onSubmit={(e) => handleRefineSubmit(e)}
                  className="mt-3.5 flex gap-2"
                >
                  <input
                    type="text"
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                    placeholder='e.g. "cheaper" or "later in the evening"'
                    className="flex-1 rounded-xl border border-white/15 bg-zinc-950/80 px-3.5 py-2.5 text-xs text-white placeholder:text-zinc-500 focus:border-rose-400 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={refining || !reply.trim()}
                    className="inline-flex items-center justify-center rounded-xl bg-gradient-to-r from-rose-500 to-amber-500 px-4 py-2.5 text-xs font-medium text-white transition hover:brightness-110 disabled:opacity-45"
                  >
                    {refining ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                  </button>
                </form>
              </div>
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}
