// The widgets share one palette: the fill classes spell TONE_HEX, which the
// footer ring draws inline.
import { describe, expect, it } from "vitest";
import { FILL_CLASS, TONE_HEX } from "../src/app/ui";

describe("palette", () => {
  it("every tone's fill class uses its TONE_HEX colours, light and dark", () => {
    for (const [tone, [light, dark]] of Object.entries(TONE_HEX)) {
      expect(FILL_CLASS[tone as keyof typeof TONE_HEX]).toBe(`bg-[${light}] dark:bg-[${dark}]`);
    }
  });
});
