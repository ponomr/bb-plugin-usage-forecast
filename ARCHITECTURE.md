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

| Path | Owns |
|---|---|
| app.tsx | Register app slots |
| components/ui/button.tsx | Button |
| components/ui/coarse-pointer-sizing.ts | Pointer sizes |
| components/ui/input.tsx | Input |
| components/ui/motion.ts | Motion |
| host.ts | Host dispatch |
| lib/utils.ts | Class merging |
| server.ts | Server wiring |
| src/app/auto-compact-next.ts | Auto-compact next step |
| src/app/banner-windows.tsx | Limit rows and bars |
| src/app/banner.tsx | Composer band |
| src/app/card-actions.tsx | Card controls |
| src/app/composer-limits.tsx | Tile beside the model picker, phone line and their card |
| src/app/context-row.tsx | Context panel |
| src/app/disclosure.tsx | One-line row that opens on tap |
| src/app/float-widget.tsx | Floating widget |
| src/app/format.ts | Display formatting |
| src/app/header-model.ts | Header projection |
| src/app/header-widget.tsx | Header overlay |
| src/app/home-tokens.tsx | Home widget |
| src/app/hooks.ts | SDK subscriptions |
| src/app/i18n.ts | Bilingual text |
| src/app/indicator-store.ts | Indicator feeder |
| src/app/indicator.ts | Worst window |
| src/app/keys.ts | Keyboard moves and closing an open card |
| src/app/model.ts | Band projections |
| src/app/pool.ts | Pool projection |
| src/app/preview-section.tsx | Live preview |
| src/app/quota-hint-model.ts | Which providers have quota to spare |
| src/app/quota-hint.tsx | Used-up limit's hint in the band and the card |
| src/app/reset-credits.tsx | Credit confirmation |
| src/app/ring.tsx | One percent as a ring |
| src/app/ring-icon.tsx | Footer arcs |
| src/app/settings-section.tsx | Plugin settings |
| src/app/sidebar-card.tsx | Provider cards |
| src/app/store.ts | External stores |
| src/app/theme.ts | Dark mode |
| src/app/thread-cost.tsx | Open thread's cost and its last turn |
| src/app/tokens-last.ts | Stored last token answer |
| src/app/tokens-model.ts | Token periods, heatmap and weekly windows |
| src/app/tokens-panel.tsx | Tokens view |
| src/app/ui.tsx | Shared controls |
| src/app/window-figure.tsx | Big-numbers and ring figures |
| src/host/claude-plan.ts | Claude plan from `claude auth status` |
| src/host/codex-app-server.ts | Codex subprocess |
| src/server/auto-compact.ts | Compaction policy |
| src/server/claude-plan.ts | Claude plan multiplier |
| src/server/cli-format.ts | CLI presentation |
| src/server/cli.ts | CLI commands |
| src/server/codex-resets.ts | Reset cache |
| src/server/extra-sources.ts | Other plugins' limits |
| src/server/form-language.ts | Form reload |
| src/server/limit-notifier.ts | Limit pushes |
| src/server/poller.ts | Host polling |
| src/server/pool.ts | Pool source |
| src/server/prices.ts | API price table |
| src/server/provider-data.ts | Provider parsing and grouping |
| src/server/rpc.ts | RPC service |
| src/server/settings-move.ts | One-time settings move |
| src/server/storage.ts | KV persistence |
| src/server/threads.ts | Thread operations |
| src/server/token-counter.ts | Token collection |
| src/server/turn-poll.ts | Poll after a turn |
| src/server/warn-once.ts | A lasting failure logged once |
| src/shared/accounts.ts | Account grouping |
| src/shared/claude-plan.ts | Claude plan host schemas |
| src/shared/codex-resets.ts | Host schemas |
| src/shared/compact-timing.ts | Compaction timing |
| src/shared/contract.ts | RPC schemas |
| src/shared/costs.ts | Cost ledger |
| src/shared/forecast.ts | Window projection |
| src/shared/headroom.ts | CLI verdicts |
| src/shared/hidden-providers.ts | Provider visibility |
| src/shared/messages.ts | Error texts for logs, storage and the UI |
| src/shared/pace.ts | Pace hysteresis |
| src/shared/plan-prices.ts | Plan prices |
| src/shared/plan.ts | Plan labels |
| src/shared/provider-colors.ts | Provider colours |
| src/shared/setting-enums.ts | Fixed-value settings |
| src/shared/subscription-prices.ts | Subscription prices |
| src/shared/summary.ts | Summary protocol |
| src/shared/thresholds.ts | Alert thresholds |
| src/shared/tokens.ts | Token arithmetic |
| src/shared/turn-proof.ts | Proof of a single finished turn |
| src/shared/windows.ts | Window identity |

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
