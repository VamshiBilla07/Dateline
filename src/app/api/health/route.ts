import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: "dateline-date-planner",
    providers: {
      nominatim: true,
      overpass: true,
      photon: true,
      osrm: true,
      openMeteo: true,
      gemini: Boolean(process.env.GEMINI_API_KEY),
      openai: Boolean(process.env.OPENAI_API_KEY),
      ticketmaster: Boolean(process.env.TICKETMASTER_API_KEY),
      googlePlaces: Boolean(process.env.GOOGLE_PLACES_API_KEY),
    },
  });
}
