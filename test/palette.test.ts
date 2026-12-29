// The widgets share one palette: the fill classes spell TONE_HEX, which the
// footer ring draws inline. Text has its own, darker colours in the light theme.
import { describe, expect, it } from "vitest";
import { FILL_CLASS, INK_CLASS, RING_CLASS, SELECTED, SURFACE, TONE_HEX, tabClass } from "../src/app/ui";

/** WCAG relative luminance of a #rrggbb colour. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

describe("palette", () => {
  // A card, then the header pill in bb's default light theme and in a tinted one
  // (both measured on 2026-12-22).
  it.each(["#ffffff", "#f0f0f0", "#e6f0e8"])("light-theme text keeps 4.5:1 on %s", (background) => {
    for (const tone of ["normal", "amber", "red"] as const) {
      const light = /^text-\[(#[0-9a-f]{6})\]/.exec(INK_CLASS[tone])?.[1];
      expect(contrast(light!, background), tone).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("the widgets' surface is opaque: content scrolls under the header pill", () => {
    expect(SURFACE).toContain(" bg-");
    expect(SURFACE).not.toMatch(/bg-[a-z-]+\/\d|transparent/);
  });

  it("a chosen tab is a foreground tint: a muted fill would not show on the surface", () => {
    expect(tabClass(true)).toContain(SELECTED);
    expect(tabClass(false)).not.toContain(SELECTED);
    expect(SELECTED).not.toContain("bg-muted");
  });

  it("every tone's fill and ring classes use its TONE_HEX colours, light and dark", () => {
    for (const [tone, [light, dark]] of Object.entries(TONE_HEX)) {
      expect(FILL_CLASS[tone as keyof typeof TONE_HEX]).toBe(`bg-[${light}] dark:bg-[${dark}]`);
      expect(RING_CLASS[tone as keyof typeof TONE_HEX]).toBe(`text-[${light}] dark:text-[${dark}]`);
    }
  });
});
