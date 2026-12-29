// The settings that take one value of a fixed list: the values in the
// settings form's order, the default, and a parser that reads a stored value
// back, or the default for anything unknown.

/** One setting's values and default; the default must be one of the values. */
function setting<const V extends readonly [string, ...string[]]>(values: V, fallback: V[number]) {
  return {
    values,
    default: fallback,
    parse: (value: unknown): V[number] => ((values as readonly unknown[]).includes(value) ? (value as V[number]) : fallback),
  };
}

/**
 * Plugin UI language. bb gives plugins no locale, so it is a plugin setting.
 * `auto` follows the browser: Russian for a Russian browser language, else
 * English. The server has no browser; it uses the language the app last
 * reported (`setClientLanguage`), English before any report.
 */
export const LANGUAGE = setting(["auto", "en", "ru"], "auto");
export type LanguageSetting = (typeof LANGUAGE.values)[number];

/** A language the texts exist in. */
export const LANG = setting(["en", "ru"], "en");
export type Lang = (typeof LANG.values)[number];

/** The language a browser's language tag (`navigator.language`) asks for. */
export function browserLang(tag: unknown): Lang {
  return typeof tag === "string" && /^ru(-|$)/i.test(tag) ? "ru" : "en";
}

/** The texts' language: the setting, or for `auto` the client's, else English. */
export function resolveLang(value: LanguageSetting, client: Lang | null): Lang {
  return value === "auto" ? (client ?? "en") : value;
}

/**
 * What the limit indicators show: the share of a window left or the share
 * used. The tones do not change with it: little left is red either way.
 * Context fill, thresholds and the CLI always speak of the share used.
 */
export const PERCENT_MODE = setting(["left", "used"], "left");
export type PercentMode = (typeof PERCENT_MODE.values)[number];

/**
 * How the page header shows the limits on a desktop: the 5-hour and weekly
 * windows with bars and resets in two rows (`bars`) or in one line (`line`),
 * the provider's icon and one large percent (`icon`), every provider's worst
 * window by its icon (`providers`), or nothing. Narrower than 40rem (a phone)
 * every mode but `icon` and `off` shows a dot and the worst percent. A value
 * that is gone (`numbers` and `forecast` until 0.4.88) reads as the default,
 * here and in bb.
 */
export const HEADER_SHOW = setting(["bars", "line", "icon", "providers", "off"], "bars");
export type HeaderShow = (typeof HEADER_SHOW.values)[number];

/**
 * The thread's own limits beside the composer's model picker: a tile of two
 * bars, two rings, or nothing. On a phone the same setting draws a thin line
 * over the folded composer, which has no room for either.
 */
export const COMPOSER_LIMITS = setting(["bars", "rings", "off"], "off");
export type ComposerLimits = (typeof COMPOSER_LIMITS.values)[number];

/**
 * The floating widget: off, or how its open panel draws the limits: lines
 * (one line per provider with its 5-hour and weekly percents) or big numbers
 * (per provider the two percents in large type, as in the limits card). The fold
 * into the ring badge is the same for both.
 */
export const FLOAT_WIDGET = setting(["off", "lines", "big"], "off");
export type FloatWidget = (typeof FLOAT_WIDGET.values)[number];

/**
 * The cost at API prices: not at all (no price table is downloaded), in the
 * home page's Tokens section, or there and beside the header limits for the
 * open thread.
 */
export const API_COST = setting(["off", "home", "header"], "header");
export type ApiCost = (typeof API_COST.values)[number];

/**
 * Which limit pushes are sent: none, the ones about a limit running short
 * (the threshold and the run-out), or also «will not last to its reset» and
 * «the limit is back».
 */
export const LIMIT_PUSHES = setting(["off", "low", "all"], "all");
export type LimitPushes = (typeof LIMIT_PUSHES.values)[number];

/** How often the limits are polled: `auto` slows down while bb is idle (`pollMinutes`), a number of minutes stays the same. */
export const POLL_EVERY = setting(["auto", "1", "3", "10"], "auto");
export type PollEvery = (typeof POLL_EVERY.values)[number];

/**
 * How the limits card (from the sidebar ring and from the header limits)
 * draws a provider: rows (one line per window with bar, percent and the time
 * to reset), big numbers (the 5-hour and weekly percents in large type under
 * their labels and resets, other windows a line each) or rings (the same two
 * windows as rings with the percent inside). Host tabs, provider names and the action row are the same.
 * Not in the settings form: the card's own switch sets it, the server keeps it.
 */
export const CARD_STYLE = setting(["rows", "big", "rings"], "rows");
export type CardStyle = (typeof CARD_STYLE.values)[number];

/**
 * Whether and where the widgets show bb's Account Pooler (the built-in
 * `account-pool` plugin): `off` hides it; `first` makes the pool the first
 * tab of the limits card and the source the compact widgets (band, header,
 * sidebar ring, floating widget) draw from; `after` adds it as the last tab,
 * after the machines, and leaves the compact widgets on the machines.
 */
export const ACCOUNT_POOL = setting(["off", "first", "after"], "off");
export type AccountPool = (typeof ACCOUNT_POOL.values)[number];

/**
 * Auto-compact: off, or when it runs once a thread at its threshold goes idle
 * (see `compact-timing.ts`). A thread that turns it on for itself while this
 * is off compacts at once.
 */
export const AUTO_COMPACT = setting(["off", "idle", "cache"], "off");
export type AutoCompact = (typeof AUTO_COMPACT.values)[number];
