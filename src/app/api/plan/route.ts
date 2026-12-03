import { NextRequest, NextResponse } from "next/server";
import { buildGroundedDatePlan } from "@/lib/planner/builder";
import { parseInitialPrompt } from "@/lib/planner/intent";
import { retrieveGroundedData } from "@/lib/providers";
import { createSessionId, saveSession } from "@/lib/session";
import { ApiKeysOverride, PlannerSession } from "@/lib/types";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      prompt?: string;
      keys?: ApiKeysOverride;
    };

    const prompt = body.prompt?.trim();
    if (!prompt || prompt.length < 3) {
      return NextResponse.json(
        { error: "Please enter where you are and what kind of date you want." },
        { status: 400 }
      );
    }

    const preferences = await parseInitialPrompt(prompt, body.keys);
    const retrieved = await retrieveGroundedData(
      preferences.locationQuery,
      body.keys
    );

    if (retrieved.candidates.length === 0) {
      return NextResponse.json(
        {
          error: `Found "${retrieved.location.displayName}", but no nearby venues were returned by OpenStreetMap/Wikipedia. Try a nearby city center or neighborhood.`,
        },
        { status: 404 }
      );
    }

    const plan = await buildGroundedDatePlan({
      location: retrieved.location,
      weather: retrieved.weather,
      preferences,
      candidates: retrieved.candidates,
      keys: body.keys,
    });

    const now = new Date().toISOString();
    const session: PlannerSession = {
      id: createSessionId(),
      createdAt: now,
      updatedAt: now,
      location: retrieved.location,
      weather: retrieved.weather,
      preferences,
      candidates: retrieved.candidates,
      plan,
      history: [
        {
          id: createSessionId(),
          role: "user",
          text: prompt,
          timestamp: now,
        },
        {
          id: createSessionId(),
          role: "assistant",
          text: `Built "${plan.title}" with ${plan.stops.length} verified stops in ${retrieved.location.city || retrieved.location.query}.`,
          timestamp: now,
        },
      ],
    };

    saveSession(session);
    return NextResponse.json({ session });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to build date plan";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
