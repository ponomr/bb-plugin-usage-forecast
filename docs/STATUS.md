# Status and verification log

What was checked live, where the plugin is installed and what is still
unchecked. What each release changed is in [CHANGELOG.md](../CHANGELOG.md);
known limits are in «Limits» of the README and «Host facts» of `AGENTS.md`.

## Installed

- 0.4.33 is installed on the owner's server host from the git source `^0.4.0`
  (checked 2026-12-09 with `bb plugin list`; settings did not change after the
  update). The laptop host is not updated yet (pending). Update with `bb plugin update usage-forecast --yes`.
- Settings there: auto-compact off globally, `summaryClearEnabled` on,
  `codexContextLimitTokens = 250000`, Claude limit auto, limit push on at 90 %.
- Marketplace entry follows the git source with the range `^0.4.0`, so a
  compatible release arrives without a new request. The marketplace
  description is a copy of `PLUGIN_OVERVIEW.md` and is updated by a separate
  request to get-bb/marketplace (earlier #973, #977, #1080 merged). For 0.4.29
  the request is get-bb/marketplace#1147 (opened 2026-12-09, waiting for merge;
  checked 2026-12-09 that the description and screenshots are still right for
  0.4.32, so no new request is needed): the description and all six screenshots
  retaken on 0.4.28–0.4.29 (hosts shown as Server and Laptop, thread titles
  hidden). The same screenshots are in the README: PRs #62 and #64.

## Checked live

- 2026-12-09, 0.4.28: a click changes the card style at once and saves
  `cardStyle`; on a save error it restores the previous style with a message.
- 2026-12-09, 0.4.30: the open limits card keeps its height and the row with
  the switch stays at the bottom, so host tabs and the style switch do not
  jump when the style changes.
- 2026-12-09, 0.4.32: on first load the plugin dropped once the stored windows
  that ended early (written before 0.4.23); on the server host that was 19
  windows by the forecast of the check. A copy of the windows before the
  cleanup is attached to task UF-18.
- 2026-11-16, on the server through the CLI: `headroom` ranks the accounts of
  two hosts; `tokens` shows the sums after the first collection over 105
  threads.
- 2026-11-16, UI in a browser on the Mac: the band, clicks on the percentage
  and the reset time, «Hide», the ring, the card with host tabs, the band
  switch, Russian, width 390 px — passed. 2026-11-17: the band switch and the
  language were also checked through the settings form.
- 2026-11-15, on the server: a limit push sent by the `push-notifications`
  plugin reached web, desktop and mobile; the owner confirmed it on the phone.
- 2026-11-15, Hermes agents (Kaya, Hera, Porfyry) cannot compact context: with
  `summaryClearEnabled`, «Compact» and auto-compact ask the agent for a
  summary, clear the context with `clearContext` and send the summary back.
  Checked on Porfyry by hand and by auto-compact: the agent kept the facts from
  the conversation before the clear. Not checked on a full thread.

## Owner choices behind the UI

- 0.4.29: the card style is switched by a two-way «list / tiles» switch at the
  start of the bottom row. The owner chose it from three variants: a button «1»
  next to «2m» read as part of the timer. A request to bb for settings in
  place: get-bb/bb#9224.
- 0.4.27: the Codex resets badge is also in the expanded band above the input
  (for the thread's host); the footer ring in the light theme is dark green
  #16a34a again for contrast.
- 0.4.26: all widgets use one palette, after the limits block in the header
  (frame and muted fill, a visible hover on small buttons and tabs). Codex
  resets show as a bordered badge like the host tabs, «2 resets · until Dec 12»
  (look since 0.4.24, PR #57), with the list of credits (what resets, when it
  expires) and a Reset button with confirmation. The resets appeared in 0.4.23
  (PR #56); CLI `bb usage-forecast codex-reset [--host] [--yes]`.
- Codex resets are the single exception to «data only from bb»: the plugin
  reads and spends credits through the host's own `codex app-server` (the host
  part `host.ts`) without reading credentials, and spends only on an explicit
  human action. A real reset was not tried live, to avoid spending a credit.
- 0.4.31: the language also reaches the settings form (the plugin reloads
  itself); section titles follow from the next page load; the CLI and the
  skill stay English.

## Not checked

- One account shared by two hosts as a single block (the accounts differ on
  the instance where it was checked).
- The app on a phone; the tariff multiplier (bb does not provide it yet).
- Band 0.4.2 and limit field 0.4.3 in the UI on the Mac and the phone; a model
  with a 1M window.
