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
 * How the page header shows the limits on a desktop: coloured percents with
 * the 5-hour reset (`numbers`), both windows with bars and resets in two rows
 * (`bars`) or in one line (`line`), the window that runs out first leading
 * with its forecast (`forecast`), every provider's worst window by its icon
 * (`providers`), the provider's icon and one large percent (`icon`), or
 * nothing. Narrower than 40rem (a phone) every mode but `icon` and `off`
 * shows a dot and the worst percent.
 * Values from 0.4.22 builds before this one ("rings") read as the default.
 */
export const HEADER_SHOW = setting(["numbers", "bars", "line", "icon", "forecast", "providers", "off"], "numbers");
export type HeaderShow = (typeof HEADER_SHOW.values)[number];

/**
 * How the sidebar-footer button draws the limits: two concentric rings (the
 * 5-hour window outside, the weekly one inside) or one ring for the worst
 * window with the even-pace tick. There is no "off": bb's own More →
 * Customize footer takes the button out of the footer.
 */
export const SIDEBAR_SHOW = setting(["rings", "ring"], "rings");
export type SidebarShow = (typeof SIDEBAR_SHOW.values)[number];

/**
 * How the open floating widget draws the limits: big numbers (per provider a
 * small name over the two percents in large type) or lines (one line per
 * provider with its 5-hour and weekly percents). The fold into the ring badge
 * is the same for both.
 */
export const FLOAT_STYLE = setting(["big", "lines"], "big");
export type FloatStyle = (typeof FLOAT_STYLE.values)[number];

/**
 * How the limits card (from the sidebar ring and from the header limits)
 * draws a provider: rows (one line per window with bar, percent and the time
 * to reset) or big numbers (each window's percent in large type over its
 * short label). Host tabs, provider names and the action row are the same.
 */
export const CARD_STYLE = setting(["rows", "big"], "rows");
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
 * Which Account Pooler accounts get limit pushes while the pool is shown:
 * none, the ones the pool gives new chats (`picked`), or all. bb before 0.52
 * does not say which it gives, so there `picked` sends nothing.
 */
export const NOTIFY_POOL = setting(["off", "picked", "all"], "picked");
export type NotifyPool = (typeof NOTIFY_POOL.values)[number];

/** When auto-compact runs once a thread at its threshold goes idle; see `compact-timing.ts`. */
export const COMPACT_TIMING = setting(["idle", "cache"], "idle");
export type CompactTiming = (typeof COMPACT_TIMING.values)[number];
