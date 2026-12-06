import { Database } from "bun:sqlite";
import { beforeEach, describe, expect, test } from "bun:test";
import { runMigrations } from "../../../../src/core/db.ts";
import { coreMigrations } from "../../../../src/core/settings.ts";
import type { SeriesChannel } from "../../../../src/modules/motorsport/channels/types.ts";
import {
  RACE_ALERT_LEAD_MS,
  raceAlertId,
  raceAlertsDue,
  raceOf,
} from "../../../../src/modules/motorsport/pings/race-alert.ts";
import { toggleRaceAlert } from "../../../../src/modules/motorsport/pings/race-alert-action.ts";
import { sendRaceAlerts } from "../../../../src/modules/motorsport/pings/race-alert-send.ts";
import { renderRaceAlert } from "../../../../src/modules/motorsport/pings/render.ts";
import type { TickRun } from "../../../../src/modules/motorsport/pings/types.ts";
import { MotorsportRepo } from "../../../../src/modules/motorsport/repo.ts";
import { motorsportMigrations } from "../../../../src/modules/motorsport/store/migrations.ts";
import type { Followed, Session } from "../../../../src/modules/motorsport/types.ts";

const MIN = 60_000;
const T = Date.parse("2026-03-15T07:00:00Z");
const EVENT = "chinese-grand-prix";

function session(sessionId: string, title: string, start: number): Session {
  return {
    series: "f1",
    eventId: EVENT,
    eventName: "Chinese Grand Prix",
    sessionId,
    title,
    start: new Date(start),
    end: new Date(start + 60 * MIN),
    pingable: true,
  };
}

const quali = session("qualifying", "Qualifying", T - 24 * 60 * MIN);
const race = session("race", "Race", T + 60 * MIN);

describe("raceOf", () => {
  test("the event's race session", () => {
    expect(raceOf({ eventId: EVENT, eventName: "E", sessions: [quali, race] })).toBe(race);
  });

  test("F2/F3 feature race", () => {
    const feature = { ...race, sessionId: "feature", title: "Feature Race" };
    const sprint = { ...race, sessionId: "sprint", title: "Sprint Race" };
    expect(raceOf({ eventId: EVENT, eventName: "E", sessions: [sprint, feature] })).toBe(feature);
  });

  test("none for a rally", () => {
    const stage = { ...race, sessionId: "ss1", title: "SS1" };
    expect(raceOf({ eventId: EVENT, eventName: "E", sessions: [stage] })).toBeNull();
  });
});

describe("raceAlertsDue", () => {
  const start = race.start.getTime();

  test("within 5 minutes of the start", () => {
    expect(raceAlertsDue([quali, race], new Set(), start - RACE_ALERT_LEAD_MS)).toEqual([race]);
    expect(raceAlertsDue([quali, race], new Set(), start - MIN)).toEqual([race]);
  });

  test("not earlier, not once started", () => {
    expect(raceAlertsDue([race], new Set(), start - RACE_ALERT_LEAD_MS - 1)).toEqual([]);
    expect(raceAlertsDue([race], new Set(), start)).toEqual([]);
  });

  test("not once sent; the normal ping doesn't count", () => {
    const now = start - MIN;
    expect(raceAlertsDue([race], new Set([`${EVENT}/race`]), now)).toEqual([race]);
    expect(raceAlertsDue([race], new Set([`${EVENT}/${raceAlertId("race")}`]), now)).toEqual([]);
  });
});

describe("renderRaceAlert", () => {
  test("mentions only the people who asked", () => {
    const payload = renderRaceAlert(race, ["a", "b"]);
    expect(payload?.content).toMatch(/^<@a> <@b> 🚦 Chinese Grand Prix Race starts <t:\d+:R>$/);
    expect(payload?.allowedMentions).toEqual({ roles: [], users: ["a", "b"] });
  });

  test("nothing when nobody asked", () => {
    expect(renderRaceAlert(race, [])).toBeNull();
  });
});

const followed: Followed = {
  series: "f1",
  channelId: "c",
  roleId: "r",
  pinnedMessageId: "m",
  pinnedEventId: null,
  channelName: null,
  renamedAt: null,
};
let repo: MotorsportRepo;

beforeEach(() => {
  const db = new Database(":memory:", { strict: true });
  runMigrations(db, [...coreMigrations, ...motorsportMigrations]);
  repo = new MotorsportRepo(db);
  repo.sessions.replace("f1", [quali, race], T);
});

describe("toggleRaceAlert", () => {
  const ref = { series: "f1" as const, eventId: EVENT };

  test("requires the series to be followed", () => {
    expect(toggleRaceAlert(repo, { userId: "u", now: T }, ref)).toContain("isn't followed");
  });

  test("turns on, then off", () => {
    repo.followed.insert(followed);
    expect(toggleRaceAlert(repo, { userId: "u", now: T }, ref)).toStartWith(
      "You'll be pinged once, 5 minutes before Chinese Grand Prix Race (<t:",
    );
    expect(repo.raceAlerts.users("f1", EVENT, "race")).toEqual(["u"]);
    expect(toggleRaceAlert(repo, { userId: "u", now: T }, ref)).toBe(
      "5-minute ping for Chinese Grand Prix Race removed.",
    );
    expect(repo.raceAlerts.users("f1", EVENT, "race")).toEqual([]);
  });

  test("refused once the race started or the alert went out", () => {
    repo.followed.insert(followed);
    const started = { userId: "u", now: race.start.getTime() };
    expect(toggleRaceAlert(repo, started, ref)).toBe(
      "Chinese Grand Prix Race has already started.",
    );
    repo.pings.insert({
      series: "f1",
      eventId: EVENT,
      sessionId: raceAlertId("race"),
      channelId: "c",
      messageId: "x",
      deleteAt: 0,
    });
    expect(toggleRaceAlert(repo, { userId: "u", now: T }, ref)).toBe(
      "The 5-minute ping for Chinese Grand Prix Race has already gone out.",
    );
  });

  test("an event without a race", () => {
    repo.followed.insert(followed);
    expect(toggleRaceAlert(repo, { userId: "u", now: T }, { ...ref, eventId: "nope" })).toBe(
      "That event has no race on the schedule.",
    );
  });
});

function fakeChannel(): { channel: SeriesChannel; sent: unknown[] } {
  const sent: unknown[] = [];
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a stand-in for the calls the sender makes
  const channel = {
    id: "c",
    send: async (payload: unknown) => {
      sent.push(payload);

      return { id: `msg${sent.length}` };
    },
  } as unknown as SeriesChannel;

  return { channel, sent };
}

describe("sendRaceAlerts", () => {
  const run = (now: number): TickRun =>
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the sender never touches the guild
    ({ repo, followed, now, leadMs: 60 * MIN }) as unknown as TickRun;
  const due = race.start.getTime() - 2 * MIN;

  test("pings the requesters once and clears their requests", async () => {
    repo.followed.insert(followed);
    repo.raceAlerts.toggle("u", "f1", EVENT, "race");
    const { channel, sent } = fakeChannel();
    await sendRaceAlerts(run(due), channel);
    await sendRaceAlerts(run(due + MIN), channel);
    expect(sent).toHaveLength(1);
    expect(repo.raceAlerts.users("f1", EVENT, "race")).toEqual([]);
    expect(repo.pings.sentKeys("f1").has(`${EVENT}/race@5m`)).toBe(true);
    expect(repo.pings.dueDeletes(race.start.getTime() + 3 * 60 * MIN)).toHaveLength(1);
  });

  test("nothing sent or marked when nobody asked", async () => {
    const { channel, sent } = fakeChannel();
    await sendRaceAlerts(run(due), channel);
    expect(sent).toHaveLength(0);
    expect(repo.pings.sentKeys("f1").size).toBe(0);
  });
});
