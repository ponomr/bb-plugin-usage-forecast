// The token view as the home page section, under the new-thread composer.
//
// bb draws the home section's heading itself, above the plugin's slot, and
// keeps it when the component renders nothing (bb 0.52.0, root compose). So
// with `showHomeTokens` off the component hides that host <section> as a whole
// and shows it again when the setting comes back on.

import { useEffect, useLayoutEffect, useRef } from "react";
import type { PluginHomepageSectionProps } from "@get-bb/plugin-sdk/app";
import { useHomeTokensShown, useSettingsLoaded } from "./hooks";
import { clearLast } from "./tokens-last";
import { TokensPanel } from "./tokens-panel";

/** The id prefix bb gives each plugin home section: `plugin-homepage:<pluginId>:<sectionId>`. */
const HOME_SECTION = 'section[id^="plugin-homepage:"]';

const BOX = "w-full min-w-0 rounded-xl border border-border bg-card p-4 text-card-foreground";

/**
 * On a phone bb 0.52.0 lays a 96 px fade over the content above the composer
 * and leaves no room for it, so the last section stays dimmed under it. The
 * room goes to the last visible section only: no visible section follows it.
 */
export const FADE_ROOM = "max-md:[section:not(:has(~section:not([hidden])))_&]:pb-24";

export function HomeTokens(_props: PluginHomepageSectionProps) {
  const shown = useHomeTokensShown();
  const off = useSettingsLoaded() && !shown;
  // Else the next page load would flash the stored numbers before the setting arrives.
  useEffect(() => {
    if (off) clearLast();
  }, [off]);
  const marker = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const section = marker.current?.closest(HOME_SECTION);
    if (!(section instanceof HTMLElement)) return;
    section.hidden = !shown;
    return () => {
      section.hidden = false;
    };
  }, [shown]);
  return (
    <>
      <span ref={marker} hidden />
      {shown ? (
        <div className={FADE_ROOM}>
          <div className={BOX} data-testid="home-tokens">
            <TokensPanel />
          </div>
        </div>
      ) : null}
    </>
  );
}
