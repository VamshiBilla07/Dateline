import crypto from "crypto";
import { PlannerSession } from "./types";

const globalForSessions = globalThis as unknown as {
  __sparkDateSessions?: Map<string, PlannerSession>;
};

const sessions =
  globalForSessions.__sparkDateSessions ?? new Map<string, PlannerSession>();

if (!globalForSessions.__sparkDateSessions) {
  globalForSessions.__sparkDateSessions = sessions;
}

export function createSessionId(): string {
  return crypto.randomUUID();
}

export function saveSession(session: PlannerSession): void {
  sessions.set(session.id, session);
}

export function getSession(id: string): PlannerSession | undefined {
  return sessions.get(id);
}
