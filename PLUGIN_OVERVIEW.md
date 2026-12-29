## What you get

Your Claude Code and Codex limits wherever you look in bb, each coloured by whether it lasts to its reset.

- **Page header.** The open thread's 5-hour and weekly windows at the top right: bar, percent and time to the reset. Looks: two rows, one line, the provider's icon with one large percent, or every provider by its icon. On a phone: the worst window's name over its percent.
- **Sidebar icon.** Two rings: 5-hour outside, weekly inside in seven parts.
- **Band above the composer.** One row of bars while all is calm. When a window will not last or the context passes 80%, a headline, an auto-compact switch and a Compact button join it. Expanded: a line per window, the context, other providers and the thread's tokens; details on tap.
- **Limits by the message field.** Optional: the thread provider's 5-hour and weekly percents beside the model, as bars or rings; on a phone also a thin line over the folded field.
- **Floating widget.** Optional panel at the right: big numbers or a line per provider, folds to a badge.
- **Limits card.** The header and the sidebar icon open a card with every provider's windows, one tab per host: rows with bars, big numbers or rings. Refresh, style, settings.
- **Codex reset credits.** The limits card and the band show how many Codex limit-reset credits are left and redeem one only after you confirm.
- **Context card.** On the desktop, the thread context card shows the fill in tokens, the breakdown, Compact and the thread's auto-compact mode.
- **Tokens.** A home page widget (optional): bb threads' tokens for All, 30d, 7d or Today with in, out and cache share, a daily heatmap, three views, a table per agent, the worth of 1% of the W limit, API-price cost vs your plan and the top threads or projects, by period or limit window.

Indicators show the share left (default) or used; «How it looks» in settings previews each widget.

## How the forecast works

The server polls bb for limits every 3 minutes (10 when idle; or a fixed 1, 3 or 10) and right after a turn, even with every client closed. The forecast extends the window's pace once 5 % has passed and learns from the last eight windows. A window without a forecast stays grey; amber means tight or will not last, red means it runs out soon or is used up.

## Several hosts

Each connected host is polled on its own, with its own forecast; a thread shows its host's limits.

## Account pool

Off by default. With bb's Account Pooler, the limits card gets a Pool tab with each pooled account's windows; the one new chats get is marked. As the first tab, it also feeds the header, band, icon and widget.

## Push notifications

At 90 % of a window used (configurable) you get a push via bb's push-notifications plugin, and another when it runs out. Also when the pace says it won't last or it is back, for pool accounts too. On by default.

## Auto-compact

Off by default. When on, the server compacts a thread that goes idle with its context at or above the threshold (80 % by default, 50–95). It never interrupts a turn and can wait until just before the prompt cache expires. The threshold (a percent of the working context limit) is set per thread, per provider or globally.

For a provider that cannot compact (custom ACP agents), an optional setting asks the agent for a summary, clears the context and sends the summary back. Nothing is cleared without a summary.

## CLI and agents

`bb usage-forecast` prints every provider's limits and a thread's context, compacts a thread, sets its auto-compact mode and redeems a Codex reset credit. `bb usage-forecast headroom` tells an agent which provider has room left until its reset. Agents in bb get it as a skill.

## Requirements

Limits come from bb (Claude Code, Codex) and plugins that add providers (Kimi, Gemini). Codex reports only the context total.

## Privacy

All limits come from bb itself; Codex reset credits come from the host's own Codex. The plugin reads no provider credentials. Account e-mails and keys are never stored. The cost estimate downloads LiteLLM's public price table from GitHub daily (can be turned off).

Source and issues: https://github.com/ponomr/bb-plugin-usage-forecast
