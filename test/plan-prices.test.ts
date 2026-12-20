import { describe, expect, it } from "vitest";
import { planPrice } from "../src/shared/plan-prices";

describe("planPrice", () => {
  it("prices the plans bb names, per provider family", () => {
    expect(planPrice("claude-code", "Max")).toBe(100);
    expect(planPrice("claude-code", "Pro")).toBe(20);
    expect(planPrice("claude-code", "Ultra")).toBe(200);
    expect(planPrice("codex", "Plus")).toBe(20);
    expect(planPrice("codex", "Go")).toBe(8);
    expect(planPrice("codex", "K12")).toBe(20);
    expect(planPrice("codex", "Pro 200")).toBe(200);
    expect(planPrice("acp-antigravity", "Google AI Ultra (20x)")).toBe(199.99);
    expect(planPrice("Gemini", "Google AI Pro")).toBe(19.99);
    expect(planPrice("Kimi Code", "Allegretto")).toBe(39);
    expect(planPrice("Kimi Code", "Ultra")).toBe(199);
  });

  it("gives none for a label that fits several prices, an unknown label or provider", () => {
    expect(planPrice("codex", "Pro")).toBeNull();
    expect(planPrice("Gemini", "Google AI Ultra")).toBeNull();
    expect(planPrice("codex", "Business")).toBeNull();
    expect(planPrice("acp-opencode", "Pro")).toBeNull();
    expect(planPrice("claude-code", null)).toBeNull();
    expect(planPrice("claude-code", "constructor")).toBeNull();
  });
});
