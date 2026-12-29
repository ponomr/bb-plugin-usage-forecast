---
name: usage-forecast
description: Read provider usage limits and their reset forecasts, check a thread's context fill, compact a thread, or set per-thread auto-compact with the Ultimate Usage Widgets plugin's `bb usage-forecast` CLI (plugin id `usage-forecast`, formerly named Usage Forecast). Use when asked how much of a Claude Code or Codex limit is left, which provider has headroom, when a window resets, whether a thread needs compacting, why auto-compact did or did not run, how many tokens BB threads used today or this month, or how many Codex reset credits are left and how to redeem one.
---

# Ultimate Usage Widgets (`usage-forecast`)

The plugin polls `system.usageLimits` on the bb server and keeps a history of
each limit window, so forecasts work while no client is open. A window is
identified by provider and label (`claude-code` / `Current session`).

## Commands

- `bb usage-forecast status [--refresh] [--json]` — every provider and window:
  percent used, time to reset and the forecast from the current pace: either
  `at this pace lasts to reset (N% at reset)` or `at this pace runs out <UTC time>
  (<span> before reset), budget N%/day` (`/hour` for five-hour windows,
  `N% until reset` when less than one day or hour is left). In the first 5 %
  of a window it says `too early to judge`. After enough history it adds the
  past windows as a reference (`usual pace N% (K windows)`). `[over 100%]` means
  the current pace runs out before the reset. The bracket after the percent is
  the pace state: `[calm]`, `[tight]` (85–100 % at reset), `[will not last]`,
  `[critical]` (runs out within a tenth of the window) or `[used up]`; early
  windows have none. `--refresh` polls now. With more than
  one bb host each block names its host (`codex (Plus) on MacBook: ok`); hosts
  signed in to one account share a block, and a host that is not connected
  says from when its data is. A provider in the `hiddenProviders` setting
  ends with `[hidden]`. A plan multiplier shows after the plan name
  (`claude-code (Max 5×)`). `--json` has the same data per host in `hosts`;
  every provider has `planMultiplier` (number or `null`) and `hidden`, and
  every window gains a `verdict` object (below). With the `accountPool`
  setting on, an `Account pool` block lists bb's Account Pooler accounts
  (`codex 2 (Plus): ok`, plus `given to new chats by the pool` under the
  account Account Pooler routes new chats to), before the machines for
  `first`, after them for `after`; `--json` has them in `pool.accounts`
  (`number`, `count`, `picked`, `hidden`, window verdicts); `pool` is `null`
  while the setting is off.
- `bb usage-forecast headroom [--refresh] [--json] [--host <id or name> | --thread <threadId>]` —
  one line per provider account, from the most headroom to the tightest:
  `1. codex (Plus): headroom – Weekly limit 57%, on pace for 69% at reset in 1d 6h`.
  The verdict is the state of the account's tightest window: `headroom` (every
  window calm), `tight`, `short`, `critical`, `hit` (with `available again in
  <span>`) or `unknown` (no usage access, error, no current window). A window
  early in its period or without a forecast counts by its used percent (tight
  from 75 %); a window whose reset has passed does not count. `--host` or
  `--thread` keeps the accounts of one host. Data polled more than 30 minutes
  ago is marked `Stale:` (`"stale": true` in JSON); one account measured
  that long ago, as on a host that is not connected, ends with `measured
  <span> ago` and has its own `stale`. `--json` gives `polledAt`,
  `ageMs`, `stale`, `entries` with `providerId`, `planLabel`,
  `planMultiplier`, `hosts`, `verdict`, `availableAt`, `worstWindow` (the
  window and its `verdict` fields), `status`, `message`, `measuredAt` and
  `stale`, and `hidden`: the provider ids the `hiddenProviders` setting left
  out of the ranking (the text ends with `hidden: <ids>`). With `--thread`
  the thread's own provider stays in even when hidden. With the
  `accountPool` setting on, each Account Pooler account is ranked as well
  (`codex 2 in the account pool (Plus): …`; JSON `pool: {number, count}`,
  `null` for a machine's account); `--host` and `--thread` leave them out.
- `bb usage-forecast thread <threadId> [--json]` — context fill (tokens and % of the working limit), the limit and its source
  (this thread, the provider setting, where the provider compacts on its own, the global setting, or the model window),
  whether the agent is answering, the effective auto-compact policy and its
  source (settings or this thread), the cooldown.
- `bb usage-forecast compact <threadId>` — compact now. It queues a `/compact`
  turn, so it refuses while the thread is answering. For a provider that
  cannot compact, with `summaryClearEnabled` on, it starts summary and clear
  instead and returns at once.
- `bb usage-forecast override <threadId> inherit|off|on [--threshold 50-95] [--limit <tokens>]` —
  per-thread auto-compact. `inherit` follows the settings. `--limit` sets the
  thread's working context limit in tokens (10 000–2 000 000; `0` returns to
  the provider and global limits); without it the stored limit is kept.
- `bb usage-forecast tokens [--json]` — tokens used in BB threads: per
  provider `today W (A), month W (A)` for the server's local day and month,
  then the ten most recently counted threads (`<threadId> <provider> W`). `W`
  leaves cache reads out, `A` is the provider's `totalTokens`. Only BB
  threads count, and Hermes ACP agents report none. The numbers are
  approximate: bb keeps only a thread's newest token event, so the first
  collection books a thread's whole known total in the hour of its last turn,
  and a thread's own total is a lower bound (for Claude Code it misses
  earlier runtime runs). While the first collection runs, a last line gives its progress;
  `--json` has `providers`, `threads` and `backfill`.

- `bb usage-forecast codex-reset [--host <id or name>] [--yes] [--json]` —
  Codex reset credits on one host (a credit resets Codex's weekly and
  5-hour windows at once). Without `--yes` it only shows them: `Codex on
  <host>: reset credits: 2, the next expires <UTC time> (<title>)`. With
  `--yes` it redeems one; that cannot be undone. Without `--host` it uses
  the only host with Codex and fails with the host list when there are
  several. `status` shows the same count under Codex (`resetCredits` in
  JSON); credits are re-read at most every 15 minutes and on `--refresh`.

The current thread id is in `bb status` or `$BB_THREAD_ID`.

`verdict` of a window in `status --json`, computed at the moment of the call:

| Field | Meaning |
| --- | --- |
| `state` | `calm`, `tight`, `short`, `critical`, `hit`, `early` (first part of the window) or `unknown` (no forecast, or the reset has passed) |
| `lasts` | `true` for calm and tight, `false` for short, critical and hit, `null` for early and unknown |
| `runsOutAt` | epoch ms when the current pace runs out before the reset, else `null` |
| `projectedPercent` | percent used at the reset by the main projection, or `null` |
| `paceDeviationPercent` | used percent minus an even spend so far (positive: faster than even), or `null` |
| `resetsInMs` | time to the reset, or `null` |

## Choosing a provider

- Before a long or parallel job, run `bb usage-forecast headroom --thread "$BB_THREAD_ID"`
  (or `--json`) and prefer a provider whose verdict is `headroom`.
- When the provider in use is `short`, `critical` or `hit`, tell the user and
  name the providers with headroom; do not switch providers on your own.
- Never run `codex-reset --yes` on your own. When Codex is `short`,
  `critical` or `hit` and its host has reset credits, tell the user the
  count and when the next one expires, and redeem one only when they ask.
- A provider missing from `headroom` may be hidden by the user (see
  `hidden`); do not suggest it, and do not change the setting unless asked.
- With `stale` data, run it again with `--refresh` before deciding; an
  account that stays stale belongs to a host that is not connected, so do not
  count on its numbers.

## Settings

`bb plugin config usage-forecast` shows them; change them in Settings → Plugins →
Ultimate Usage Widgets. The page groups them as Display, Tokens, Limits and
Context, and its section «How it looks» draws every widget in the chosen
styles. The limits card's style (rows or big numbers) is a switch in the card.

| Setting | Default | Range |
| --- | --- | --- |
| `contextLimitTokens` | 150 000 | 10 000–2 000 000 (global limit; used when no provider limit or reported compaction point applies) |
| `claudeCodeContextLimitTokens` | 0 (auto) | 0, 10 000–2 000 000 (auto: where Claude Code compacts on its own, as bb reports it) |
| `codexContextLimitTokens` | 0 (auto) | 0, 10 000–2 000 000 (bb reports no compaction point for Codex; auto uses the global limit) |
| `autoCompact` | `off` | `off`, `idle` (as soon as the thread stops), `cache` (3 minutes before the prompt cache expires) |
| `autoCompactThresholdPercent` | 80 | 50–95 |
| `summaryClearEnabled` | `false` | — (summary and clear for providers that cannot compact) |
| `limitPushes` | `all` | `off`, `low` (a window reaches the threshold or runs out), `all` (also when it will not last to its reset and when a window that ran out is back); through the `push-notifications` plugin; of the Account Pooler's accounts only those the pool gives new chats |
| `limitNotifyPercent` | 90 | 50–100 |
| `pollEvery` | `auto` | `auto` (every 3 minutes, every 10 after 30 minutes with no turn), `1`, `3`, `10` |
| `language` | `auto` | `auto`, `en`, `ru` (UI language; `auto` follows the browser, pushes the browser that reported last) |
| `percentMode` | `left` | `left`, `used` (what the UI's limit rings, bars, percents, notes and pushes show; the CLI and its JSON always give the share used) |
| `headerShow` | `bars` | `bars`, `line`, `icon`, `providers`, `off` (the limits at the top right of the page header: `bars` the 5-hour and weekly windows with a bar, percent and reset in two rows; `line` the same in one line, the bar under each window; `icon` the provider's icon and the 5-hour percent in large type, or the weekly one, named, for a provider without a 5-hour window; `providers` each provider's worst window by its icon; on a phone `icon` stays as it is and every other mode but `off` is the worst window's name over its percent; a press opens the limits card. `numbers` and `forecast`, gone since 0.4.89, read as `bars`) |
| `composerLimits` | `off` | `bars`, `rings`, `off` (the 5-hour and weekly percents of the thread's own provider beside the composer's model picker, where the row has room; on a phone also a thin line over the folded composer, with the context, unless `showBand` is on; a press opens the details) |
| `floatWidget` | `off` | `off`, `lines` (one line per provider), `big` (per provider its name over the 5-hour and weekly percents in large type, each under its label and the time to its reset); a panel at the window's right edge that folds into a round badge with two rings, dragged up or down; hidden on the plugin's settings page |
| `showHomeTokens` | `true` | — (the Tokens widget on the home page) |
| `apiCost` | `header` | `off` (no price download, no costs), `home` (costs in the Tokens widget and the band), `header` (also the open thread's cost in the page header) |
| `subscriptionPrices` | empty | `id=USD` a month, comma-separated, for the payback line; a provider not named uses its plan's public price where known |
| `showBand` | `true` | — (the band above the composer; on is Auto: one row of bars while all is calm, the headline and Compact when a window runs out or the context passes 80%; off removes the band and its Compact button, everything else works as before) |
| `accountPool` | `off` | `off`, `first`, `after` (bb's Account Pooler accounts: `first` puts a Pool tab first in the limits card and draws the band, header, ring and floating widget from each provider's account for new chats, else its freest; `after` adds the Pool tab after the machines) |
| `hiddenProviders` | empty | provider ids separated by commas or spaces; left out of the band's other providers, the sidebar icon and card, the header, the floating widget, limit pushes and `headroom` |

The thread's working limit is, in order: the thread's own limit, the provider
setting, the point where the provider compacts on its own (Claude Code reports
it after a turn, e.g. 167 000 of a 200 000 window; the plugin reuses the last
reported value for the same window while a turn runs), the global limit. A
smaller model window caps it. The fill percent and the threshold are of this
limit.

Do not turn `autoCompact` or `summaryClearEnabled` on unless the user
asks for it.

## How auto-compact decides

- It runs only on `thread.idle`, when the context is at or above the
  threshold, and never for an answering thread.
- With `autoCompact` on `cache` it does not compact on idle but plans the
  compact for 3 minutes before the prompt cache expires (Claude Code reports
  a one-hour cache); `thread` prints «Planned compact: in …». A new turn
  drops the plan, and a plan that fires after the expiry skips the compact.
  Codex reports no cache lifetime and compacts on idle.
- When the limit lies above the point where the provider compacts on its own,
  the threshold is capped 2 % of the window below that point so the compact
  happens between turns. Codex reports no such point: keep its limit at or
  below its own auto-compact limit.
- With a large model window (for example 1M tokens) the provider's own point
  comes very late, so the threshold does too. A user who wants earlier
  compacts sets `claudeCodeContextLimitTokens` or `codexContextLimitTokens`
  to the size they want to work with.
- After a compact, or a failed attempt, the thread waits 10 minutes.
- A provider whose compact fails as unsupported (custom ACP agents) is
  skipped for 24 hours, unless `summaryClearEnabled` is on: then the plugin
  sends the agent a request for a summary starting with `[context-summary]`,
  waits up to 10 minutes for that turn, clears the context
  (`threads.clearContext`) and sends the summary back as the next message.
  No summary, a failed turn or a new user turn means no clear. Log entries
  of this kind say «summary and clear».
- Every attempt is logged with the fill before and after; `status` shows the
  last five.
- After a failed poll the next one waits 5 minutes, after two failures in a row
  15 minutes, counted per host. `bb plugin list` shows the `poll-limits`
  schedule as failed only while no connected host answers; one host's error
  is on that host in `status` and in the plugin log.

## Troubleshooting

- No numbers for a provider: `status` shows `not installed`, `no usage access`,
  `session expired` or the error. `no usage access` means bb found no sign-in
  that can read plan usage: Claude Code signed in only with a
  `CLAUDE_CODE_OAUTH_TOKEN` from `claude setup-token` runs, but that token
  lacks the `user:profile` scope bb needs for limits. Sign in with
  `claude /login` on that host to get them back. The plugin never reads
  provider credentials.
- Errors: `bb plugin list` (schedule row) and `bb plugin logs usage-forecast`.
- No limits in the page header: the `headerShow` setting is `off`.
- No limits by the message field: `composerLimits` is `off` (the default), the
  thread's provider has no limits, or the model's name leaves no room (a phone).
- No floating widget: `floatWidget` is `off` (the default), or the plugin's own
  settings page is open.
- No band above the composer: the `showBand` setting is off. The sidebar
  ring is hidden in bb itself (More → Customize footer), not by a setting.
- To stop everything: `bb plugin disable usage-forecast`. Threads, providers and
  the stored history stay unchanged.
