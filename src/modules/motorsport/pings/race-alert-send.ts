import { log } from "../../../core/log.ts";
import { PING_DELETE_AFTER_MS } from "../channels/decisions.ts";
import type { SeriesChannel } from "../channels/types.ts";
import { raceAlertId, raceAlertsDue } from "./race-alert.ts";
import { renderRaceAlert } from "./render.ts";
import type { TickRun } from "./types.ts";

/**
 * Sends each race's 5-minute alert to the people who asked for it, once, then clears their
 * requests. A race nobody asked about is left alone, so a late request still gets its ping.
 */
export async function sendRaceAlerts(run: TickRun, channel: SeriesChannel): Promise<void> {
  const { repo, followed: f, now } = run;
  const due = raceAlertsDue(repo.sessions.list(f.series), repo.pings.sentKeys(f.series), now);

  for (const race of due) {
    const { eventId, sessionId } = race;
    const payload = renderRaceAlert(race, repo.raceAlerts.users(f.series, eventId, sessionId));

    if (!payload) continue;

    const message = await channel.send(payload);
    repo.pings.insert({
      series: f.series,
      eventId,
      sessionId: raceAlertId(sessionId),
      channelId: channel.id,
      messageId: message.id,
      deleteAt: race.start.getTime() + PING_DELETE_AFTER_MS,
    });
    repo.raceAlerts.clear(f.series, eventId, sessionId);
    log.info("motorsport:tick", `${f.series} ${eventId}/${sessionId} race alert sent`);
  }
}
