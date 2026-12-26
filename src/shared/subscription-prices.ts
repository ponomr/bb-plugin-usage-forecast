// The `subscriptionPrices` setting: each provider's subscription price in USD
// per month, for the Tokens view's payback line (the period's cost at API
// prices against the subscription's price for the same time). The plugin
// cannot know what a plan costs, so only what the user enters counts.

/** Average month length, so a 30-day period weighs a little under one month. */
export const MONTH_MS = (365.25 / 12) * 24 * 3_600_000;

/**
 * A comma inside a number, not between pairs: one or two digits after it are
 * cents, three are thousands, and the pair ends there.
 */
const NUMBER_COMMA = /(\d),(\d{1,3})(?=\s*\$?\s*(?:[,;\n]|$))/g;

/**
 * «claude-code=200, codex: 20» → {"claude-code": 200, codex: 20}. Pairs are
 * split on commas, semicolons and line breaks; the id and the price on `=`
 * or `:`. Ids are trimmed and lower-cased; a price may carry `$` and a decimal
 * comma («4,99»). A pair without a positive finite price is skipped; a
 * repeated id keeps the last.
 */
export function parseSubscriptionPrices(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (typeof raw !== "string") return out;
  const text = raw.replace(NUMBER_COMMA, (_, before: string, after: string) => (after.length === 3 ? before + after : `${before}.${after}`));
  for (const pair of text.split(/[,;\n]+/)) {
    const match = /^\s*([^=:\s]+)\s*[=:]\s*\$?\s*([0-9]+(?:\.[0-9]+)?)\s*\$?\s*$/.exec(pair);
    if (match === null) continue;
    const price = Number(match[2]);
    if (Number.isFinite(price) && price > 0) out[match[1]!.toLowerCase()] = price;
  }
  return out;
}

/** The price of a provider's subscription, or null when the setting names none. */
export function subscriptionPrice(prices: Readonly<Record<string, number>>, providerId: string): number | null {
  const id = providerId.trim().toLowerCase();
  return Object.hasOwn(prices, id) ? prices[id]! : null;
}
