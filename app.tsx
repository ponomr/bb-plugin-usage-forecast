// App entry: the composer banner of every thread, a section of the thread
// context card (Mac), settings page sections and the limits ring in the
// sidebar footer, the 5-hour and weekly limits in the page header, an
// optional floating widget and the Tokens widget on the home page.
import { definePluginApp } from "@get-bb/plugin-sdk/app";
import { Banner } from "./src/app/banner";
import { ContextCardSection } from "./src/app/context-row";
import { FloatLimits } from "./src/app/float-widget";
import { HeaderLimits } from "./src/app/header-widget";
import { storedLanguage } from "./src/app/hooks";
import { HomeTokens, TokensSettingsSection } from "./src/app/home-tokens";
import { FORM } from "./src/app/i18n";
import { IndicatorFeeder } from "./src/app/indicator-store";
import { RING_ICON, RingIcon } from "./src/app/ring-icon";
import { PreviewSection } from "./src/app/preview-section";
import { SettingsSection } from "./src/app/settings-section";
import { SidebarCard } from "./src/app/sidebar-card";

/** After bb's own card sections (`1_related` … `3_storage`). */
export const CARD_SECTION_GROUP = "6_usage";

export default definePluginApp((app) => {
  // Setup cannot read settings: the titles bb draws follow the language this
  // device saw last (src/app/hooks.ts, STORED_LANGUAGE_KEY).
  const f = FORM[storedLanguage()];
  app.composer.customize({
    id: "usage-forecast",
    scopes: ["thread"],
    banners: [{ id: "limits", chrome: "card", component: Banner }],
  });
  app.slots.experimental_threadContextCardSection({
    id: "context",
    title: f.contextSection,
    group: CARD_SECTION_GROUP,
    component: ContextCardSection,
  });
  app.slots.settingsSection({
    id: "status",
    title: f.statusSection.label,
    description: f.statusSection.description,
    component: SettingsSection,
  });
  app.slots.settingsSection({
    id: "tokens",
    title: f.tokensSection.label,
    description: f.tokensSection.description,
    component: TokensSettingsSection,
  });
  // Under the new-thread composer; the `showHomeTokens` setting hides it (src/app/home-tokens.tsx).
  app.slots.homepageSection({ id: "tokens", title: f.homeTokens, component: HomeTokens });
  app.slots.settingsSection({
    id: "preview",
    title: f.previewSection.label,
    description: f.previewSection.description,
    component: PreviewSection,
  });
  // The footer icon renders outside the plugin slot; this overlay feeds it.
  app.experimental_icons.register({ name: RING_ICON, component: RingIcon });
  app.slots.experimental_appOverlay({ id: "indicator-feeder", component: IndicatorFeeder });
  // bb has no header slot: this overlay moves its own element into the page header.
  app.slots.experimental_appOverlay({ id: "header-limits", component: HeaderLimits });
  // The floating widget at the window's right edge, by the `showFloat` setting.
  app.slots.experimental_appOverlay({ id: "float-limits", component: FloatLimits });
  // Setup has no settings, so the item cannot follow one: the host's More →
  // Customize footer hides it (AGENTS.md, Host facts, Sidebar footer).
  app.experimental_sidebarFooter.register({
    kind: "disclosure",
    id: "limits",
    label: f.footerItem,
    icon: RING_ICON,
    component: SidebarCard,
  });
});
