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

## Findings by impact

Non-merge path touches through b5eab05 come from `git log --no-merges --name-only --format=`.
Prioritize dependency cycles, then frequently edited mixed responsibilities.

1. The ring type pulled model and store back into the renderer (9 touches). All eight
   simple cycles used one of those type imports. No runtime loop was needed to trigger them.
2. i18n (35) interleaves schemas and two dictionaries. Server notifications and compaction
   cross into app for SDK-free text and formatting. Keep the required single text source.
3. Banner (29) mixes orchestration and window drawing. Its tests (18) repeat app setup used by other surfaces.
4. CLI (23) mixes command execution with output formatting and presentation decisions.
5. Poller (11) combines scheduling, host selection, parsing and forecast updates.

The CLI and RPC share the service. The host adapter has one entry because it isolates
the daemon process. The indicator feeder has one registration because SDK hooks need a slot.
Neither needs another interface. Vendored UI, SDK registrations, RPC and CLI contracts stay intact.

## Checks

Count all tracked text lines, including docs and generated files. Resolve relative static
imports, re-exports and literal dynamic imports, including types and JS specifiers targeting TS.
Count distinct simple cycles by vertex set and check a topological order after the fix.
All new regression cases passed on the baseline. Each step runs `npm test` and
`npm run build`. No live redemption or provider requests are required.

The largest file remains package-lock.json. npm ci requires the complete generated tree in
one file. Splitting it would break reproducible installation.

| Step | Tests passed | Largest text | Largest other text | Above 500 | Cycles |
|---|---:|---:|---:|---:|---:|
| b5eab05 | 632 | 3650 | 876 | 8 | 8 |
| Break ring import cycles in the view model | 633 | 3650 | 876 | 8 | 0 |
| Link earlier releases and supplementary screenshots | 633 | 3650 | 876 | 6 | 0 |
| Separate CLI output from command execution | 634 | 3650 | 876 | 5 | 0 |
| Keep provider parsing and account grouping together | 635 | 3650 | 876 | 4 | 0 |
| Separate translation schemas from bilingual text | 636 | 3650 | 736 | 3 | 0 |
| Separate composer window rows and their test fixtures | 637 | 3650 | 499 | 1 | 0 |

## Modules

Local imports use file stems except for the pool and codex-resets modules.

| Path | Owns | Imports |
|---|---|---|
| app.tsx | Register app slots | banner, context-row, float-widget, header-widget, home-tokens, hooks, i18n, indicator-store, preview-section, ring-icon, settings-section, sidebar-card, @get-bb/plugin-sdk/app |
| components/ui/button.tsx | Button | motion, utils, @radix-ui/react-slot, class-variance-authority, react |
| components/ui/coarse-pointer-sizing.ts | Pointer sizes | — |
| components/ui/input.tsx | Input | coarse-pointer-sizing, motion, utils, react |
| components/ui/motion.ts | Motion | — |
| host.ts | Host dispatch | codex-app-server, src/shared/codex-resets.ts, @get-bb/plugin-sdk/host |
| lib/utils.ts | Class merging | clsx, tailwind-merge |
| server.ts | Server wiring | i18n, auto-compact, cli, src/server/codex-resets.ts, extra-sources, form-language, limit-notifier, messages, poller, src/server/pool.ts, prices, rpc, storage, threads, token-counter, turn-poll, src/shared/codex-resets.ts, contract, setting-enums, @get-bb/plugin-sdk, zod |
| src/app/auto-compact-next.ts | Auto-compact next step | contract |
| src/app/banner-windows.tsx | Limit rows and bars | utils, format, hooks, model, reset-credits, ui, contract, plan, thresholds |
| src/app/banner.tsx | Composer band | button, auto-compact-next, banner-windows, card-actions, context-row, format, header-model, hooks, model, settings-section, tokens-panel, ui, contract, plan, thresholds, tokens, react |
| src/app/card-actions.tsx | Card controls | utils, format, hooks, ui, react |
| src/app/context-row.tsx | Context panel | button, input, format, hooks, i18n, model, ui, contract, thresholds, @get-bb/plugin-sdk/app, react |
| src/app/float-widget.tsx | Floating widget | format, header-model, hooks, i18n, model, ring-icon, ui, contract, thresholds, @get-bb/plugin-sdk/app, react, react-dom |
| src/app/format.ts | Display formatting | i18n, contract, thresholds, windows |
| src/app/header-model.ts | Header projection | i18n, indicator, model, contract |
| src/app/header-widget.tsx | Header overlay | format, header-model, hooks, i18n, indicator, model, sidebar-card, ui, contract, setting-enums, thresholds, @get-bb/plugin-sdk/app, react, react-dom |
| src/app/home-tokens.tsx | Home widget | hooks, tokens-panel, @get-bb/plugin-sdk/app, react |
| src/app/hooks.ts | SDK subscriptions | header-model, i18n, store, tokens-model, contract, hidden-providers, setting-enums, subscription-prices, tokens, @get-bb/plugin-sdk/app, react |
| src/app/i18n.ts | Bilingual text | tokens-model, contract, pace, setting-enums, summary |
| src/app/indicator-store.ts | Indicator feeder | format, header-model, hooks, i18n, indicator, model, store, contract, setting-enums, @get-bb/plugin-sdk/app, react |
| src/app/indicator.ts | Worst window | format, i18n, model, src/app/pool.ts, accounts, contract, hidden-providers, pace, thresholds |
| src/app/model.ts | Band projections | format, i18n, src/app/pool.ts, contract, forecast, hidden-providers, pace, thresholds, windows |
| src/app/pool.ts | Pool projection | contract, headroom |
| src/app/preview-section.tsx | Live preview | banner, float-widget, header-widget, hooks, ring-icon, sidebar-card, react |
| src/app/reset-credits.tsx | Credit confirmation | button, utils, format, hooks, ui, src/shared/codex-resets.ts, react |
| src/app/ring-icon.tsx | Footer arcs | utils, indicator-store, model, theme, ui, thresholds, react |
| src/app/settings-section.tsx | Plugin settings | button, format, hooks, model, ui, contract, @get-bb/plugin-sdk/app, react |
| src/app/sidebar-card.tsx | Provider cards | utils, banner, card-actions, format, hooks, i18n, indicator, model, src/app/pool.ts, reset-credits, ui, src/shared/codex-resets.ts, contract, plan, @get-bb/plugin-sdk/app, react |
| src/app/store.ts | External stores | — |
| src/app/theme.ts | Dark mode | react |
| src/app/tokens-model.ts | Token periods, heatmap and weekly windows | accounts, contract, plan-prices, plan, subscription-prices, tokens, windows |
| src/app/tokens-panel.tsx | Tokens view | button, utils, format, hooks, i18n, store, theme, tokens-model, ui, contract, costs, provider-colors, subscription-prices, tokens, windows, @get-bb/plugin-sdk/app, react |
| src/app/ui.tsx | Shared controls | utils, model, thresholds |
| src/host/codex-app-server.ts | Codex subprocess | node:child_process, node:readline |
| src/server/auto-compact.ts | Compaction policy | i18n, messages, storage, threads, compact-timing, contract, summary |
| src/server/cli-format.ts | CLI presentation | accounts, src/shared/codex-resets.ts, contract, forecast, headroom, hidden-providers, pace, plan, thresholds, windows |
| src/server/cli.ts | CLI commands | cli-format, src/server/codex-resets.ts, rpc, threads, token-counter, accounts, contract, headroom, hidden-providers, thresholds, tokens, @get-bb/plugin-sdk |
| src/server/codex-resets.ts | Reset cache | src/shared/codex-resets.ts, contract, node:crypto |
| src/server/extra-sources.ts | Other plugins' limits | messages, src/server/pool.ts, zod |
| src/server/form-language.ts | Form reload | messages, setting-enums |
| src/server/limit-notifier.ts | Limit pushes | format, i18n, messages, storage, threads, accounts, forecast, hidden-providers, thresholds, windows |
| src/server/messages.ts | Message cleaning | — |
| src/server/poller.ts | Host polling | messages, provider-data, storage, contract |
| src/server/pool.ts | Pool source | messages, poller, storage, contract, headroom, setting-enums, node:crypto, zod |
| src/server/prices.ts | API price table | storage, costs |
| src/server/provider-data.ts | Provider parsing and grouping | messages, storage, contract, forecast, pace, plan, windows, zod |
| src/server/rpc.ts | RPC service | auto-compact, src/server/codex-resets.ts, poller, src/server/pool.ts, storage, threads, contract, hidden-providers, setting-enums |
| src/server/storage.ts | KV persistence | contract, costs, forecast, pace, setting-enums, tokens, @get-bb/plugin-sdk |
| src/server/threads.ts | Thread operations | storage, contract, hidden-providers, setting-enums, zod |
| src/server/token-counter.ts | Token collection | storage, threads, costs, tokens |
| src/server/turn-poll.ts | Poll after a turn | — |
| src/shared/accounts.ts | Account grouping | contract |
| src/shared/codex-resets.ts | Host schemas | @get-bb/plugin-sdk, zod |
| src/shared/compact-timing.ts | Compaction timing | — |
| src/shared/contract.ts | RPC schemas | src/shared/codex-resets.ts, pace, setting-enums, @get-bb/plugin-sdk, zod |
| src/shared/costs.ts | Cost ledger | tokens, windows |
| src/shared/forecast.ts | Window projection | thresholds, windows |
| src/shared/headroom.ts | CLI verdicts | accounts, contract, forecast, hidden-providers, pace, thresholds |
| src/shared/hidden-providers.ts | Provider visibility | — |
| src/shared/pace.ts | Pace hysteresis | forecast, thresholds |
| src/shared/plan-prices.ts | Plan prices | — |
| src/shared/plan.ts | Plan labels | — |
| src/shared/provider-colors.ts | Provider colours | — |
| src/shared/setting-enums.ts | Fixed-value settings | — |
| src/shared/subscription-prices.ts | Subscription prices | — |
| src/shared/summary.ts | Summary protocol | — |
| src/shared/thresholds.ts | Alert thresholds | — |
| src/shared/tokens.ts | Token arithmetic | setting-enums, windows |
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
| test/card-style.test.tsx | src/app/hooks.ts, src/app/sidebar-card.tsx, test/app-fixtures.tsx |
| test/cli-headroom.fixture.ts | src/shared/contract.ts, src/shared/forecast.ts, src/shared/windows.ts |
| test/cli-headroom.test.ts | src/server/cli.ts, src/server/rpc.ts, src/shared/contract.ts, src/shared/headroom.ts, src/shared/windows.ts, test/cli-headroom.fixture.ts |
| test/cli.test.ts | src/server/auto-compact.ts, src/server/cli.ts, src/server/poller.ts, src/server/rpc.ts, src/server/threads.ts, src/server/token-counter.ts, src/shared/contract.ts, src/shared/forecast.ts, src/shared/windows.ts, test/helpers.ts |
| test/closed-windows.test.ts | src/server/poller.ts, src/server/storage.ts, src/shared/forecast.ts, src/shared/windows.ts, test/helpers.ts |
| test/codex-resets-card.test.tsx | src/app/sidebar-card.tsx, test/app-fixtures.tsx |
| test/codex-resets.test.ts | src/host/codex-app-server.ts, src/server/cli.ts, src/server/codex-resets.ts, src/server/rpc.ts, src/shared/codex-resets.ts, src/shared/contract.ts, test/helpers.ts |
| test/compact-timing.test.ts | src/shared/compact-timing.ts, src/shared/setting-enums.ts |
| test/context-row.test.tsx | app.tsx, src/app/context-row.tsx, src/app/model.ts, test/app-fixtures.tsx |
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
| test/pace.test.ts | src/shared/forecast.ts, src/shared/pace.ts, src/shared/windows.ts |
| test/palette.test.ts | src/app/ui.tsx |
| test/plan-prices.test.ts | src/shared/plan-prices.ts |
| test/plan.test.ts | src/shared/plan.ts |
| test/plugin.test.ts | server.ts, src/shared/contract.ts, src/shared/windows.ts, test/helpers.ts |
| test/poller-hosts.test.ts | src/server/poller.ts, src/server/storage.ts, src/shared/accounts.ts, src/shared/windows.ts, test/helpers.ts |
| test/poller.test.ts | src/server/limit-notifier.ts, src/server/messages.ts, src/server/poller.ts, src/server/storage.ts, src/shared/contract.ts, src/shared/windows.ts, test/helpers.ts |
| test/pool-app.test.ts | src/app/i18n.ts, src/app/indicator.ts, src/app/model.ts, src/app/pool.ts, src/server/cli.ts, src/server/rpc.ts, src/shared/contract.ts, src/shared/headroom.ts, src/shared/windows.ts, test/cli-headroom.fixture.ts |
| test/pool.test.ts | src/server/pool.ts, src/server/storage.ts, src/shared/setting-enums.ts, src/shared/windows.ts, test/helpers.ts |
| test/prices.test.ts | src/server/prices.ts, src/server/storage.ts |
| test/provider-colors.test.ts | src/shared/provider-colors.ts |
| test/ring-icon.test.tsx | app.tsx, src/app/hooks.ts, src/app/indicator-store.ts, src/app/ring-icon.tsx, test/app-fixtures.tsx |
| test/settings.test.tsx | app.tsx, src/app/format.ts, src/app/i18n.ts, src/shared/setting-enums.ts, src/shared/windows.ts, test/app-fixtures.tsx |
| test/sidebar-card.test.tsx | app.tsx, src/app/hooks.ts, src/app/i18n.ts, src/app/model.ts, src/app/sidebar-card.tsx, src/shared/windows.ts, test/app-fixtures.tsx |
| test/storage-hosts.test.ts | src/server/storage.ts, src/shared/windows.ts, test/helpers.ts |
| test/subscription-prices.test.ts | src/shared/subscription-prices.ts |
| test/summary-clear.test.ts | src/app/format.ts, src/app/i18n.ts, src/server/auto-compact.ts, src/server/threads.ts, src/shared/summary.ts, test/helpers.ts |
| test/thread-host.test.ts | src/server/threads.ts, test/helpers.ts |
| test/token-counter.test.ts | src/server/storage.ts, src/server/token-counter.ts, src/shared/windows.ts, test/helpers.ts |
| test/tokens-model.test.ts | src/app/tokens-model.ts, src/shared/contract.ts, src/shared/windows.ts, test/app-fixtures.tsx |
| test/tokens-panel.test.tsx | src/app/home-tokens.tsx, src/app/tokens-model.ts, src/app/tokens-panel.tsx, src/shared/contract.ts, src/shared/windows.ts, test/app-fixtures.tsx |
| test/tokens.test.ts | src/shared/tokens.ts, src/shared/windows.ts |
| test/turn-poll.test.ts | src/server/turn-poll.ts |

## Review against b5eab05

The final local run of `npm run check` and `npm run build` passed.
Comparing TypeScript syntax trees across the split CLI, poller, dictionaries and
banner found the same declarations and bodies after excluding imports and exports.
Original entry modules continue to expose the moved exports. The split adds no
runtime wrapper. SDK registration, shared schemas, pool integration and storage are unchanged.
