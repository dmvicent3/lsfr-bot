import { groupEvents } from "../channels/decisions.ts";
import { timestamp } from "../format.ts";
import type { MotorsportRepo } from "../repo.ts";
import type { SessionRef, Viewer } from "../types.ts";
import { notFollowedText } from "./actions.ts";
import { raceAlertSent, raceOf } from "./race-alert.ts";

/** Turns the viewer's one-time ping 5 minutes before the event's race on or off. Returns the reply text. */
export function toggleRaceAlert(
  repo: MotorsportRepo,
  { userId, now }: Viewer,
  { series, eventId }: Omit<SessionRef, "sessionId">,
): string {
  if (!repo.followed.get(series)) return notFollowedText(series);

  const event = groupEvents(repo.sessions.list(series)).find((e) => e.eventId === eventId);
  const race = event ? raceOf(event) : null;

  if (!race) return "That event has no race on the schedule.";

  const name = `${race.eventName} ${race.title}`;

  if (race.start.getTime() <= now) return `${name} has already started.`;

  if (raceAlertSent(race, repo.pings.sentKeys(series))) {
    return `The 5-minute ping for ${name} has already gone out.`;
  }

  const set = repo.raceAlerts.toggle(userId, series, eventId, race.sessionId);

  if (!set) return `5-minute ping for ${name} removed.`;

  return `You'll be pinged once, 5 minutes before ${name} (${timestamp(race.start, "f")}). Click again to cancel.`;
}
