// Exercise the registered composer slot in each suite.

import { loadPluginApp } from "@get-bb/plugin-sdk/testing/app";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect } from "vitest";
import { HOUR_MS } from "../src/shared/windows";
import { clearHiddenOverrides } from "../src/app/hooks";
import { forecastOf, provider, snapshot, win } from "./app-fixtures";

export let Banner: React.ComponentType<object>;

beforeAll(async () => {
  const app = await loadPluginApp(() => import("../app"));
  expect(app.composerCustomizations).toHaveLength(1);
  expect(app.composerCustomizations[0]!.scopes).toEqual(["thread"]);
  Banner = app.composerCustomizations[0]!.banners![0]!.component as React.ComponentType<object>;
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  clearHiddenOverrides();
});

export const twoProviders = () =>
  snapshot([
    provider("claude-code", [win("Current session", 40), win("Weekly limit", 92, { resetsAt: Date.now() + 3 * 24 * HOUR_MS + HOUR_MS / 2 })], {
      planLabel: "Max",
    }),
    provider("codex", [
      win("Current session", 10, { forecast: forecastOf(20, 130), cost: { usedUsdCents: 125, limitUsdCents: 2000 } }),
    ]),
  ]);

/** The element of one window (or "context") inside `root`, once it is drawn. */
export async function findWindow(label: string, root: () => HTMLElement | null = () => screen.queryByTestId("collapsed-row")) {
  let found: HTMLElement | null = null;
  await waitFor(() => {
    found = root()?.querySelector<HTMLElement>(`[data-window="${label}"]`) ?? null;
    expect(found).not.toBeNull();
  });
  return found!;
}

export const expand = async (name = "Show details") => fireEvent.click(await screen.findByRole("button", { name }));

/** Opens the details before the band renders, as a device that kept them open. */
export const opened = () => localStorage.setItem("usage-forecast:banner-expanded", "1");

export const providerBlock = (id: string) => () => document.querySelector<HTMLElement>(`[data-provider="${id}"]`);
