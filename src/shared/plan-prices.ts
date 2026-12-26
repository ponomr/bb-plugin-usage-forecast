// Public monthly list prices (USD, billed monthly) of the subscription plans
// that bb reports as a provider's `planLabel`, for the payback line when the
// `subscriptionPrices` setting names no price. Read on 2026-12-19 from:
//   Claude      https://claude.com/pricing        Pro $20, Max $100 (5×; also
//               when the multiplier is not known) or $200 (20×), Ultra $200
//   ChatGPT     https://chatgpt.com/pricing       Go $8, Plus $20, Pro 100/200/500
//   Google AI   https://gemini.google/subscriptions/  AI Plus $4.99, AI Pro $19.99,
//               AI Ultra 5x $99.99, AI Ultra 20x $199.99
//   Kimi        https://www.kimi.com/membership/pricing  Plus $19, Pro $39, Max $99,
//               Ultra $199 (earlier names Moderato, Allegretto, Allegro, Vivace)
// ChatGPT «K12» (an education plan, not on the public page) is $20: the
// owner's price, 2026-12-20.
// A label that fits more than one price (ChatGPT «Pro», Google «Ultra»)
// gives none: the setting has to name it. Team and business seats are left
// out: their price depends on billing and seats.

type Family = "claude" | "openai" | "google" | "kimi";

const PRICES: Record<Family, Record<string, number>> = {
  claude: { pro: 20, max: 100, "max 5x": 100, "max 20x": 200, ultra: 200 },
  openai: { go: 8, plus: 20, k12: 20, "pro 100": 100, "pro 200": 200, "pro 500": 500 },
  google: { plus: 4.99, pro: 19.99, "ultra 5x": 99.99, "ultra 20x": 199.99 },
  kimi: {
    plus: 19,
    moderato: 19,
    pro: 39,
    allegretto: 39,
    max: 99,
    allegro: 99,
    ultra: 199,
    vivace: 199,
  },
};

/** The plan family of a bb provider id, or null for one without a price table. */
function familyOf(providerId: string): Family | null {
  const id = providerId.toLowerCase();
  if (id.includes("claude")) return "claude";
  if (id.includes("codex") || id.includes("openai") || id.includes("chatgpt")) return "openai";
  if (id.includes("gemini") || id.includes("antigravity") || id.includes("google")) return "google";
  if (id.includes("kimi")) return "kimi";
  return null;
}

/** «Google AI Ultra (20x)» → «ultra 20x», «ChatGPT Plus plan» → «plus». */
function normalize(label: string): string {
  return label
    .toLowerCase()
    .replace(/[()]/g, " ")
    .replace(/\b(claude|chatgpt|openai|google ai|google|gemini|kimi|plan|membership|subscription)\b/g, " ")
    .replace(/(\d+)\s*×/g, "$1x")
    .replace(/\s+/g, " ")
    .trim();
}

/** The plan's public monthly price, or null when the label is unknown or fits several prices. */
export function planPrice(providerId: string, planLabel: string | null | undefined): number | null {
  if (!planLabel) return null;
  const family = familyOf(providerId);
  if (family === null) return null;
  const table = PRICES[family];
  const key = normalize(planLabel);
  return Object.hasOwn(table, key) ? table[key]! : null;
}
