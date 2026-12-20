import { describe, expect, it } from "vitest";
import { hideProvider } from "../src/server/rpc";
import { isHidden, parseHiddenProviders } from "../src/shared/hidden-providers";

describe("parseHiddenProviders", () => {
  it("is empty for an empty or missing value and for anything but a string", () => {
    expect(parseHiddenProviders("")).toEqual([]);
    expect(parseHiddenProviders("  ,, ")).toEqual([]);
    expect(parseHiddenProviders(undefined)).toEqual([]);
    expect(parseHiddenProviders(null)).toEqual([]);
    expect(parseHiddenProviders(5)).toEqual([]);
    expect(parseHiddenProviders(["codex"])).toEqual([]);
  });

  it("splits on commas and whitespace, trims and lower-cases (AE7)", () => {
    expect(parseHiddenProviders(" Codex ,, nope")).toEqual(["codex", "nope"]);
    expect(parseHiddenProviders("acp-opencode, codex")).toEqual(["acp-opencode", "codex"]);
    expect(parseHiddenProviders("acp-opencode codex\n\tclaude-code")).toEqual(["acp-opencode", "codex", "claude-code"]);
  });

  it("keeps each id once", () => {
    expect(parseHiddenProviders("codex, CODEX codex")).toEqual(["codex"]);
  });
});

describe("isHidden", () => {
  it("matches the parsed ids only; an unknown id matches nothing (AE7)", () => {
    const hidden = parseHiddenProviders(" Codex ,, nope");
    expect(isHidden(hidden, "codex")).toBe(true);
    expect(isHidden(hidden, "claude-code")).toBe(false);
    expect(isHidden([], "codex")).toBe(false);
  });
});

describe("hideProvider", () => {
  it("writes the ids comma-separated, the way the parser reads them", async () => {
    let written = "";
    const write = async (values: { hiddenProviders: string }) => {
      written = values.hiddenProviders;
      return values;
    };
    await hideProvider({ read: async () => ({ hiddenProviders: "codex" }), write }, { providerId: "acp-opencode" });
    expect(written).toBe("codex, acp-opencode");
    expect(parseHiddenProviders(written)).toEqual(["codex", "acp-opencode"]);
  });
});
