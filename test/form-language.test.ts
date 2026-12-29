// The settings form follows the `language` setting: the relabeler, the string
// table and server.ts through the fake host.

import { createFakePluginHost } from "@get-bb/plugin-sdk/testing";
import { describe, expect, it, vi } from "vitest";
import plugin from "../server";
import { FORM } from "../src/app/i18n";
import { CLIENT_LANGUAGE_HOLD_MS, formRelabeler, RELOAD_DELAY_MS, takesClientLanguage } from "../src/server/form-language";
import { parseSettings } from "../src/server/threads";
import { API_COST, AUTO_COMPACT, COMPOSER_LIMITS, FLOAT_WIDGET, HEADER_SHOW, LANGUAGE, LIMIT_PUSHES, PERCENT_MODE, POLL_EVERY, type Lang } from "../src/shared/setting-enums";

const settle = (ms = 20) => new Promise((r) => setTimeout(r, ms));

function deps(initial: Lang, opts: { drop?: boolean } = {}) {
  let stored = initial;
  const scheduled: (() => void)[] = [];
  const d = {
    stored: async () => stored,
    store: vi.fn(async (lang: Lang) => {
      if (!opts.drop) stored = lang;
    }),
    reload: vi.fn(async () => ({ ok: true })),
    log: { info: vi.fn(), warn: vi.fn() },
    schedule: (run: () => void) => void scheduled.push(run),
  };
  return { d, scheduled, stored: () => stored };
}

describe("formRelabeler", () => {
  it("does nothing for the language the form already has", async () => {
    const { d, scheduled } = deps("en");
    await formRelabeler("en", d)("en");
    expect(d.store).not.toHaveBeenCalled();
    expect(scheduled).toHaveLength(0);
  });

  it("reloads a form that lists settings the next load drops, once and in the same language", async () => {
    const { d, scheduled } = deps("en");
    const relabel = formRelabeler("en", d, true);
    await relabel("en");
    await relabel("en");
    expect(scheduled).toHaveLength(1);
  });

  it("stores a new language and reloads once per load", async () => {
    const { d, scheduled, stored } = deps("en");
    const relabel = formRelabeler("en", d);
    await relabel("ru");
    await relabel("ru");
    expect(stored()).toBe("ru");
    expect(scheduled).toHaveLength(1);
    scheduled[0]!();
    expect(d.reload).toHaveBeenCalledTimes(1);
  });

  it("does not reload when the language does not read back, so a failed write cannot loop", async () => {
    const { d, scheduled } = deps("en", { drop: true });
    await formRelabeler("en", d)("ru");
    expect(scheduled).toHaveLength(0);
    expect(d.log.warn).toHaveBeenCalled();
  });

  it("takes the next change after a write that failed or did not stick (UF-44)", async () => {
    for (const fail of [async () => Promise.reject(new Error("kv down")), async () => {}]) {
      const { d, scheduled } = deps("en");
      const relabel = formRelabeler("en", d);
      d.store.mockImplementationOnce(fail);
      await relabel("ru");
      expect(scheduled).toHaveLength(0);
      await relabel("ru");
      expect(scheduled).toHaveLength(1);
    }
  });

  it("logs a failed write or reload instead of throwing", async () => {
    const { d, scheduled } = deps("en");
    d.store.mockRejectedValueOnce(new Error("kv down"));
    await formRelabeler("en", d)("ru");
    expect(scheduled).toHaveLength(0);

    d.reload.mockRejectedValueOnce(new Error("busy"));
    await formRelabeler("en", d)("ru");
    scheduled[0]!();
    await settle();
    expect(d.log.warn).toHaveBeenLastCalledWith(expect.stringContaining("busy"));
  });
});

describe("the client's language for auto (UF-37)", () => {
  it("takes a first report and a change only after the hold", () => {
    expect(takesClientLanguage(null, "ru", 0)).toBe(true);
    expect(takesClientLanguage({ lang: "ru", at: 0 }, "ru", CLIENT_LANGUAGE_HOLD_MS * 2)).toBe(false);
    expect(takesClientLanguage({ lang: "ru", at: 0 }, "en", CLIENT_LANGUAGE_HOLD_MS - 1)).toBe(false);
    expect(takesClientLanguage({ lang: "ru", at: 0 }, "en", CLIENT_LANGUAGE_HOLD_MS)).toBe(true);
  });

  it("gives the server's texts the client's language under auto only", () => {
    expect(parseSettings({}, "ru").language).toBe("ru");
    expect(parseSettings({}, null).language).toBe("en");
    expect(parseSettings({ language: "en" }, "ru").language).toBe("en");
    expect(parseSettings({ language: "ru" }, null).language).toBe("ru");
  });
});

describe("FORM", () => {
  it("names every option of every select in both languages", () => {
    for (const lang of ["en", "ru"] as const) {
      const f = FORM[lang];
      expect(Object.keys(f.percentMode.options).sort()).toEqual([...PERCENT_MODE.values].sort());
      expect(Object.keys(f.headerShow.options).sort()).toEqual([...HEADER_SHOW.values].sort());
      expect(Object.keys(f.composerLimits.options).sort()).toEqual([...COMPOSER_LIMITS.values].sort());
      expect(Object.keys(f.floatWidget.options).sort()).toEqual([...FLOAT_WIDGET.values].sort());
      expect(Object.keys(f.apiCost.options).sort()).toEqual([...API_COST.values].sort());
      expect(Object.keys(f.limitPushes.options).sort()).toEqual([...LIMIT_PUSHES.values].sort());
      expect(Object.keys(f.pollEvery.options).sort()).toEqual([...POLL_EVERY.values].sort());
      expect(Object.keys(f.autoCompact.options).sort()).toEqual([...AUTO_COMPACT.values].sort());
      expect(Object.keys(f.language.options).sort()).toEqual([...LANGUAGE.values].sort());
    }
  });

  it("names the groups in Russian too, and keeps the language setting findable in English", () => {
    const ru = FORM.ru;
    expect(ru.language.label).toMatch(/^ВИД · .*Language/);
    expect(ru.showHomeTokens.label).toMatch(/^ТОКЕНЫ · /);
    expect(ru.limitPushes.label).toMatch(/^ЛИМИТЫ · /);
    expect(ru.contextLimitTokens.label).toMatch(/^КОНТЕКСТ · /);
  });
});

describe("server.ts settings form", () => {
  function host(settings: Record<string, string> = {}) {
    const reload = vi.fn(async () => ({ ok: true, plugins: [] }));
    const { bb, harness } = createFakePluginHost({
      pluginId: "usage-forecast",
      settings,
      sdk: { subscribe: (() => () => undefined) as never, plugins: { reload } as never },
    });
    return { bb, harness, reload };
  }

  async function loadSpying(load: (factory: (b: Parameters<typeof plugin>[0]) => Promise<void>) => Promise<unknown>) {
    let labels: Record<string, string> = {};
    await load(async (b) => {
      const define = vi.spyOn(b.settings, "define");
      await plugin(b);
      const defs = define.mock.calls[0]![0] as Record<string, { label: string }>;
      labels = Object.fromEntries(Object.entries(defs).map(([k, d]) => [k, d.label]));
    });
    return labels;
  }

  it("is English with no stored language and stays put for English", async () => {
    const { bb, harness, reload } = host();
    const labels = await loadSpying((f) => f(bb));
    expect(labels.headerShow).toBe("Header");
    await settle(RELOAD_DELAY_MS + 20);
    expect(reload).not.toHaveBeenCalled();
    await harness.lifecycle.dispose();
  });

  it("reloads into Russian on the first load after an upgrade, and back to English on a change", async () => {
    const { bb, harness, reload } = host({ language: "ru" });
    expect((await loadSpying((f) => f(bb))).headerShow).toBe("Header");
    await settle(RELOAD_DELAY_MS + 20);
    expect(reload).toHaveBeenCalledWith({ pluginId: "usage-forecast" });

    let next = harness;
    const ru = await loadSpying(async (f) => {
      next = (await harness.lifecycle.reload(f)).harness;
    });
    expect(ru.headerShow).toBe("Шапка");
    expect(ru.language).toBe("ВИД · Язык (Language)");
    await settle(RELOAD_DELAY_MS + 20);
    expect(reload).toHaveBeenCalledTimes(1);

    await next.setSettings({ language: "en" });
    await settle(RELOAD_DELAY_MS + 20);
    expect(reload).toHaveBeenCalledTimes(2);
    await next.lifecycle.dispose();
  });

  it("under auto, reloads into the language a browser reports", async () => {
    const { bb, harness, reload } = host();
    expect((await loadSpying((f) => f(bb))).headerShow).toBe("Header");
    await harness.callRpc("setClientLanguage", { lang: "ru" });
    await settle(RELOAD_DELAY_MS + 20);
    expect(reload).toHaveBeenCalledTimes(1);
    // The same report again changes nothing.
    await harness.callRpc("setClientLanguage", { lang: "ru" });
    await settle(RELOAD_DELAY_MS + 20);
    expect(reload).toHaveBeenCalledTimes(1);
    await harness.lifecycle.dispose();
  });
});
