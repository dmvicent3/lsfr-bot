import { MessageFlags } from "discord.js";
import type { ComponentHandler } from "../../../core/types.ts";
import { toggleRaceAlert } from "../pings/race-alert-action.ts";
import { MotorsportRepo } from "../repo.ts";
import { toSeriesKey } from "../series.ts";

/** "5 min before race" button: toggles the viewer's one-time ping before the event's race. */
export const raceAlert: ComponentHandler = {
  id: "motorsport:racealert",
  async handle(i, args, ctx) {
    const text = toggleRaceAlert(
      new MotorsportRepo(ctx.db),
      { userId: i.user.id, now: Date.now() },
      { series: toSeriesKey(args[0] ?? ""), eventId: args[1] ?? "" },
    );
    await i.reply({ content: text, flags: MessageFlags.Ephemeral });
  },
};
