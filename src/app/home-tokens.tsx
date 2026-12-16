// The wide token view as the home page section (under the new-thread
// composer) and as a section of the plugin's settings page.
//
// bb draws the home section's heading itself, above the plugin's slot, and
// keeps it when the component renders nothing (bb 0.52.0, root compose). So
// with `showHomeTokens` off the component hides that host <section> as a whole
// and shows it again when the setting comes back on.

import { useLayoutEffect, useRef } from "react";
import type { PluginHomepageSectionProps } from "@get-bb/plugin-sdk/app";
import { useHomeTokensShown } from "./hooks";
import { TokensPanel } from "./tokens-panel";

/** The id prefix bb gives each plugin home section: `plugin-homepage:<pluginId>:<sectionId>`. */
const HOME_SECTION = 'section[id^="plugin-homepage:"]';

const BOX = "rounded-xl border border-border bg-card p-4 text-card-foreground";

export function HomeTokens(_props: PluginHomepageSectionProps) {
  const shown = useHomeTokensShown();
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
        <div className={BOX} data-testid="home-tokens">
          <TokensPanel wide />
        </div>
      ) : null}
    </>
  );
}

export function TokensSettingsSection() {
  return (
    <div className={BOX}>
      <TokensPanel wide />
    </div>
  );
}
