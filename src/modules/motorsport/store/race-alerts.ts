import type { SeriesKey } from "../types.ts";
import type { Database } from "bun:sqlite";

/** motorsport_race_alerts: who asked for a one-time ping 5 minutes before a race. */
export class RaceAlertStore {
  constructor(private readonly db: Database) {}

  /** Returns true when the alert is now set, false when it was removed. */
  toggle(userId: string, s: SeriesKey, eventId: string, sessionId: string): boolean {
    const params = [userId, s, eventId, sessionId];
    const removed = this.db.run(
      "DELETE FROM motorsport_race_alerts WHERE user_id = ? AND series = ? AND event_id = ? AND session_id = ?",
      params,
    );

    if (removed.changes > 0) return false;

    this.db.run(
      "INSERT INTO motorsport_race_alerts (user_id, series, event_id, session_id) VALUES (?, ?, ?, ?)",
      params,
    );

    return true;
  }

  users(s: SeriesKey, eventId: string, sessionId: string): string[] {
    return this.db
      .query<{ user_id: string }, [string, string, string]>(
        "SELECT user_id FROM motorsport_race_alerts WHERE series = ? AND event_id = ? AND session_id = ? ORDER BY user_id",
      )
      .all(s, eventId, sessionId)
      .map((row) => row.user_id);
  }

  clear(s: SeriesKey, eventId: string, sessionId: string): void {
    this.db.run(
      "DELETE FROM motorsport_race_alerts WHERE series = ? AND event_id = ? AND session_id = ?",
      [s, eventId, sessionId],
    );
  }
}
