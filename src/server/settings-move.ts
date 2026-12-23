// 0.4.88 merged eleven settings into five and took three out of the form.
// bb keeps the values of settings a plugin no longer defines and gives them
// only to a handle that defines them, so the first load after the upgrade
// defines the old ones once more, writes their values to the new settings and
// marks the move in KV. The form lists the old ones until the plugin reloads
// (bb has no hidden settings), so the server reloads it at the end of that
// load; the next load finds the mark and defines the new ones only.
// The old values stay in bb's database, so an older version still finds them.
//
// The move leaves off what was off: pushes with only one of «won't last» and
// «is back» on become `low`, without the other one. The exception is
// `limitNotifyPool: off`, which has no successor: pool accounts follow
// `limitPushes`.

import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { API_COST, AUTO_COMPACT, CARD_STYLE, FLOAT_WIDGET, LIMIT_PUSHES, POLL_EVERY, type ApiCost, type AutoCompact, type CardStyle, type FloatWidget, type LimitPushes, type PollEvery } from "../shared/setting-enums";
import type { Storage } from "./storage";

/** The old settings' values; anything missing or of a wrong type counts as its old default. */
type OldSettings = Record<string, unknown>;

type NewSettings = {
  floatWidget: FloatWidget;
  apiCost: ApiCost;
  limitPushes: LimitPushes;
  pollEvery: PollEvery;
  autoCompact: AutoCompact;
};

/** Fixed intervals to choose from, in minutes. */
const MINUTES = [1, 3, 10] as const;

function pollEvery(minutes: number, slowWhenIdle: boolean): PollEvery {
  // On a tie the shorter one: never older numbers than were asked for.
  const nearest = MINUTES.reduce((a, b) => (Math.abs(b - minutes) < Math.abs(a - minutes) ? b : a));
  // Slowing down to 10 minutes changes nothing for a 10-minute interval.
  return slowWhenIdle && nearest !== 10 ? "auto" : (String(nearest) as `${typeof nearest}`);
}

/** What the old settings come to. */
export function moved(old: OldSettings): { settings: NewSettings; cardStyle: CardStyle } {
  const pace = old.limitNotifyPace !== false;
  const reset = old.limitNotifyReset !== false;
  return {
    settings: {
      floatWidget: old.showFloat === true ? (old.floatStyle === "lines" ? "lines" : "big") : "off",
      apiCost: old.apiPrices === false ? "off" : old.showThreadCost === false ? "home" : "header",
      limitPushes: old.limitNotifyEnabled === false ? "off" : pace && reset ? "all" : "low",
      pollEvery: pollEvery(typeof old.pollIntervalMinutes === "number" ? old.pollIntervalMinutes : 2, old.pollSlowWhenIdle !== false),
      autoCompact: old.autoCompactEnabled === true ? (old.autoCompactTiming === "cache" ? "cache" : "idle") : "off",
    },
    cardStyle: CARD_STYLE.parse(old.cardStyle),
  };
}

const DEFAULTS: NewSettings = {
  floatWidget: FLOAT_WIDGET.default,
  apiCost: API_COST.default,
  limitPushes: LIMIT_PUSHES.default,
  pollEvery: POLL_EVERY.default,
  autoCompact: AUTO_COMPACT.default,
};

interface MoveDeps {
  define: BbPluginApi["settings"]["define"];
  /** Writes to the new settings. */
  write: (values: Partial<NewSettings>) => Promise<unknown>;
  storage: Pick<Storage, "settingsMoved" | "setSettingsMoved" | "isEmpty" | "setCardStyle">;
  log: { info(message: string): void };
}

/**
 * Moves the old settings once. Runs before anything reads the new ones, so no
 * poll, push or compact sees a default in place of a choice; an error fails
 * the load for the same reason. True when the form now lists the old settings
 * and the plugin has to reload; false once the mark does not read back, so a
 * failed write cannot loop.
 */
export async function moveSettings({ define, write, storage, log }: MoveDeps): Promise<boolean> {
  if (await storage.settingsMoved()) return false;
  // A new install has nothing to move.
  if (await storage.isEmpty()) {
    await storage.setSettingsMoved();
    return false;
  }
  const old = await define({
    showFloat: { type: "boolean", label: "showFloat" },
    floatStyle: { type: "string", label: "floatStyle" },
    cardStyle: { type: "string", label: "cardStyle" },
    showThreadCost: { type: "boolean", label: "showThreadCost" },
    apiPrices: { type: "boolean", label: "apiPrices" },
    limitNotifyEnabled: { type: "boolean", label: "limitNotifyEnabled" },
    limitNotifyPace: { type: "boolean", label: "limitNotifyPace" },
    limitNotifyReset: { type: "boolean", label: "limitNotifyReset" },
    pollIntervalMinutes: { type: "number", label: "pollIntervalMinutes" },
    pollSlowWhenIdle: { type: "boolean", label: "pollSlowWhenIdle" },
    autoCompactEnabled: { type: "boolean", label: "autoCompactEnabled" },
    autoCompactTiming: { type: "string", label: "autoCompactTiming" },
  }).get();
  const { settings, cardStyle } = moved(old);
  // A default stays unset, as for a user who never touched it.
  const chosen = Object.fromEntries(Object.entries(settings).filter(([key, value]) => value !== DEFAULTS[key as keyof NewSettings])) as Partial<NewSettings>;
  if (Object.keys(chosen).length > 0) await write(chosen);
  if (cardStyle !== CARD_STYLE.default) await storage.setCardStyle(cardStyle);
  await storage.setSettingsMoved();
  log.info(`settings moved: ${JSON.stringify({ ...settings, cardStyle })}`);
  return storage.settingsMoved();
}
