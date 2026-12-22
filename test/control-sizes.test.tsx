// @vitest-environment jsdom
// Every button of the limits card and the expanded band has a phone size: jsdom
// lays nothing out, so the classes stand for it (36 px, or 32 px with a larger edge).
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { LimitsCard } from "../src/app/sidebar-card";
import { backend, host, provider, render, snapshot, win } from "./app-fixtures";
import { Banner, twoProviders } from "./banner-fixtures";

afterEach(cleanup);

const PHONE_SIZE = /max-md:pointer-coarse:(?:min-h-9|h-9|size-9|h-8|py-2)(?: |$)/;
const PRESSED_EDGE = "max-md:pointer-coarse:after:-inset-y-1";

function check(root: HTMLElement, atLeast: number) {
  const buttons = Array.from(root.querySelectorAll("button"));
  expect(buttons.length).toBeGreaterThanOrEqual(atLeast);
  for (const b of buttons) {
    const name = b.getAttribute("aria-label") ?? b.textContent ?? "";
    expect(b.className, name).toMatch(PHONE_SIZE);
    expect(b.className, name).toContain(PRESSED_EDGE);
  }
}

it("the limits card: host tabs, card styles, refresh and settings", async () => {
  const windows = [win("Current session", 42)];
  const hosts = [host("h1", [provider("claude-code", windows)]), host("h2", [provider("codex", windows)])];
  render(LimitsCard, {}, backend({ snapshot: snapshot([], { hosts }) }));
  await screen.findAllByRole("tab");
  check(screen.getByTestId("limits-card"), 6);
});

it("the expanded band", async () => {
  render(Banner, {}, backend({ snapshot: twoProviders() }));
  fireEvent.click(await screen.findByRole("button", { name: "Show details" }));
  check(await screen.findByTestId("usage-banner"), 5);
});
