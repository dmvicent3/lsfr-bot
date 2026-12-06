import { sessionKey } from "../channels/decisions.ts";
import type { EventSchedule, Session } from "../types.ts";

/** The opt-in race ping goes out this long before the start. */
export const RACE_ALERT_LEAD_MS = 5 * 60_000;

/** The main race's session id per source: F2/F3 call theirs the feature race. */
const RACE_IDS: ReadonlySet<string> = new Set(["race", "feature"]);

const isRace = (s: Session): boolean => RACE_IDS.has(s.sessionId);

/** Sent race alerts sit in the sent-pings table under this session id, beside the normal ping. */
export const raceAlertId = (sessionId: string): string => `${sessionId}@5m`;

/** The event's main race, or null when it has none (a WRC rally). */
export function raceOf(event: EventSchedule): Session | null {
  return event.sessions.findLast(isRace) ?? null;
}

export function raceAlertSent(race: Session, sent: ReadonlySet<string>): boolean {
  return sent.has(sessionKey({ eventId: race.eventId, sessionId: raceAlertId(race.sessionId) }));
}

/** Races starting within the alert lead whose alert hasn't gone out. */
export function raceAlertsDue(
  sessions: Session[],
  sent: ReadonlySet<string>,
  now: number,
): Session[] {
  return sessions.filter((s) => {
    const start = s.start.getTime();

    return isRace(s) && start - RACE_ALERT_LEAD_MS <= now && now < start && !raceAlertSent(s, sent);
  });
}
