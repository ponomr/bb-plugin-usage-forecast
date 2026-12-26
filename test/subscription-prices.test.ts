import { describe, expect, it } from "vitest";
import { parseSubscriptionPrices, subscriptionPrice } from "../src/shared/subscription-prices";

describe("parseSubscriptionPrices", () => {
  it("reads id=price and id: price pairs split by commas, semicolons and lines", () => {
    expect(parseSubscriptionPrices("claude-code=200, Codex: $20;\nKimi Code=19")).toEqual({ "claude-code": 200, codex: 20 });
    expect(parseSubscriptionPrices("gemini = 19.99$")).toEqual({ gemini: 19.99 });
  });

  it("skips pairs without a positive price and keeps the last of a repeated id", () => {
    expect(parseSubscriptionPrices("codex=0, claude-code=abc, codex, x=5, x=7")).toEqual({ x: 7 });
    expect(parseSubscriptionPrices(undefined)).toEqual({});
    expect(parseSubscriptionPrices("")).toEqual({});
  });

  it("reads a decimal comma and a comma between thousands (UF-44)", () => {
    expect(parseSubscriptionPrices("codex=4,99")).toEqual({ codex: 4.99 });
    expect(parseSubscriptionPrices("codex=4,99, claude-code: $1,200;gemini=19,9 $\nkimi=20,x=5")).toEqual({ codex: 4.99, "claude-code": 1200, gemini: 19.9, kimi: 20, x: 5 });
    expect(parseSubscriptionPrices("codex=20,360=5")).toEqual({ codex: 20, "360": 5 });
  });

  it("looks a provider up case-insensitively", () => {
    const prices = parseSubscriptionPrices("claude-code=200");
    expect(subscriptionPrice(prices, "Claude-Code")).toBe(200);
    expect(subscriptionPrice(prices, "codex")).toBeNull();
    expect(subscriptionPrice(prices, "constructor")).toBeNull();
  });
});
