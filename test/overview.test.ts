// The marketplace drops an overview above its limit without a word
// (docs/marketplace.md); `bb plugin publish --check` is not part of CI.

import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("PLUGIN_OVERVIEW.md fits the marketplace's 4,000 characters", () => {
  expect(readFileSync("PLUGIN_OVERVIEW.md", "utf8").trim().length).toBeLessThanOrEqual(4000);
});
