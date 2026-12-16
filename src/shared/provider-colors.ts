// A colour per agent provider for the token charts. Three sources, in order:
// a brand colour for the agents people know by colour, then the icon tint bb
// itself declares for a provider (`ProviderInfo.strings.iconTint`), then a
// stable pick from a fallback palette. bb's own tints (opencode, omp, Grok
// Build, checked on bb 0.52.0) are copied into the brand table so the chart
// matches bb's icons even before the provider list loads.
//
// Pure: no SDK.

export interface ProviderColor {
  light: string;
  dark: string;
}

const same = (hex: string): ProviderColor => ({ light: hex, dark: hex });

/**
 * Keyed by the provider id without its `acp-` prefix. A key matches the id
 * itself and any id that starts with `<key>-` (`gemini` matches
 * `acp-gemini-cli`).
 */
const BRAND: ReadonlyArray<readonly [key: string, color: ProviderColor]> = [
  ["claude-code", { light: "#D97757", dark: "#E3896B" }], // Anthropic clay
  ["claude", { light: "#D97757", dark: "#E3896B" }],
  ["codex", { light: "#10A37F", dark: "#2BC49A" }], // OpenAI green
  ["openai", { light: "#10A37F", dark: "#2BC49A" }],
  ["gemini", { light: "#4285F4", dark: "#6EA0F7" }], // Google blue
  ["antigravity", { light: "#F9AB00", dark: "#FCC934" }], // Google yellow
  ["opencode", same("#2563EB")], // bb's tint
  ["omp", same("#9333EA")], // bb's tint
  ["grok", { light: "#111827", dark: "#F5F5F5" }], // bb's tint
  ["cursor", { light: "#0D9488", dark: "#2DD4BF" }], // Cursor's mark is monochrome: teal keeps it apart from Grok
  ["copilot", { light: "#DB2777", dark: "#F472B6" }],
  ["github-copilot", { light: "#DB2777", dark: "#F472B6" }],
  ["qwen", same("#615CED")],
  ["pi", { light: "#65A30D", dark: "#84CC16" }],
  ["hermes-agent", { light: "#0891B2", dark: "#22D3EE" }],
];

/** For everything else: hues the brand table uses least, light and dark. */
const FALLBACK: readonly ProviderColor[] = [
  { light: "#EA580C", dark: "#FB923C" },
  { light: "#7C3AED", dark: "#A78BFA" },
  { light: "#0284C7", dark: "#38BDF8" },
  { light: "#CA8A04", dark: "#FACC15" },
  { light: "#BE185D", dark: "#F472B6" },
  { light: "#15803D", dark: "#4ADE80" },
  { light: "#4F46E5", dark: "#818CF8" },
  { light: "#B45309", dark: "#FBBF24" },
  { light: "#0F766E", dark: "#5EEAD4" },
  { light: "#9F1239", dark: "#FB7185" },
];

/** The colour bb gave the provider's icon, as `ProviderInfo.strings.iconTint`. */
export type IconTint = { light: string; dark: string } | null | undefined;

const HEX = /^#[0-9a-f]{6}$/i;

function brandOf(providerId: string): ProviderColor | null {
  const id = providerId.toLowerCase().replace(/^acp-/, "");
  for (const [key, color] of BRAND) if (id === key || id.startsWith(`${key}-`)) return color;
  return null;
}

/** A small, stable string hash (FNV-1a). */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * A colour for each id. Brand colours and bb's tints first; the other ids
 * take fallback colours in id order, each starting at its hash and moving to
 * the next colour another fallback id already took, so a handful of custom
 * agents never share one. An id keeps its colour unless a new id collides
 * with it in that order.
 */
export function providerColors(providerIds: readonly string[], tintOf: (providerId: string) => IconTint = () => null): Map<string, ProviderColor> {
  const colors = new Map<string, ProviderColor>();
  const rest: string[] = [];
  for (const id of [...new Set(providerIds)].sort()) {
    const brand = brandOf(id);
    const tint = tintOf(id);
    if (brand !== null) colors.set(id, brand);
    else if (tint && HEX.test(tint.light) && HEX.test(tint.dark)) colors.set(id, tint);
    else rest.push(id);
  }
  const taken = new Set<number>();
  for (const id of rest) {
    let index = hash(id) % FALLBACK.length;
    for (let step = 0; step < FALLBACK.length && taken.has(index); step++) index = (index + 1) % FALLBACK.length;
    taken.add(index);
    colors.set(id, FALLBACK[index]!);
  }
  return colors;
}
