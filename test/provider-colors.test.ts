import { describe, expect, it } from "vitest";
import { providerColors } from "../src/shared/provider-colors";

describe("providerColors", () => {
  it("gives the popular agents their brand colours, with and without the acp- prefix", () => {
    const c = providerColors(["claude-code", "codex", "acp-gemini-cli", "acp-cursor", "acp-opencode", "acp-grok", "pi"]);
    expect(c.get("claude-code")).toEqual({ light: "#D97757", dark: "#E3896B" });
    expect(c.get("codex")!.light).toBe("#10A37F");
    expect(c.get("acp-gemini-cli")!.light).toBe("#4285F4");
    expect(c.get("acp-opencode")!.light).toBe("#2563EB");
    expect(c.get("acp-grok")).toEqual({ light: "#111827", dark: "#F5F5F5" });
    expect(c.get("acp-cursor")).toBeDefined();
    expect(c.get("pi")).toBeDefined();
  });

  it("a prefix match needs a dash: `pilot` is not Pi", () => {
    const c = providerColors(["pi", "acp-pilot"]);
    expect(c.get("acp-pilot")).not.toEqual(c.get("pi"));
  });

  it("uses bb's icon tint next, and ignores a malformed one", () => {
    const tint = { light: "#123456", dark: "#abcdef" };
    const c = providerColors(["acp-new", "acp-bad"], (id) => (id === "acp-new" ? tint : { light: "red", dark: "blue" }));
    expect(c.get("acp-new")).toEqual(tint);
    expect(c.get("acp-bad")!.light).toMatch(/^#[0-9A-F]{6}$/);
  });

  it("custom agents get distinct fallback colours that stay put", () => {
    const ids = ["acp-kaya", "acp-hera", "acp-porfyry", "acp-one", "acp-two"];
    const c = providerColors(ids);
    expect(new Set(ids.map((id) => c.get(id)!.light)).size).toBe(ids.length);
    expect(providerColors([...ids].reverse()).get("acp-kaya")).toEqual(c.get("acp-kaya"));
  });
});
