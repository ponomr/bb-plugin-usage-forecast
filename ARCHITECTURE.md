# Ultimate Usage Widgets

```mermaid
flowchart LR
  App[app.tsx] --> Views[Banner, header, sidebar, float, home and settings]
  Views --> Hooks[React hooks and stores]
  Views --> Model[Display models]
  Hooks --> Contract[Shared schemas]
  Hooks -->|SDK RPC| Server[server.ts]
  Server --> Pool[Account Pooler RPC]
  Server --> Poller
  Server --> CLI
  CLI --> RPC
  Server --> RPC
  Server --> Compaction
  Poller --> Limits[BB usageLimits]
  Poller --> Storage[Bounded KV histories]
  Poller --> Forecast[Forecast and pace]
  Model --> Forecast
  Server --> Credits[Reset credit cache]
  Credits -->|Host RPC| Host[host.ts]
  Host --> Codex[Codex app-server]
```

## Modules

Local imports use file stems except for the pool and codex-resets modules.

| Path | Owns | Imports |
|---|---|---|
| app.tsx | Register app slots | banner, composer-limits, context-row, float-widget, header-widget, home-tokens, hooks, i18n, indicator-store, preview-section, ring-icon, settings-section, sidebar-card, @get-bb/plugin-sdk/app |
| components/ui/button.tsx | Button | motion, utils, @radix-ui/react-slot, class-variance-authority, react |
| components/ui/coarse-pointer-sizing.ts | Pointer sizes | — |
| components/ui/input.tsx | Input | coarse-pointer-sizing, motion, utils, react |
| components/ui/motion.ts | Motion | — |
| host.ts | Host dispatch | codex-app-server, src/shared/codex-resets.ts, messages, @get-bb/plugin-sdk/host |
| lib/utils.ts | Class merging | clsx, tailwind-merge |
| server.ts | Server wiring | i18n, auto-compact, cli, src/server/codex-resets.ts, extra-sources, form-language, limit-notifier, poller, src/server/pool.ts, prices, rpc, storage, threads, token-counter, turn-poll, src/shared/codex-resets.ts, contract, setting-enums, @get-bb/plugin-sdk, zod |
| src/app/auto-compact-next.ts | Auto-compact next step | contract |
| src/app/banner-windows.tsx | Limit rows and bars | utils, format, hooks, model, reset-credits, ui, contract, plan, thresholds |
| src/app/banner.tsx | Composer band | button, auto-compact-next, banner-windows, card-actions, context-row, format, header-model, hooks, model, quota-hint, quota-hint-model, settings-section, thread-cost, ui, contract, plan, thresholds, tokens, react |
| src/app/card-actions.tsx | Card controls | utils, format, hooks, ui, setting-enums, react |
| src/app/composer-limits.tsx | Tile beside the model picker, phone line and their card | utils, banner-windows, format, header-model, header-widget, hooks, i18n, indicator, keys, model, ring, store, ui, window-figure, contract, setting-enums, thresholds, @get-bb/plugin-sdk/app, react, react-dom |
| src/app/context-row.tsx | Context panel | button, input, auto-compact-next, format, hooks, i18n, model, ui, contract, thresholds, @get-bb/plugin-sdk/app, react |
| src/app/float-widget.tsx | Floating widget | format, header-model, hooks, i18n, model, ring-icon, ui, contract, thresholds, @get-bb/plugin-sdk/app, react, react-dom |
| src/app/format.ts | Display formatting | i18n, contract, thresholds, windows |
| src/app/header-model.ts | Header projection | i18n, indicator, model, contract |
| src/app/header-widget.tsx | Header overlay | format, header-model, hooks, i18n, indicator, model, sidebar-card, thread-cost, ui, contract, setting-enums, thresholds, @get-bb/plugin-sdk/app, react, react-dom |
| src/app/home-tokens.tsx | Home widget | hooks, tokens-panel, @get-bb/plugin-sdk/app, react |
| src/app/hooks.ts | SDK subscriptions | i18n, store, tokens-model, contract, hidden-providers, setting-enums, subscription-prices, tokens, @get-bb/plugin-sdk/app, react |
| src/app/i18n.ts | Bilingual text | tokens-model, contract, pace, setting-enums, summary |
| src/app/indicator-store.ts | Indicator feeder | format, header-model, hooks, i18n, indicator, model, store, contract, setting-enums, @get-bb/plugin-sdk/app, react |
| src/app/indicator.ts | Worst window | format, i18n, model, src/app/pool.ts, accounts, contract, hidden-providers, pace, thresholds |
| src/app/keys.ts | Keyboard moves | react |
| src/app/model.ts | Band projections | format, i18n, src/app/pool.ts, contract, forecast, hidden-providers, pace, thresholds, windows |
| src/app/pool.ts | Pool projection | contract, headroom |
| src/app/preview-section.tsx | Live preview | banner, composer-limits, float-widget, header-widget, hooks, ring-icon, sidebar-card, react |
| src/app/quota-hint-model.ts | Which providers have quota to spare | accounts, contract, headroom, hidden-providers, model, src/app/pool.ts |
| src/app/quota-hint.tsx | Used-up limit's hint in the band and the card | format, hooks, i18n, quota-hint-model, ui, contract, thresholds, @get-bb/plugin-sdk/app, react |
| src/app/reset-credits.tsx | Credit confirmation | button, utils, format, hooks, ui, src/shared/codex-resets.ts, react |
| src/app/ring.tsx | One percent as a ring | utils, ui, thresholds |
| src/app/ring-icon.tsx | Footer arcs | utils, indicator-store, model, theme, ui, thresholds, react |
| src/app/settings-section.tsx | Plugin settings | button, format, hooks, model, ui, contract, setting-enums, @get-bb/plugin-sdk/app |
| src/app/sidebar-card.tsx | Provider cards | utils, banner, card-actions, format, hooks, i18n, indicator, model, src/app/pool.ts, quota-hint, reset-credits, ui, src/shared/codex-resets.ts, contract, plan, @get-bb/plugin-sdk/app, react |
| src/app/store.ts | External stores | — |
| src/app/theme.ts | Dark mode | react |
| src/app/thread-cost.tsx | Open thread's cost and its last turn | format, hooks, ui, contract, costs |
| src/app/tokens-last.ts | Stored last token answer | contract, hooks, tokens, windows |
| src/app/tokens-model.ts | Token periods, heatmap and weekly windows | accounts, contract, plan-prices, plan, subscription-prices, tokens, windows |
| src/app/tokens-panel.tsx | Tokens view | button, utils, format, hooks, i18n, store, theme, tokens-model, ui, contract, costs, provider-colors, subscription-prices, tokens, windows, @get-bb/plugin-sdk/app, react |
| src/app/ui.tsx | Shared controls | utils, model, thresholds |
| src/app/window-figure.tsx | Big-numbers and ring figures | contract, format, hooks, i18n, model, ring, ui |
| src/host/claude-plan.ts | Claude plan from `claude auth status` | messages, node:child_process, src/shared/claude-plan.ts |
| src/host/codex-app-server.ts | Codex subprocess | node:child_process, node:readline |
| src/server/auto-compact.ts | Compaction policy | i18n, messages, storage, threads, compact-timing, contract, summary |
| src/server/claude-plan.ts | Claude plan multiplier | messages, plan, poller, src/shared/claude-plan.ts |
| src/server/cli-format.ts | CLI presentation | accounts, src/shared/codex-resets.ts, contract, forecast, headroom, hidden-providers, pace, plan, thresholds, windows |
| src/server/cli.ts | CLI commands | cli-format, src/server/codex-resets.ts, rpc, threads, token-counter, accounts, contract, headroom, hidden-providers, thresholds, tokens, @get-bb/plugin-sdk |
| src/server/codex-resets.ts | Reset cache | src/shared/codex-resets.ts, contract, messages, node:crypto |
| src/server/extra-sources.ts | Other plugins' limits | poller, src/server/pool.ts, messages, zod |
| src/server/form-language.ts | Form reload | messages, setting-enums |
| src/server/limit-notifier.ts | Limit pushes | format, i18n, messages, storage, threads, accounts, forecast, hidden-providers, thresholds, windows |
| src/server/poller.ts | Host polling | messages, provider-data, storage, contract |
| src/server/pool.ts | Pool source | messages, poller, storage, contract, headroom, setting-enums, node:crypto, zod |
| src/server/prices.ts | API price table | storage, costs |
| src/server/provider-data.ts | Provider parsing and grouping | messages, storage, contract, forecast, pace, plan, windows, zod |
| src/server/rpc.ts | RPC service | auto-compact, src/server/codex-resets.ts, poller, src/server/pool.ts, storage, threads, contract, hidden-providers, setting-enums |
| src/server/settings-move.ts | One-time settings move | setting-enums, storage, @get-bb/plugin-sdk |
| src/server/storage.ts | KV persistence | contract, costs, forecast, pace, setting-enums, tokens, @get-bb/plugin-sdk |
| src/server/threads.ts | Thread operations | storage, compact-timing, contract, hidden-providers, setting-enums, zod |
| src/server/token-counter.ts | Token collection | storage, threads, contract, costs, tokens, turn-proof, windows |
| src/server/turn-poll.ts | Poll after a turn | — |
| src/shared/accounts.ts | Account grouping | contract |
| src/shared/claude-plan.ts | Claude plan host schemas | zod |
| src/shared/codex-resets.ts | Host schemas | @get-bb/plugin-sdk, zod |
| src/shared/compact-timing.ts | Compaction timing | — |
| src/shared/contract.ts | RPC schemas | src/shared/codex-resets.ts, pace, setting-enums, @get-bb/plugin-sdk, zod |
| src/shared/costs.ts | Cost ledger | tokens, windows |
| src/shared/forecast.ts | Window projection | thresholds, windows |
| src/shared/headroom.ts | CLI verdicts | accounts, contract, forecast, hidden-providers, pace, thresholds |
| src/shared/hidden-providers.ts | Provider visibility | — |
| src/shared/messages.ts | Message cleaning | — |
| src/shared/pace.ts | Pace hysteresis | forecast, thresholds |
| src/shared/plan-prices.ts | Plan prices | — |
| src/shared/plan.ts | Plan labels | — |
| src/shared/provider-colors.ts | Provider colours | — |
| src/shared/setting-enums.ts | Fixed-value settings | — |
| src/shared/subscription-prices.ts | Subscription prices | — |
| src/shared/summary.ts | Summary protocol | — |
| src/shared/thresholds.ts | Alert thresholds | — |
| src/shared/tokens.ts | Token arithmetic | setting-enums, windows |
| src/shared/turn-proof.ts | Proof of a single finished turn | tokens |
| src/shared/windows.ts | Window identity | — |

The hook installer and CI invoke package checks. Vitest exercises the following modules with local fixtures.

| Test or fixture | Local imports |
|---|---|
| test/app-fixtures.tsx | src/shared/contract.ts, src/shared/windows.ts |
| test/auto-compact-next.test.ts | src/app/auto-compact-next.ts, test/app-fixtures.tsx |
| test/auto-compact.test.ts | src/server/auto-compact.ts, src/server/storage.ts, src/server/threads.ts, test/helpers.ts |
| test/band-resets.test.tsx | app.tsx, test/app-fixtures.tsx |
| test/banner-fixtures.tsx | app.tsx, src/app/hooks.ts, src/shared/windows.ts, test/app-fixtures.tsx |
| test/banner-hosts.test.tsx | app.tsx, test/app-fixtures.tsx |
| test/banner-providers.test.tsx | src/app/model.ts, src/shared/contract.ts, test/app-fixtures.tsx, test/banner-fixtures.tsx |
| test/banner.test.tsx | src/app/model.ts, src/shared/contract.ts, src/shared/windows.ts, test/app-fixtures.tsx, test/banner-fixtures.tsx |
| test/card-style.test.tsx | src/app/sidebar-card.tsx, test/app-fixtures.tsx |
| test/claude-plan.test.ts | src/host/claude-plan.ts, src/server/claude-plan.ts, src/shared/claude-plan.ts, test/helpers.ts |
| test/cli-headroom.fixture.ts | src/shared/contract.ts, src/shared/forecast.ts, src/shared/windows.ts |
| test/cli-headroom.test.ts | src/server/cli.ts, src/server/rpc.ts, src/shared/contract.ts, src/shared/headroom.ts, src/shared/windows.ts, test/cli-headroom.fixture.ts |
| test/cli.test.ts | src/server/auto-compact.ts, src/server/cli.ts, src/server/poller.ts, src/server/rpc.ts, src/server/threads.ts, src/server/token-counter.ts, src/shared/contract.ts, src/shared/forecast.ts, src/shared/windows.ts, test/helpers.ts |
| test/closed-windows.test.ts | src/server/poller.ts, src/shared/windows.ts, test/helpers.ts |
| test/codex-resets-card.test.tsx | src/app/sidebar-card.tsx, test/app-fixtures.tsx |
| test/codex-resets.test.ts | src/host/codex-app-server.ts, src/server/cli.ts, src/server/codex-resets.ts, src/server/rpc.ts, src/shared/codex-resets.ts, src/shared/contract.ts, test/helpers.ts |
| test/compact-timing.test.ts | src/shared/compact-timing.ts, src/shared/setting-enums.ts |
| test/composer-limits.test.tsx | app.tsx, src/app/header-model.ts, src/app/i18n.ts, src/shared/windows.ts, test/app-fixtures.tsx |
| test/context-row.test.tsx | app.tsx, src/app/context-row.tsx, src/app/model.ts, test/app-fixtures.tsx |
| test/control-sizes.test.tsx | src/app/sidebar-card.tsx, test/app-fixtures.tsx, test/banner-fixtures.tsx |
| test/cost-coverage.test.ts | src/app/tokens-model.ts, src/server/storage.ts, src/server/token-counter.ts, src/shared/contract.ts, src/shared/costs.ts, src/shared/windows.ts, test/helpers.ts |
| test/costs.test.ts | src/shared/costs.ts, src/shared/tokens.ts, src/shared/windows.ts |
| test/extra-sources.test.ts | src/server/extra-sources.ts |
| test/float-widget.test.tsx | app.tsx, src/app/float-widget.tsx, src/shared/windows.ts, test/app-fixtures.tsx |
| test/forecast.test.ts | src/shared/contract.ts, src/shared/forecast.ts, src/shared/thresholds.ts, src/shared/windows.ts |
| test/form-language.test.ts | server.ts, src/app/i18n.ts, src/server/form-language.ts, src/shared/setting-enums.ts |
| test/format.test.ts | src/app/format.ts, src/app/i18n.ts, src/shared/windows.ts |
| test/header.test.tsx | src/app/card-actions.tsx, src/app/header-model.ts, src/app/header-widget.tsx, src/app/hooks.ts, src/app/i18n.ts, src/shared/windows.ts, test/app-fixtures.tsx |
| test/headroom.test.ts | src/shared/contract.ts, src/shared/forecast.ts, src/shared/headroom.ts, src/shared/pace.ts, src/shared/windows.ts |
| test/helpers.ts | src/server/storage.ts, src/server/threads.ts, src/shared/windows.ts |
| test/hidden-providers.test.ts | src/server/rpc.ts, src/shared/hidden-providers.ts |
| test/hosts-cli-push.test.ts | src/server/cli.ts, src/server/limit-notifier.ts, src/server/storage.ts, src/server/threads.ts, src/shared/contract.ts, src/shared/windows.ts, test/helpers.ts |
| test/indicator.test.ts | src/app/i18n.ts, src/app/indicator.ts, src/shared/contract.ts, src/shared/pace.ts, src/shared/windows.ts |
| test/limit-notifier.test.ts | src/server/limit-notifier.ts, src/server/storage.ts, src/server/threads.ts, src/shared/windows.ts, test/helpers.ts |
| test/limits.test.ts | src/server/threads.ts, src/shared/contract.ts, test/helpers.ts |
| test/model.test.ts | src/app/format.ts, src/app/i18n.ts, src/app/model.ts, src/shared/contract.ts, src/shared/forecast.ts, src/shared/setting-enums.ts, src/shared/windows.ts |
| test/overview.test.ts | — |
| test/pace.test.ts | src/shared/forecast.ts, src/shared/pace.ts, src/shared/windows.ts |
| test/palette.test.ts | src/app/ui.tsx |
| test/plan-prices.test.ts | src/shared/plan-prices.ts |
| test/plan.test.ts | src/shared/plan.ts |
| test/plugin.test.ts | server.ts, src/shared/contract.ts, src/shared/windows.ts, test/helpers.ts |
| test/poller-hosts.test.ts | src/server/poller.ts, src/server/storage.ts, src/shared/accounts.ts, src/shared/windows.ts, test/helpers.ts |
| test/poller.test.ts | src/server/limit-notifier.ts, src/server/poller.ts, src/server/storage.ts, src/shared/contract.ts, src/shared/messages.ts, src/shared/windows.ts, test/helpers.ts |
| test/pool-app.test.ts | src/app/i18n.ts, src/app/indicator.ts, src/app/model.ts, src/app/pool.ts, src/server/cli.ts, src/server/rpc.ts, src/shared/contract.ts, src/shared/headroom.ts, src/shared/windows.ts, test/cli-headroom.fixture.ts |
| test/pool.test.ts | src/server/pool.ts, src/server/storage.ts, src/shared/setting-enums.ts, src/shared/windows.ts, test/helpers.ts |
| test/prices.test.ts | src/server/prices.ts, src/server/storage.ts |
| test/provider-colors.test.ts | src/shared/provider-colors.ts |
| test/quota-hint.test.tsx | app.tsx, src/app/quota-hint-model.ts, src/app/sidebar-card.tsx, src/shared/contract.ts, src/shared/windows.ts, test/app-fixtures.tsx |
| test/ring-icon.test.tsx | app.tsx, src/app/hooks.ts, src/app/indicator-store.ts, src/app/ring-icon.tsx, test/app-fixtures.tsx |
| test/settings-move.test.ts | server.ts, src/server/form-language.ts, src/server/settings-move.ts |
| test/settings.test.tsx | app.tsx, src/app/format.ts, src/app/i18n.ts, src/shared/setting-enums.ts, src/shared/windows.ts, test/app-fixtures.tsx |
| test/sidebar-card.test.tsx | app.tsx, src/app/hooks.ts, src/app/i18n.ts, src/app/model.ts, src/app/sidebar-card.tsx, src/shared/windows.ts, test/app-fixtures.tsx |
| test/storage-hosts.test.ts | src/server/storage.ts, src/shared/windows.ts, test/helpers.ts |
| test/subscription-prices.test.ts | src/shared/subscription-prices.ts |
| test/summary-clear.test.ts | src/app/format.ts, src/app/i18n.ts, src/server/auto-compact.ts, src/server/threads.ts, src/shared/summary.ts, test/helpers.ts |
| test/thread-host.test.ts | src/server/threads.ts, test/helpers.ts |
| test/token-counter.test.ts | src/server/storage.ts, src/server/token-counter.ts, src/shared/windows.ts, test/helpers.ts |
| test/tokens-last.test.tsx | src/app/home-tokens.tsx, src/app/tokens-last.ts, src/app/tokens-model.ts, src/shared/contract.ts, src/shared/windows.ts, test/app-fixtures.tsx |
| test/tokens-model.test.ts | src/app/tokens-model.ts, src/shared/contract.ts, src/shared/windows.ts, test/app-fixtures.tsx |
| test/tokens-panel.test.tsx | src/app/home-tokens.tsx, src/app/tokens-model.ts, src/app/tokens-panel.tsx, src/shared/contract.ts, src/shared/windows.ts, test/app-fixtures.tsx |
| test/tokens.test.ts | src/shared/tokens.ts, src/shared/windows.ts |
| test/turn-cost.test.ts | src/server/storage.ts, src/server/token-counter.ts, src/shared/contract.ts, src/shared/costs.ts, src/shared/windows.ts, test/helpers.ts |
| test/turn-poll.test.ts | src/server/turn-poll.ts |
| test/window-labels.test.ts | src/app/format.ts, src/app/i18n.ts |

## What each part does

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
  day and thread with what it is missing, model-name matching and USD format
  (`costs.ts`), the proof that a thread grew by one finished turn, from bb's turn
  events (`turn-proof.ts`), and the
  `subscriptionPrices` setting's parser (`subscription-prices.ts`) with the
  plans' public monthly prices behind its default (`plan-prices.ts`; sources
  and the date read are in its header, update them together).
- `src/server/` — poller (with `pollHost` for one host, `pollMinutes` for
  the idle slowdown) and the poll of a
  thread's host after its turn (`turn-poll.ts`), KV storage, auto-compact, limit push
  notifications for hosts and pool accounts (through the `push-notifications` plugin), the token counter with its first
  collection and the `tokenThreads` (titles from `threads.get`, cached),
  `tokenProjects` (projects from `threads.list` and `projects.list`, cached),
  `tokenProjectThreads` (one project's threads) and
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
  `header-widget.tsx` with its popover card), the limits by the message field
  (`composer-limits.tsx`: a composer action that moves its tile beside the model
  picker, and a banner that draws the phone's line and the card), the floating widget
  (`float-widget.tsx`), the big-numbers figure the card and the widget share
  and the card's rings (`window-figure.tsx`, `ring.tsx`), the cards' refresh and
  settings row (`card-actions.tsx`), the pool's card tab and widget source
  (`pool.ts`: `sourceHosts` swaps in each provider's freest pool account
  when the pool is first), the used-up limit's hint of providers with quota to
  spare (`quota-hint-model.ts`: `providerHeadroom` over the thread host's current
  numbers, by `observedAt`, or over the pool account a new chat would get, by
  `newChats` from `newChatRoutes` in the server's `pool.ts`; `quota-hint.tsx`: its line in the band and block in
  the card), the token view (`tokens-model.ts` periods,
  heatmap, weekly windows, tokens-per-percent and subscription payback model, `tokens-panel.tsx` the view, `home-tokens.tsx` the home
  page section with its setting), the open thread's cost with its last turn in
  the band and the header (`thread-cost.tsx`),
  the shared dark-mode hook (`theme.ts`); UI strings in `i18n.ts`.
