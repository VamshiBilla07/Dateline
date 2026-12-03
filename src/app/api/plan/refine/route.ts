import { NextRequest, NextResponse } from "next/server";
import { buildGroundedDatePlan } from "@/lib/planner/builder";
import { applyRefinement } from "@/lib/planner/intent";
import { retrieveGroundedData } from "@/lib/providers";
import { createSessionId, getSession, saveSession } from "@/lib/session";
import { ApiKeysOverride, PlannerSession } from "@/lib/types";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      sessionId?: string;
      session?: PlannerSession;
      reply?: string;
      keys?: ApiKeysOverride;
    };

    const reply = body.reply?.trim();
    if (!reply) {
      return NextResponse.json(
        { error: "Please enter a refinement message (e.g. 'cheaper', 'something indoors')." },
        { status: 400 }
      );
    }

    const existing =
      (body.sessionId ? getSession(body.sessionId) : undefined) ?? body.session;

    if (!existing) {
      return NextResponse.json(
        { error: "Session not found. Please start a new date plan." },
        { status: 404 }
      );
    }

    const refinement = await applyRefinement(
      existing.preferences,
      reply,
      body.keys
    );

    let location = existing.location;
    let weather = existing.weather;
    let candidates = existing.candidates;

    if (refinement.locationChanged) {
      const retrieved = await retrieveGroundedData(
        refinement.nextPrefs.locationQuery,
        body.keys
      );
      location = retrieved.location;
      weather = retrieved.weather;
      candidates = retrieved.candidates;
    }

    const excludedIds = new Set<string>();
    if (
      refinement.swapStopIndex !== undefined &&
      existing.plan.stops[refinement.swapStopIndex]
    ) {
      excludedIds.add(existing.plan.stops[refinement.swapStopIndex].candidateId);
    }

    const previousStopIds = new Set(
      existing.plan.stops.map((s) => s.candidateId)
    );

    const updatedPlan = await buildGroundedDatePlan({
      location,
      weather,
      preferences: refinement.nextPrefs,
      candidates,
      excludedIds,
      previousStopIds,
      changesFromPrevious: refinement.changes,
      keys: body.keys,
    });
    updatedPlan.version = (existing.plan.version ?? 1) + 1;

    const now = new Date().toISOString();
    const updatedSession: PlannerSession = {
      ...existing,
      updatedAt: now,
      location,
      weather,
      preferences: refinement.nextPrefs,
      candidates,
      plan: updatedPlan,
      history: [
        ...existing.history,
        {
          id: createSessionId(),
          role: "user",
          text: reply,
          timestamp: now,
        },
        {
          id: createSessionId(),
          role: "assistant",
          text: `Updated plan: ${refinement.changes.join("; ")}.`,
          timestamp: now,
          changes: refinement.changes,
        },
      ],
    };

    saveSession(updatedSession);
    return NextResponse.json({ session: updatedSession });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to refine date plan";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
