import { describe, expect, it } from "vitest";
import { shortWindowLabel, windowLabel } from "../src/app/format";
import { en, ru } from "../src/app/i18n";

describe("window labels", () => {
  it("keeps the standard labels", () => {
    expect(shortWindowLabel(en, "Current session")).toBe("5H");
    expect(shortWindowLabel(en, "Weekly limit")).toBe("W");
    expect(shortWindowLabel(en, "Fable", "fable")).toBe("F");
    expect(windowLabel(en, "Weekly limit")).toBe("Weekly");
  });

  it("names Antigravity's grouped windows by group and span", () => {
    expect(shortWindowLabel(en, "Gemini Models: Five Hour Limit", "Gemini")).toBe("Gemini 5H");
    expect(shortWindowLabel(en, "Gemini Models: Weekly Limit", "Gemini")).toBe("Gemini W");
    expect(shortWindowLabel(en, "Claude and GPT models: Five Hour Limit", "Claude and GPT")).toBe("Claude 5H");
    expect(shortWindowLabel(ru, "Claude and GPT models: Weekly Limit", "Claude and GPT")).toBe("Claude Нед");
    expect(windowLabel(en, "Gemini Models: Five Hour Limit", "Gemini")).toBe("Gemini 5 Hour");
    expect(shortWindowLabel(en, "Gemini Models: Weekly Limit")).toBe("Gemini W");
  });
});
