# bb-plugin-usage-forecast — Standalone Context

BB plugin, shown to users as «Ultimate Usage Widgets» (`bb.name`; until
0.4.22 «Usage Forecast»), that shows every provider's usage limits with a
forecast to the window reset in the page header, the sidebar footer, a band
above the composer and a floating widget, the thread's context-window fill,
a Compact button and an optional auto-compact. The plugin id, the package,
the repository, the CLI and the skill keep the name `usage-forecast`. A server part polls limits on a schedule and runs
auto-compact without open clients.

## Layout

- `server.ts` — wires storage, schedule, events, RPC contract and CLI.
- `host.ts` — the host entry (`bb.host` in `package.json`): runs in every
  host daemon and answers the server's calls for Codex reset credits and the Claude plan;
  `src/host/codex-app-server.ts` talks to a short-lived `codex app-server`,
  `src/host/claude-plan.ts` runs `claude auth status` for the plan's multiplier.
- `src/shared/` — RPC contract, window table, thresholds, the forecast
  (`forecast.ts`, adapted from `claude-code-usage-quota-mod`, see `NOTICE`)
  and the window's pace state with its hold (`pace.ts`), the settings
  with a fixed list of values and their parsers (`setting-enums.ts`:
  language, limits shown as left or used, header, floating widget, API cost,
  limit pushes, polling, account pool, auto-compact, and the limits card's
  style, which is kept in KV and chosen in the card), account grouping across hosts
  (`accounts.ts`: `accountGroups` is the one grouping for the sidebar card
  and the CLI; a `sharedWith` link counts from either side), the CLI's window verdict and provider headroom
  (`headroom.ts`), the plan multiplier and its text (`plan.ts`) and the
  `hiddenProviders` setting's parser (`hidden-providers.ts`), and the token
  totals' pure core: counting with the output share, hourly entries rolled
  into UTC days past retention, each thread's last 32 UTC days and 8 days of UTC hours for the
  top-threads list (by period or by limit window) and its sums by project, trims, sums by day bounds and number format
  (`tokens.ts`), the providers' colours (`provider-colors.ts`: brand table,
  then bb's `iconTint`, then a hashed fallback),
  and the host-entry contract with the parsers of Codex's reset-credit
  answers (`codex-resets.ts`), and the cost at API prices: the cost ledger by hour,
  day and thread, model-name matching and USD format (`costs.ts`), and the
  `subscriptionPrices` setting's parser (`subscription-prices.ts`) with the
  plans' public monthly prices behind its default (`plan-prices.ts`; sources
  and the date read are in its header, update them together).
- `src/server/` — poller (with `pollHost` for one host, `pollMinutes` for
  the idle slowdown) and the poll of a
  thread's host after its turn (`turn-poll.ts`), KV storage, auto-compact, limit push
  notifications for hosts and pool accounts (through the `push-notifications` plugin), the token counter with its first
  collection and the `tokenThreads` (titles from `threads.get`, cached),
  `tokenProjects` (projects from `threads.list` and `projects.list`, cached) and
  `tokenMarks` answers (`token-counter.ts`), the per-host Codex reset credits cache and
  redeem (`codex-resets.ts`), the Account Pooler reader (`pool.ts`: each
  pool account stored like a host under `pool~<hash>`), other plugins'
  `provider-usage.v1` limits merged into each host's poll answer
  (`extra-sources.ts`), the Claude plan's multiplier put into it
  (`claude-plan.ts`), LiteLLM's price
  table, downloaded at most daily and kept only for the models seen
  (`prices.ts`), the one-time move of the settings of before 0.4.88 to the
  merged ones (`settings-move.ts`), CLI.
- `src/app/` — composer band (design after `claude-code-usage-quota-mod`;
  `auto-compact-next.ts`: what auto-compact does next),
  context card section, settings section with its live preview (`preview-section.tsx`), the sidebar-footer ring
  (`indicator.ts` model, `ring-icon.tsx`, `indicator-store.ts` with its
  overlay feeder, the `store.ts` helper behind the module stores,
  `sidebar-card.tsx`), the page-header limits (`header-model.ts` model,
  `header-widget.tsx` with its popover card), the floating widget
  (`float-widget.tsx`), the big-numbers figure the card and the widget share
  (`window-figure.tsx`), the cards' refresh and
  settings row (`card-actions.tsx`), the pool's card tab and widget source
  (`pool.ts`: `sourceHosts` swaps in each provider's freest pool account
  when the pool is first), the token view (`tokens-model.ts` periods,
  heatmap, weekly windows, tokens-per-percent and subscription payback model, `tokens-panel.tsx` the view, `home-tokens.tsx` the home
  page section with its setting),
  the shared dark-mode hook (`theme.ts`); UI strings in `i18n.ts`.
- `components/`, `lib/` — vendored BB UI components (only the ones `src/`
  imports); import them by relative path and keep them unchanged.

## Map

Tests are in `test/`, one file per module: `src/shared/<x>.ts` → `<x>.test.ts`
(forecast, pace, headroom, tokens…), `src/server/` → `auto-compact`, `limit-notifier`,
`codex-resets`, `cli*`, `hosts-cli-push`; app → `banner*`, `header`, `float-widget`,
`context-row`, `*-style`. Terms: window (a limit period), pace (usage vs time to
reset), headroom (CLI verdict), compact / auto-compact, account group (hosts sharing
an account). Detail: Layout above and `docs/`.

## Critical Rules

1. **Limits only through `bb.sdk.system.usageLimits`.** Never call provider
   APIs and never read provider credentials. The one exception: Codex's
   reset credits, which bb does not report, are read and redeemed through
   the host entry by the host's own `codex app-server` (two methods only,
   see Host facts). Codex uses its own sign-in; the plugin reads no token
   and drops the answer's `accountId`. A credit is redeemed only on an
   explicit user action (card button after its confirmation, CLI `--yes`),
   never on a schedule. The second exception: with the `accountPool`
   setting on, bb's own `account-pool` plugin is read over its
   `provider-usage.v1` RPC (two read methods, see Host facts); bb collects
   that usage, the plugin still calls no provider API. The third (the
   owner's decision, 2026-12-19): unless the `apiCost` setting is off,
   the server downloads LiteLLM's public price table from GitHub at most once
   a day for the cost estimate (`src/server/prices.ts`); it is not a provider
   API and the request carries no user data. The fourth: other plugins'
   `provider-usage.v1` limits (Kimi, Gemini…) are read over that RPC
   (`extra-sources.ts`); those plugins collect them. The Account Pooler's
   `status.get` is read too, for its choice of accounts and its last
   readings (see Host facts). The fifth (the owner's decision, 2026-12-26):
   the host entry runs `claude auth status` at most once an hour for the
   multiplier of the Claude plan (Max 5× or 20×), which bb does not report;
   only the plan's name and the number leave the host, and never without a
   check that this Claude Code has the command (an old one would take the
   words for a prompt).
2. **No account identifiers in logs or storage.** `usageLimits` returns
   `accountEmail` and an undocumented `accountKey`; drop both before logging
   or storing anything. The same holds for the Account Pooler's
   `accountEmail`, `accountKey`, resource `label` and resource `id`, and for
   `status.get`'s account `email`, `label` and `id`: a pool account is stored
   under a 12-character SHA-256 of its resource id.
3. **A window is identified by (`providerId`, `label`).** The host's
   undocumented `kind` is only a hint for the window duration (see Host facts).
4. **Auto-compact is off by default.** Turning it on by default needs the
   maintainer's approval. Do not touch or disable the built-in
   `bb--provider-usage` plugin.
5. **One KV value stays under 256 KB.** Every list is a ring buffer trimmed
   before it is written.
6. **UI text is English or Russian**: the `language` setting, `auto` by
   default (the browser's language in the app, the language a browser
   reported last on the server, English before any). Every UI string, push texts included, lives in `src/app/i18n.ts`
   in both languages; that file imports nothing from the app SDK so the
   server can use it. Code, comments and docs are English.

## Commands

- Check: `npm run check` (tsc, Biome lint with warnings as errors, knip, vitest), then
  `npm run build` (needs the bb CLI). `npm run check:fast` is the same without vitest
  (tsc dominates its first run in a checkout). The pre-push hook runs `check:fast`; install it once per clone
  with `scripts/install-hooks.sh`. CI runs the full `check` and `build`; run the full
  `check` yourself before merging.
- The type check is incremental: `tsconfig.tsbuildinfo` (ignored by Git) keeps the last result, so a
  repeated `tsc` takes about 6 s and 0.45 GB instead of 54 s and 1.6 GB. Delete the file for a full check.
- knip is pinned to 5.60.2: some newer versions load an `oxc-parser` native binding
  that crashes (SIGILL) on clovis; 5.88.1 passes there
  (bb-plugin-hermes-dashboard, 2026-12-15). Raise the pin only after `npm run knip` passes there.
- Biome baseline (rules off, with reasons) is in `biome.jsonc`; knip's in `knip.json`.
- Live test from the checkout: `npm run build && bb plugin install "$PWD" --yes`,
  then `bb plugin logs usage-forecast` and `bb plugin list`. Where `bb plugin list`
  shows a `git:` source (clovis), the install is refused until `bb plugin remove`,
  which deletes the owner's settings: do not remove it without the owner's go-ahead
  (checked 2026-11-16).
- RPC from the shell: `bb plugin rpc call usage-forecast <method> --input-file
  <json> --json`.
- App tests need `// @vitest-environment jsdom` and `cleanup()` in `afterEach`
  (Vitest runs without globals).
- `bb plugin build` failing with `Cannot find module 'npm/package.json'` means
  the bb install has no bundled npm (seen on bb 0.49.0, macOS). Fix:
  `npm install -g --prefix ~/.bb/npm npm@11.16.0`; repeat it if a bb update
  removes the package.

## Host facts

What bb, its SDK and the providers were observed to do is in
[`docs/host-facts.md`](docs/host-facts.md), each fact with its date and, where it was
recorded, the bb version. Read the matching section before you change limits polling,
hosts, schedules, compaction, token counts, the composer, footer, home page or header
UI, Codex reset credits, other plugins' limits or the Account Pooler. Recheck a fact on
the running bb before you rely on it, and record new facts there.

## Repository and release contract

- Repository: public `ponomr/bb-plugin-usage-forecast`, MIT, with the GitHub
  topic `bb-plugin`. The BB marketplace lists it self-published (since
  0.4.60): its crawler reads the newest `vX.Y.Z` tag, never `main`, so a
  release updates the listing within a crawl (the schedule says 30 min,
  GitHub runs it every 3-6 h). The listing's name and description are
  `bb.name` and `bb.description`, its icon `bb.branding.icon`, its tags
  `keywords` (at most 10; `bb-plugin` is dropped), its category and up to six
  screenshots `bbMarketplace` (each a file in `docs/screenshots/`, at least
  1200 px wide, at most 2 MB), its long description `PLUGIN_OVERVIEW.md` (at
  most 4000 characters, else it is left out). Run `bb plugin publish --check`
  before tagging; the crawl's verdict is under
  `github:ponomr/bb-plugin-usage-forecast` in
  <https://getbb.app/marketplace/index/v1/report.json>. It replaces the
  legacy entry `entries/usage-forecast.json` in get-bb/marketplace (same
  source); no marketplace PR is needed. Screenshots show host names as Server
  and Laptop and placeholder thread titles.
- Checks: the commands above; GitHub Actions (`.github/workflows/ci.yml`) runs
  it on every PR and on `main`, with the bb CLI from npm (`bb-app`).
- Release: bump `version` in `package.json` and `package-lock.json` and add
  the version to `CHANGELOG.md` in the PR, merge it, tag the merge commit `vX.Y.Z` and push the tag.
- Install: where `bb plugin list` shows a `git:` source (clovis), run
  `bb plugin update usage-forecast` after the tag is pushed. Elsewhere check out
  the tag and run `npm ci && npm run build && bb plugin install "$PWD" --yes`.
  `bb plugin list` must show the new version as `running`.
- Recovery: `bb plugin disable usage-forecast` (data stays in the plugin's KV
  storage), then release a fixed version. Reinstalling the previous tag works only
  for a checkout install: over a `git:` source it needs `bb plugin remove`, which
  deletes the owner's settings.
