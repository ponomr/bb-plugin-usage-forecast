# Changelog

Every release is a `vX.Y.Z` tag on the merge commit. Versions before 0.3.0 were
developed under the name `usage-limits` in a private repository and are not
listed here.

## 0.4.106 — 2026-12-30

### Changed

- The Tokens widget shows its last answer while the fresh one loads only when
  that answer is for the same days. On the first opening of a day, and at
  midnight on an open page, it says that it is loading instead of showing
  yesterday's numbers moved by a day.
- Internal: stored values are read through zod schemas, the two walks over the
  threads share one loop, and repeated helpers were merged. No other change in
  what the plugin shows or does.

## 0.4.105 — 2026-12-29

### Fixed

- The hint about quota to spare no longer promises the machine's quota when a
  new chat would start on an Account Pooler account (UF-56). With the «Account
  Pooler» setting on, wherever its tab stands, Claude Code and Codex are judged
  by where the pool starts a new chat: the machine's sign-in when the pool does
  not serve the provider or is switched off in bb, else the pool's account, the
  tightest when it can be one of several. When that is not known, the provider
  is not offered and the hint says the pool's limits for new chats are unknown.
- With the pool's tab first and the pool not serving the thread's provider, the
  hint no longer calls the thread's limit used up by a pool account's numbers.

## 0.4.104 — 2026-12-29

### Added

- When the 5-hour or weekly limit of the open thread's provider is used up, the
  band names up to two other providers with quota to spare: «Quota to spare ·
  Codex 58% · Grok 49%». A press opens the window, the share left and the reset
  of each (UF-47). The limits card says the same, also with the band off. It is
  a hint only: nothing is switched, and whether a model is available is not
  checked. Hidden providers and readings that are not current are left out, and
  the hint says when it had no fresh data. With the Account Pooler «After
  machines» it goes by the machine's own numbers (see «Limits» in the README).

### Changed

- The plugin keeps the time a source took its numbers apart from the time it
  read them, for the Account Pooler and for other plugins' limits (Kimi,
  Gemini…). The hint trusts only that time.

## 0.4.103 — 2026-12-29

### Added

- The context's details, in the expanded band and in the Mac context card, name
  the tokens left to the auto-compact threshold: «24 000 tokens to the
  auto-compact threshold», or how far past it the context is (UF-51). An
  estimated fill gives «≈». The line is absent while auto-compact is off, the
  agent cannot compact or nothing is measured. It speaks of the plugin's own
  threshold, not of the point where the provider compacts by itself.
- The same details show how long the prompt cache of an idle Claude Code thread
  still lives: «Claude cache · ≈ 10 min left», with auto-compact off too
  (UF-49). It is an estimate from the lifetime bb reports with the last turn.
  The line goes when a message is sent, when the time is up and when bb reports
  no lifetime. A compact planned before the cache expires has its own line
  above it.

### Changed

- The text beside the auto-compact switch promises no compact it cannot be sure
  of: «rechecks after this turn», «rechecks after the next turn» and
  «auto-compact planned in 12m». The Mac context card says it too. A plan made
  before the cache expires is no longer shown once a new turn has started.

## 0.4.102 — 2026-12-29

### Added

- The open thread's cost shows what the last finished turn added: «≈ $4.27
  (+$0.30)» in the band's token line and in the page header; a press says what
  it is. It appears only when the thread's turn events prove that one finished
  turn of one model made the whole growth and that every earlier turn of the
  thread is in the total; otherwise the total stands alone, as before. Threads
  started before this version, or whose context was compacted, show no addition. See «Limits» in the README.
- «Top spenders → Projects»: a project's row opens its threads in place, five
  at first, then up to 200, with their tokens and share. Each links to its
  thread; an automation's run is marked.

### Fixed

- The Tokens widget no longer presents an incomplete cost as the whole one.
  When some of a period's tokens have no price yet, were left out for good, or
  date from before costs were counted, the sum reads «part of the spending at
  API prices», and a line per provider says why. That provider then shows no
  payback ratio: a ratio of a part looked like the subscription paid off less.
- Hidden providers' threads and projects are left out before the top lists are
  cut, so they no longer shorten them.
- The marketplace overview is back under its 4,000-character limit; over it, the
  listing drops the overview.

### Changed

- For the time before this version the server cannot tell whether a cost was
  left out, so «7d», «30d» and «All» read as a part, without ratios, until the
  period lies after the update.
- Threads bb no longer lists read «Threads not in BB's list» instead of
  «Deleted threads»: some of them still exist.

## 0.4.101 — 2026-12-29

### Added

- Limits by the message field (UF-55, UF-48): a new setting, Bars, Rings or Off
  (the default). The 5-hour and weekly percents of the thread's own provider
  stand beside the model picker; a press opens a card with resets, forecasts,
  the context and the other providers. On a phone a thin line over the folded
  message field shows the same with the context's fill, unless the band is on.
- The limits card has a third style, Rings: the 5-hour and weekly percents
  inside rings, with the label and the reset beside them.

### Changed

- «Icon and 5H» in the header always shows the 5-hour percent. Since 0.4.87 the
  week took its place, named «W», when it would not last to its reset. A
  provider without a 5-hour window still shows its weekly one, named.

## 0.4.99 — 2026-12-29

### Changed

- The weekly ring, in the sidebar footer and in the floating widget's folded
  badge, is drawn in seven parts, one per day of the week, so the two rings
  are told apart at a glance. The 5-hour ring stays a solid arc.

## 0.4.98 — 2026-12-29

### Changed

- On a phone the header limits name the window: «5H» or «W» over its percent,
  in place of a dot. The box is 44 px wide instead of 52, so the thread's title
  gains 8 px. A group's window reads by its span alone («5H», not «Gemini 5H»),
  a model's own window by its first letter. «Icon and 5H» and wider screens
  look as before.

## 0.4.97 — 2026-12-26

### Fixed

- In the thread of a provider that has model windows only (Antigravity) the
  header, and the floating widget's badge, show the worst of them instead of
  «No limits data».
- When one provider's read fails while the others on its host answer, the
  header no longer passes its last numbers off as current: they turn grey and
  the tooltip gives the reason and their time. The floating widget greys them
  too.
- In a thread on a host that cannot be read now, the header says so also when
  another host still reads the same provider.

## 0.4.96 — 2026-12-26

### Changed

- Code only, nothing changes on screen: unused options, repeated helpers and
  needless guards found by the audit of 2026-12-25 are gone, about 120 lines.
  `ARCHITECTURE.md` loses its finished refactoring report, and the README
  names the bb version it was last tested with.

## 0.4.95 — 2026-12-26

### Added

- The Claude plan is named with its multiplier, «Max 5×» or «Max 20×», and
  the payback line counts Max 20× at $200 a month; it was $100 for every Max.
  bb does not report the multiplier, so the plugin asks each host's own
  `claude auth status`, at most once an hour. Only the plan and the number
  leave the host; the e-mail and the organization in that answer are dropped
  there.

## 0.4.94 — 2026-12-26

### Fixed

Bugs found by the code audit of 2026-12-25, each with a test that failed on it.

- A refresh pressed while one host was read after its turn returned with that
  host alone; now every host is read. After a redeemed Codex reset the limits
  are read again even when a poll was already running.
- Outside a thread, a provider with model windows only (Antigravity) as the
  worst one emptied the header and the ring; the worst provider with a 5-hour
  or weekly window is shown instead.
- When every provider of a host failed, the header and the ring's tooltip
  showed its last percents as current; they now say from when they are.
- The payback line vanished when another host had the provider not installed or
  signed out, and counted a shared subscription twice after one of its hosts
  signed out.
- `subscriptionPrices` reads a decimal comma («codex=4,99» was $4) and a comma
  between thousands.
- After a redeemed reset the number of credits left could stay old for 15
  minutes.
- A manual refresh of the account pool during a scheduled one got bb's cached
  numbers.
- With nine or more providers the «W limit» lines and the top threads by limit
  window had no data.
- After one failed write the settings form's labels no longer followed the
  language until the plugin was reloaded.
- Two threads compacting at the same moment could lose one entry of the
  compact log.
- A third-party provider is named as bb names it («Grok Build») in the header,
  the ring's tooltip, the limits card, the band, the floating widget, the
  thread's context and the settings, not by its id.
- The settings page says «в порядке» instead of «ok» in Russian.

## 0.4.93 — 2026-12-25

### Changed

- «W limit» in the Tokens section tells what 1 % of the weekly window is worth
  at API prices, then in new tokens: «1% ≈ $6.94 · 82% left ≈ $569 · 1% ≈ 650k
  new tokens». It counted every token before, and most of those are cache
  reads, which cost a tenth. Where the window is not priced in full, the line
  has the new tokens alone. Below 10 % used it is marked «rough» (#142).

### Fixed

- On a new install the cost at API prices held the earlier threads too, but
  said it began on the install day. The subscription's payback then compared
  weeks of costs with a day or less of the subscription and came out far too
  high. The cost now begins with the first priced hour; stored data is
  repaired on the first load (#142).

## 0.4.92 — 2026-12-23

### Changed

- Less code for the same widgets, about 340 lines fewer. The open thread, the
  links to threads and projects and the card's style switch use bb's own
  calls instead of the plugin's stand-ins.
- The note after a failed save of the card style stays until the next press or
  until the card closes; it went after 8 seconds before.
- An error text from Codex about reset credits can be up to 500 characters
  long, as every other error text; it was cut at 200.

### Removed

- One-time repairs of data from old versions: windows that ended early (stored
  before 0.4.23), costs missed before 0.4.67, unread samples from before
  0.4.16 and the folded state of the token view from before 0.4.62. Who
  updates from such a version straight to this one keeps that data as it is.

## 0.4.91 — 2026-12-23

### Changed

- Big numbers in the limits card: the label and the time to the reset stand
  over the percent, where a small label stood under it and no reset at all.
  The 5-hour and weekly windows are two columns, the same for every provider;
  any other window, such as Fable, is a line below them. Space replaces the
  rule between the providers.
- Big numbers in the floating widget look the same, with the time to each
  reset. The panel is about 160 px wide instead of 125.
- The limits card in the sidebar grows to 24rem, or half the window, before it
  scrolls (19rem before), so a third provider usually fits without scrolling.

## 0.4.90 — 2026-12-23

### Changed

- The band with auto-compact on takes two lines instead of three or four: the
  headline, the switch and Compact share one line and never wrap. What
  auto-compact does next is shorter («Auto compact 80% · after the next turn»)
  and is cut first when the line is full; its tooltip has the whole text.
- On a phone, a band that only the context opened has the switch and Compact
  in the first line; «On track to Thursday's reset.» is left out there, and
  shown when the band is expanded. A headline about a limit keeps a line of
  its own there, so that band has three.

### Removed

- The question after switching auto-compact on past its threshold («Now» or
  «After the next reply»). «Now» did what Compact beside it does, and the
  switch already says «after the next turn».

## 0.4.89 — 2026-12-23

### Changed

- The «Header» setting's default is «Bars, two rows»: both windows with a bar,
  percent and reset, in about the width «Numbers» had.

### Removed

- The header looks «Numbers» and «Forecast first». «Numbers» was the bars'
  looks without the bars and the weekly reset; «Forecast first» was the same
  until a window would not last, which the colour and the limits card say too.
  Where one of them was chosen, the header shows «Bars, two rows»; nothing
  needs to be set again.

## 0.4.88 — 2026-12-23

### Changed

- The settings form has 19 fields instead of 28, in four groups: DISPLAY,
  TOKENS, LIMITS, CONTEXT. Eleven fields became five:
  - «Floating widget»: Off, Lines, Big numbers (was a switch and a style);
  - «Cost at API prices»: Off, Home page, Home and header (was two switches);
  - «Push notifications»: Off, Running short, All (was three switches);
  - «Check the limits»: Auto, every 1, 3 or 10 minutes (was a number and
    «Check less when idle»). Auto, the default, asks every 3 minutes and
    every 10 while no thread works; the default was every 2;
  - «Auto-compact»: Off, At once, Before cache (was a switch and a timing).
- Your choices move to the new fields on the first load, which reloads the
  plugin once. Where nothing fits exactly, the move takes the nearest interval
  (the shorter one on a tie) and leaves off what was off: with only one of
  «won't last» and «is back» on, pushes become Running short. One exception:
  pushes turned off only for pool accounts, see Removed.
- The names in `bb plugin config usage-forecast` changed with the fields:
  `floatWidget`, `apiCost`, `limitPushes`, `pollEvery`, `autoCompact`. The old
  names no longer work.
- A thread with its own auto-compact on, while the setting is Off, compacts as
  soon as it is idle: with Off there is no «Before cache» to follow.
- The limits card's style is chosen only by the switch in the card.

### Removed

- «Sidebar icon»: the icon always shows two rings; One ring is gone.
- «Push for pool accounts»: pushes go to the accounts the pool gives new
  chats, the former default, while «Push notifications» is on. The choices
  All accounts and Off are gone.

## 0.4.87 — 2026-12-23

### Added

- The «Header» setting has a look «Icon and 5H» (`icon`): the provider's icon
  and the 5-hour percent in large type, on a phone too. When the weekly
  window will not last to its reset (or is used up) and is the worse of the
  two, its percent stands there instead, named: «W 47%». The tooltip still
  names both windows with their resets.

## 0.4.86 — 2026-12-23

### Changed

- The daily grid of the home Tokens section starts with the first week with
  data instead of a mostly empty year. Its cells are larger (16 px), months
  are named above it and a «less … more» scale explains the brightness. The
  pointed day's figures stand beside the grid, a line each, so the section
  keeps its height. As history grows, the last weeks that fit are shown: 29 in
  a card on a computer, 12 on a 440 px phone (they were 52 and 29).

## 0.4.85 — 2026-12-23

### Fixed

- The «Header» setting's two looks with bars are called «Bars, two rows» and
  «Bars, one line». The names of 0.4.84 were cut in the settings list to the
  same «Numbers and bars, …», so the chosen one could not be told. The stored
  values do not change.

## 0.4.84 — 2026-12-23

### Added

- The «Header» setting has a second look with bars: «Numbers and bars, one
  line» (`line`). Both windows stand side by side, each with its label,
  percent and reset over a bar as wide as they are. The look in two rows is
  unchanged and is now called «Numbers and bars, two rows»; its stored value
  stays `bars`. The line is about 60 px wider. On a phone the header is the
  same dot and percent in every look.

## 0.4.83 — 2026-12-23

### Changed

- The payback lines of the home Tokens section compare two sums for the same
  time: «Claude Code $296 vs $12 subscription», with «25×» at the end. They
  said «25× of Max $100/mo», which read as 25 times $100. The plan's name and
  monthly price moved to the hover text.

### Removed

- The «Plans: Max, Plus» line above them. The plans are in the full view's
  table of agents.

## 0.4.82 — 2026-12-23

### Changed

- The limit windows have one short name each, «5H» and «W», wherever the
  widgets name them. Tooltips and pushes said «5 Hour» and «Weekly», the
  band's headline «5-hour limit», the Tokens section «5H window», «Week
  window» and «Weekly limit». In Russian it is «5ч» and «Нед» everywhere; the
  Tokens section had a Latin «5H» there. The CLI keeps the providers' own
  labels.

## 0.4.81 — 2026-12-23

### Changed

- The header limits have the corners of bb's own buttons beside them instead
  of fully round ends, on a computer and on a phone. The radius follows the
  theme.

## 0.4.80 — 2026-12-23

### Changed

- The band's row of bars says «Context 87% used» instead of «Ctx ~261k / 300k
  ~87%»: beside limits that show the share left, only the colour told that the
  context counts the share used. The tokens are in the tooltip and in the
  expanded band. In a narrow band the label stays «Ctx»; on a phone the items
  stand closer, and a calm band narrower than about 350 px drops «used».

## 0.4.79 — 2026-12-23

### Changed

- The header's «Numbers and bars» is two rows, one per window, in the order of
  the limits card: label, bar, percent, time to the reset. Everything stands in
  columns, the bars are of one length, and the pill is about a quarter shorter
  at the same height. The type is 12 px (was 13).

## 0.4.78 — 2026-12-23

### Changed

- The header's «Numbers and bars» shows the time to the weekly reset too, as
  it does for the 5-hour one. The labels and times are as large as the
  percents (13 px, were 11), over a thinner bar.

## 0.4.77 — 2026-12-22

### Changed

- The header's «Numbers and bars» is about a quarter shorter: the label and
  the time to the 5-hour reset stand over the bar in small type, the percent
  beside it. The bars are longer and all of one length, and the pill is as
  wide in Russian as in English.

### Removed

- The pace ticks on the header's bars. They stay on the band's.

## 0.4.76 — 2026-12-22

### Changed

- The expanded band is a little over a third as tall, with far fewer words.
  Each window is one line, as in the limits card: label, bar, percent, time to
  the reset; the pace note is the line's tooltip. The context is one line that
  opens its breakdown and the thread's limit.
- The headline names the window that runs out: «Fable runs out Sat 2:06 AM.»
  instead of «Runs out before Sunday's reset.» Another window that runs out
  says when under its line.
- Providers that are not installed or give no limits are behind one grey row,
  «No data: 3», under the names bb gives them. An expired sign-in or an error
  keeps its own amber line.
- The band's tokens are the thread's own, with their cost. Today, the month and
  the chart are in the Tokens widget on the home page.

### Removed

- The second Collapse button, the «Auto compact: off» line under the switch
  that shows it, and the «k» after the thread limit's field.

## 0.4.75 — 2026-12-22

### Changed

- The limits card under the header works from the keyboard. It takes the focus
  when it opens (it was 46 presses of Tab away), the arrow keys, Home and End
  change the host tab, Tab stays inside the card, and Escape closes it and
  returns the focus to the header limits.
- The arrow keys, Home and End also change the switches of the Tokens widget;
  each switch is one Tab stop.

### Fixed

- The refresh button keeps the focus while the limits are being polled.

## 0.4.74 — 2026-12-22

### Changed

- Buttons are easier to press. On a phone the buttons, tabs and switches of
  the limits card, the band and the Tokens widget are 36 px high instead of
  16–26 (bb's own size; the card style and auto-compact switches are 32 px),
  and each answers in an area of 44 px. With a mouse the smallest ones, 16–20
  px, are now 24 px, the auto-compact switch 20 px with a 24 px area.

## 0.4.73 — 2026-12-22

### Changed

- The limits card under the header has the fill of the header limits and the
  floating widget, close to the sidebar card's. It was a popover: plain white
  in the light theme.
- The smallest labels are 11 px instead of 9 and 10: the agent's and the
  windows' names in the floating widget, the windows' names in the card's
  tiles and the pool's «✓ new chats» badge.

### Fixed

- The chosen host tab and card style stand out in the limits card. In the
  dark theme the card under the header did not show which one was chosen. The
  switches of the Tokens widget look the same way.

## 0.4.72 — 2026-12-22

### Fixed

- The header limits' fill is opaque. On the home page, where content scrolls
  under the header, its text showed through the figures. The colour is the
  same, as on the floating widget.

## 0.4.71 — 2026-12-22

### Changed

- In the light theme the coloured text (percents, forecast notes, warnings
  and errors) is darker: green `#137333`, amber `#9a4a00`, red `#c01f1f`.
  Its contrast was 2.2–3.8:1 and is now at least 5:1 on the page and on the
  header limits' fill. Bars, the footer ring and the dark theme keep their
  colours.

## 0.4.70 — 2026-12-22

### Fixed

- Token totals and the cost at API prices missed part of a thread's use after
  Claude Code restarted its count: when the new count was already above the
  old one by the time it was read, only the difference was added. The new
  count now goes in full (UF-41). What was missed before stays missed: bb
  no longer has those events.

## 0.4.69 — 2026-12-22

### Fixed

- On a phone the end of the Tokens widget on the home page stayed dimmed
  under bb's fade above the composer. The widget now leaves room below itself
  when it is the last section there.

## 0.4.68 — 2026-12-22

### Fixed

- The hover text of a thread's cost would have said «counted since» a date
  for every thread in use for more than 32 days, also one counted in full;
  the amount was right. The thread now keeps the day its count began (UF-40).

## 0.4.67 — 2026-12-22

### Fixed

- Tokens on a model LiteLLM's price table did not list yet added nothing to
  the cost at API prices, for good: after a model's release that is up to a
  day or more of use. They now wait up to 14 days and are priced once the
  table lists the model, in the hours they were used. Threads that lost
  their whole cost this way since costs are counted get it back.
- The cost of a thread shows only when all its counted tokens have a price.

## 0.4.66 — 2026-12-22

### Added

- Limit pushes for the accounts of bb's Account Pooler, with the same
  threshold, pace and reset rules as for machines. The setting «Push for pool
  accounts» chooses the accounts the pool gives new chats (default), all, or
  none; it matters only while «Account Pooler» is on (#74).

## 0.4.65 — 2026-12-22

### Added

- The open thread's cost at API prices in the page header, beside the limits,
  on screens of 1024 px and wider; the band's token line shows it on every
  screen. An estimate up to the last finished turn, not a bill; a thread
  older than the cost count says from which day it counts. The setting
  «Thread cost in the header» turns the header figure off.
- The home Tokens widget opens with the numbers it showed last in this
  browser, and the fresh ones replace them; before, the card was empty for a
  moment and then jumped to its full height. The browser keeps sums per
  provider and plan names, no thread titles and no host names.

## 0.4.64 — 2026-12-21

### Fixed

- On a phone the heatmap no longer shifts by a few pixels between days with
  a long and a short line above it.

## 0.4.63 — 2026-12-21

### Added

- Home Tokens widget: the line above the heatmap also shows the day's tokens
  in and out and its cost at API prices. A day counted only in part shows
  no such figure. On a narrow card the line goes under the «Daily» heading.

### Fixed

- One subscription used on two machines no longer turns into two after a poll
  of one of them, which doubled the plan's price in the payback; a machine
  that switches to another account is separated at once (UF-39).
- Antigravity's grouped windows have short labels that tell them apart:
  «Gemini 5H», «Gemini W», «Claude 5H», «Claude W» instead of the first
  letter with the model tag, the same for the 5-hour and the weekly window.
  The same rule covers any other label that names a 5-hour or a weekly span.
  By RommKapp (#113).
- The band's collapsed row cuts a long label with an ellipsis instead of
  drawing it over the next window. By RommKapp (#113).

## 0.4.62 — 2026-12-21

### Added

- Home Tokens widget: three icons at the top right pick the view, remembered
  by the browser: the totals only, the totals with the payback and the
  daily heatmap, or everything. They replace «Collapse»; a widget folded
  before opens as the totals, which now show the cost in one line without
  the payback. The idea comes from AI Spend by fluencelabs.

### Changed

- The daily heatmap fills the card's width and reaches back 52 weeks
  instead of 26; a narrow card shows the weeks that fit at 10 px a day or
  more (UF-33).
- A tap on a day keeps its numbers above the heatmap after the finger lifts.

## 0.4.61 — 2026-12-20

### Added

- Account pool: the account bb's Account Pooler gives new chats is marked
  «✓ new chats» in the limits card and `given to new chats by the pool` in
  `bb usage-forecast status` (`picked` in `--json`), and with the pool as
  the first tab the band, header, ring and floating widget show that
  account instead of the freest one. Read from the pool's `status.get`
  (bb 0.52+); without it nothing is marked (UF-34, closes the second part
  of UF-22). The idea and the selection rule come from Quota Board by
  somov-byte.
- Account pool: an account the plugin has not read yet (a first poll that
  failed) shows the pool's own last readings of its windows, dated and
  without a forecast, instead of an empty row; they never enter its
  history (UF-35).
- Language «Auto», now the default: the app follows the browser's language;
  pushes and the settings form use the language a browser reported last,
  English before any. A language chosen before stays (UF-37).

### Changed

- A pool account whose read failed shows when its numbers are from next to
  the error, in the card and the CLI.

## 0.4.60 — 2026-12-20

### Changed

- The BB marketplace listing is self-published from this repository: its
  category, tags and screenshots come from `package.json` (`bbMarketplace`,
  `keywords`) at the release tag, the overview from `PLUGIN_OVERVIEW.md`.
  The home Tokens section replaces the marketplace-only cards picture among
  the six screenshots. No code change.

## 0.4.59 — 2026-12-20

### Fixed

- The cost estimate no longer stops growing once its stored ledger nears
  the 200 KB value limit: before that it now folds hours older than two days
  into days (totals stay), then drops the costs of the least recently active
  threads, and only then the oldest days, marking the periods before them as
  partial. Until now every new booking past the limit was skipped with a log
  warning.

## 0.4.58 — 2026-12-20

### Changed

- Smaller code, same behaviour: the text types are inferred from the
  English tables instead of a second, hand-written copy; the eight
  fixed-value settings share one table; the token and cost ledgers share
  their bucket helpers; one host-name helper serves the cards, the CLI and
  the pushes. 309 lines fewer in the code and tests.

### Fixed

- Three server warnings (the closed-windows check and the settings-form
  relabel) mask e-mail addresses in error text and bound its length, as the
  other logs already did.

## 0.4.57 — 2026-12-20

### Fixed

- Hosts that share an account stay one account while one host's read
  fails. A provider that answers «Provider usage could not be loaded» keeps
  its account link, so the payback line counts a shared Claude Max once
  ($100, not $200), and the limit pushes, which now group accounts the same
  way as the cards, send one push for it. Signing out drops the link.
- ChatGPT's «K12» plan is priced at $20 for the payback line.

## 0.4.56 — 2026-12-20

### Fixed

- Keep the Tokens widget within the available width on phones. The provider
  table shows the selected period, cache share and plan in narrow cards.

## 0.4.55 — 2026-12-20

### Changed

- The Tokens widget shows the cached share next to the total and groups the
  API cost estimate and provider-by-provider subscription comparisons in a
  separate panel with emphasized amounts and ratios.

## 0.4.54 — 2026-12-19

### Added

- Plan prices for the payback line: a provider that «Subscription prices»
  does not name is compared with its plan's public monthly price, read from
  the pricing pages of Claude (Pro 20, Max 100, Ultra 200), ChatGPT (Go 8,
  Plus 20, Pro 100/200/500), Google AI (Plus 4.99, Pro 19.99, Ultra 5x
  99.99, Ultra 20x 199.99) and Kimi (Plus 19, Pro 39, Max 99, Ultra 199) on
  2026-12-19; one price per account. Names that fit several prices give
  none. The line names the plan, «of Max $100/mo».

## 0.4.53 — 2026-12-19

### Added

- Subscription payback (UF-31): with the new setting «Subscription prices»
  (USD a month per provider, `claude-code=200, codex=20`), the home Tokens
  widget compares each priced provider's cost at API prices with its
  subscription for the same time, «Claude Code: $640 · 3.2× of $200/mo».
  The subscription is prorated from the later of the period's start and the
  first priced turn; under an hour of it shows nothing.

## 0.4.52 — 2026-12-19

### Added

- Limits from other plugins (UF-30): providers that plugins such as
  `kimi-usage` and `gemini-quota` publish over the `provider-usage.v1` RPC
  join the host they belong to (a shared one the primary host), with the
  same widgets, forecast, pace and pushes. bb's own provider plugins and the
  Account Pooler are skipped; a provider the host reports is never replaced.
  Sources are found within 10 minutes of install and asked for their latest
  reading without a forced refresh.

## 0.4.51 — 2026-12-19

### Added

- Cost at API prices, an estimate (UF-26): the home Tokens widget shows the
  period's cost («≈ $12 at API prices», «from …» while the period began
  before costs were counted) and each top thread its cost. A thread's growth
  is priced by the model of its latest turn (bb's turn request names it; the
  token events do not) with LiteLLM's public price table, downloaded from
  GitHub at most once a day; only the seen models' prices are stored.
  Setting «Cost at API prices», on by default; off downloads nothing.

## 0.4.50 — 2026-12-19

### Added

- Setting «Check less when idle», on by default: after 30 minutes with no
  turn in any thread the limits (and the pool) are polled at most every 10
  minutes; the next turn restores the interval (UF-29).
- The band's auto-compact switch says what happens next while it is on:
  the fill below the threshold, «compacts after this turn», a compact
  planned before the cache expires, the wait after a failed try, or an
  agent that cannot compact (UF-29).

## 0.4.49 — 2026-12-19

### Added

- A thread's host is polled 15 s after each of its turns ends, so the
  limits include that turn without waiting for the interval. Turns on one
  host within those 15 s share one poll; a host polled in the last minute,
  backing off after failures or being polled now is skipped (UF-28).

## 0.4.48 — 2026-12-19

### Added

- «Top spenders» counts over the period or over each provider's current
  limit window: a switch «All time / 5H window / Week window» under its
  heading, remembered by the browser. A window lists each thread's tokens
  since its provider's window began, without shares; threads keep their
  growth per UTC hour for 8 days for this, so a window that began before
  the upgrade is marked as partial (UF-25).
- The runs of one automation (started by bb's automations, same agent and
  title) show as one row with «×N», the runs' sum and the newest run's link.

## 0.4.47 — 2026-12-19

### Added

- Push «Claude Code: 5 Hour limit won't last»: once per window period, when
  the window's pace (the state the band colours by) says it runs out at
  least 15 minutes before its reset, with the time to the run-out and its
  lead on the reset. A pace that calms and turns again stays quiet until the
  next period. Setting «Push when a window won't last», on by default (UF-24).
- Push «Claude Code: 5 Hour limit is back»: once, when a window that ran out
  starts its new period, by its reset or a redeemed reset credit; nothing
  when the host is polled over an hour after the reset. Setting «Push when a
  limit is back», on by default (UF-24).

## 0.4.46 — 2026-12-19

### Added

- Setting «Auto-compact when»: «Idle» (default, as before) or «Before
  cache». With «Before cache» a thread at its threshold is compacted 3
  minutes before its prompt cache expires instead of as soon as it goes
  idle: a thread you return to within the cache lifetime keeps its full
  context, and one you leave is compacted while the cache is still warm. A
  new turn drops the plan; a plan that fires after the expiry skips the
  compact. The lifetime comes from bb's token usage event (Claude Code: one
  hour); Codex reports none and compacts on idle. `bb usage-forecast
  thread` prints the planned time (UF-23).

### Changed

- The marketplace overview is shorter, to leave room under its 4000
  characters.

## 0.4.45 — 2026-12-16

### Fixed

- The projects view keeps a project's thread count on one line and gives
  project names more room; in a wide font the count wrapped under itself.

## 0.4.44 — 2026-12-16

### Added

- The home Tokens widget's top list has a «Threads / Projects» switch: the
  projects view sums the period's thread tokens by bb project, with a bar,
  the share and the thread count, and links each project. Threads outside
  any project show as «No project», threads bb no longer lists as «Deleted
  threads». The browser remembers the choice. New RPC `tokenProjects`; the
  server reads bb's thread and project lists for it, kept for ten minutes
  (sooner, at most once a minute, when a counted thread is missing).

## 0.4.43 — 2026-12-16

### Changed

- An estimated top thread shows «≈» on its tokens only, not on its share.

## 0.4.42 — 2026-12-16

### Changed

- Top threads for a period that starts before the threads were counted by
  day (the upgrade to 0.4.39) are estimated instead of showing only the
  hours since: a thread's tokens from before then count in full when its
  last turn before then falls in the period. Such rows show «≈» on the
  tokens and the share, with a tooltip; the note under the list says so.
  Each thread keeps that last turn (`lastBefore`) from its first turn after
  the upgrade; a thread that turned in between counts as recent.
  `tokenThreads` rows carry `estimated`.

## 0.4.41 — 2026-12-16

### Changed

- The home Tokens widget's «Collapse» / «Expand» is an outlined button with
  a chevron, like the band's buttons, instead of muted text.

## 0.4.40 — 2026-12-16

### Added

- The home Tokens widget folds: «Collapse» at the top right leaves the period
  switch and the total, «Expand» brings the rest back. The choice is kept
  per browser (`localStorage`).
- Top threads open from five to ten with «Show 5 more». The `tokenThreads`
  RPC accepts a limit up to 20, so hidden providers leave room for ten.

## 0.4.39 — 2026-12-16

### Added

- **Tokens per percent of the weekly limit.** The home Tokens widget shows,
  per provider, how many tokens 1 % of the current weekly window took and
  what the rest is worth: «1% ≈ 25M · 61% left ≈ 1.5B». An estimate from BB
  threads only; it needs 3 % used and a window that began after the counts
  start, and is left out for a provider signed in to different accounts on
  different hosts. New RPC `tokenMarks`.
- **Top threads.** The widget lists the period's five threads with the most
  tokens, each a link to the thread, with its share of the period. Each
  thread now keeps its last 32 UTC days; the shorter periods fill up from
  the upgrade, «All» is complete at once. New RPC `tokenThreads`.
- **30-day chart in the band.** The expanded band draws the thread's
  provider's last 30 days next to the tokens line, in the provider's colour.

## 0.4.38 — 2026-12-16

### Changed

- The token view lives only on the home page, under the new-thread composer.
  The limits card has no Tokens tab again (with one host it has no tab row,
  as before 0.4.36), and the plugin's settings page no longer repeats the
  view. The «Tokens on the home page» setting is unchanged.

## 0.4.37 — 2026-12-16

### Changed

- The token views' period switch (All time, 30d, 7d, Today) has the look of
  the limits card's host tabs: plain text, the chosen period on the muted
  fill, in the card and in the home page widget alike.

## 0.4.36 — 2026-12-16

### Added

- **Tokens view.** The limits card has a last tab, «Tokens», and the home
  page gets a wide Tokens widget under the new-thread composer, also shown on
  the plugin's settings page. A period switch (All, 30d, 7d, Today), the
  total with input, output and the cached share, a 26-week heatmap of days
  coloured by the busiest provider, and one row per provider with its plan.
  A new setting, «Tokens on the home page» (on by default), removes the home
  widget with its heading.
- **Provider colours.** Brand colours for the common agents (Claude Code,
  Codex, Gemini, Antigravity, Cursor, Copilot, Qwen, Pi, Hermes; OpenCode,
  omp and Grok in bb's own icon colours), then the colour bb reports for a
  provider's icon, then a steady colour from a ten-colour fallback palette.
- RPC `tokenDays`: each provider's work, all and output tokens per day
  between given bounds.

### Changed

- The token counter keeps the output share of each thread's growth, rolls
  hours older than 40 days into UTC days instead of dropping them, and once
  counts the threads that ended before its first count into the day of
  their last turn. Input and output are shown only for periods after the
  upgrade; stored entries are read as before.
- The limits card always shows its tab row; with one host the first tab is
  «Limits».

### Fixed

- A plugin test pinned to the current date failed once its fixtures aged
  past the 40-day token retention; it now fixes the clock.

## 0.4.35 — 2026-12-14

### Changed

- Internal refactors with no change in behavior: CLI output is separate from
  command execution, provider parsing and account grouping live together, the
  translation schemas are split from the bilingual text, the composer window
  rows are split from the banner, and the ring view model has no import
  cycles. New banner, CLI, model, poller and ring tests cover the split code.

### Docs

- `PLUGIN_OVERVIEW.md`, the marketplace's long description, describes the
  account pool; shorter header-style, forecast and auto-compact paragraphs keep
  it under 4000 characters.
- Earlier releases moved to `docs/CHANGELOG-early.md`; `ARCHITECTURE.md` and
  `docs/widgets.md` describe the module layout; the release contract notes
  the marketplace's frozen v1 entry.

## 0.4.34 — 2026-12-13

### Added

- **Account Pooler accounts as a limits source** (#74). A new setting,
  «Account Pooler»: Off (default), First tab, After machines. While it is
  on, the server reads bb's built-in Account Pooler over its
  `provider-usage.v1` RPC on the limits schedule; each pool account keeps
  its own history, forecast and pace. First tab: the limits card opens on a
  Pool tab before the machines, and the band, the header, the sidebar ring
  and the floating widget show each provider's pool account with the most
  headroom (the pool does not report which account is in use). After
  machines: the Pool tab comes last and the widgets keep the machines'
  numbers. Accounts of one provider are numbered («Codex 2»). `status`
  prints an `Account pool` block and `headroom` ranks the pool accounts.
  The plugin stores no e-mail, account key or pool resource id: an account
  is kept under a short hash of its resource id.
- Tooling: `npm run check` (typecheck, Biome lint, knip, tests),
  `scripts/install-hooks.sh`, CI runs `check`.

## 0.4.33 — 2026-12-09

### Fixed

- **A host whose poll fails keeps its tab.** When every provider of a host
  answered `error` (for example its daemon could not start agents), the
  limits card skipped its stored windows and the host vanished from the tabs,
  leaving only a «hosts unavailable» line. The tab now stays with the last
  good data, the time it was measured («Host unavailable, data from …») and
  the poll error.

## 0.4.32 — 2026-12-09

### Fixed

- **The usual pace no longer counts windows that ended early.** Before
  0.4.23 a window cut short by a Codex reset credit, a reset by the provider
  or another account signed in on the host was stored as a full window. Its
  low peak pulled the usual pace («usual pace X% (N windows)») down. On its
  first load the plugin drops such stored windows once: a window the next one
  started inside, or whose reset is still ahead. A switch of accounts already
  stores nothing since 0.4.23; a test now covers it.

## 0.4.31 — 2026-12-09

### Changed

- **Language now reaches the texts bb draws.** The settings form (every
  setting's name, description and option names) was English whatever the
  Language setting said, because bb takes it only when the plugin loads. The
  server now remembers the language it last saw and defines the form in it.
  When the setting changes, or after an upgrade, the plugin reloads itself
  once, and the form shows the new language within a second or two. The
  section titles of the settings page and the thread's context card and the
  sidebar footer button's name follow from the next page load on that
  device. The CLI and the skill stay English.

## 0.4.30 — 2026-12-09

### Fixed

- **The limits card no longer jumps when its style switches.** The sidebar
  card hangs from the footer, so a style of another height moved its host
  tabs up or down; the header card hangs from the header and moved the style
  switch away from the pointer. An open card now keeps the tallest height it
  has had and only grows; the action row sits at its bottom, so the spare
  height goes above it and both the host tabs and the switch stay put. The
  card is measured afresh on its next opening; the settings preview still
  follows its content.

## 0.4.29 — 2026-12-09

### Changed

- **The limits card's style switch.** The one style button sat between the
  data's age and the refresh button, and its «1» glyph read as part of the
  age («2m 1»). It is now a two-way switch at the start of the card's last
  row: a list for rows and tiles for big numbers, the shown style marked. A
  press on the other segment switches at once as before; a press on the
  shown one does nothing. The age, refresh and settings stay on the right.

## 0.4.28 — 2026-12-09

### Added

- **A style button in the limits card.** The sidebar and header cards have
  a button next to refresh that switches them between rows and big numbers.
  The card changes at the press, before the server answers; bb's own
  settings form waits for the save, so on a slow connection the card stayed
  as it was for seconds. The button saves the «Limits card style» setting
  through the plugin's new `setCardStyle` RPC, so the settings form follows.
  A failed save brings the card back and says so («Could not save the card
  style»), where bb's form kept showing a value that was not saved. Saves
  run one at a time, so a slow first save cannot land after a later one.

## 0.4.27 — 2026-12-09

### Added

- **Codex reset credits in the band.** The expanded band over the composer
  shows the reset-credits pill of the thread's host, with its list and the
  Reset button, as the limits card does: under Codex's windows in a Codex
  thread, under Codex's line in any other thread. Reset redeems on the
  thread's host after the same inline question.

### Changed

- **The footer ring's light green is the darker text green again**
  (#16a34a instead of the header bars' #22b856). A thin arc needs more
  contrast than a filled bar: 3.3:1 on white instead of 2.6:1.

## 0.4.26 — 2026-12-09

### Changed

- **One look for every widget, after the header limits.** The widgets share
  the header pill's theme colours: its border and muted fill. The floating
  widget (panel and folded badge) now has the header's fill, made opaque
  over the page, instead of the popover's white or black. The reset-credits
  pill has the same border and a lighter version of the selected host tab's
  fill. The footer ring and the auto-compact switch use the header bars'
  green, and the switch's off state and the context bar's buffer take the
  theme's colours instead of a blue-grey.
- **Visible hovers.** The Reset, Spend and Cancel buttons, the Compact and
  ask buttons in the band and the context card, the card's refresh and
  settings buttons and the host tabs now show a hover in both themes; the
  muted hover they had was almost invisible on the dark card.

## 0.4.25 — 2026-12-09

### Changed

- **A calmer reset-credits pill.** The pill keeps its amber outline, but its
  text now uses the card's regular weight and colour instead of bold amber.

## 0.4.24 — 2026-12-09

### Changed

- **Codex reset credits look like a control.** The limits card's plain
  «Reset credits: 2» line is now an amber pill, «2 resets · until Dec 12»,
  with the soonest expiry. It opens the list of credits: what each resets
  and when it expires (up to 10 are listed). The text «Use» is now an
  outlined **Reset** button; the confirm question and its Spend and Cancel
  buttons are unchanged in meaning and now look like buttons too. In a
  narrow card the Reset button moves under the pill. `bb usage-forecast
  status --json` and `codex-reset --json` add `credits` with each credit's
  `title` and `expiresAt`.

## 0.4.23 — 2026-12-09

### What's new

- **Codex reset credits.** Codex can grant credits that reset its weekly
  and 5-hour windows at once. The limits card shows the count under Codex
  («Reset credits: 2», the tooltip names the credit and when the next one
  expires) with a Use button; it asks «Spend 1 of 2? It can't be undone.»
  before it redeems one and then shows Codex's answer. `bb usage-forecast
  status` prints the count under Codex, and `bb usage-forecast codex-reset
  [--host <id or name>] [--yes]` shows a host's credits or, with `--yes`,
  redeems one. Credits are read per host from the host's own Codex (the
  plugin now has a host part that runs `codex app-server` for a few seconds),
  at most every 15 minutes and on Refresh, only on hosts where Codex reports
  limits. Nothing is ever redeemed on its own.

### Fixes

- A window that resets early (after a redeemed credit, for example) is no
  longer stored as a finished window, so it does not skew the learned
  forecast.
- A provider without usage access now reads «no usage access» instead of
  «not signed in». bb reports the same state for a Claude Code signed in only
  with a `claude setup-token` token: Claude works, but the token cannot read
  plan limits.

## 0.4.22 — 2026-11-25

The plugin is now called **Ultimate Usage Widgets**. Its id stays
`usage-forecast`: the install command, the `bb usage-forecast` CLI, the
agent skill, the settings keys and the stored history do not change.

### What's new

- **Limits in the page header.** At the top right of every page, next to
  bb's own buttons: the 5-hour and weekly windows of the open thread's
  provider as coloured percents with the time to the 5-hour reset
  («5H 4h 41m 97%  W 61%»). Setting «Header»: Numbers (default), Numbers
  and bars, Forecast first (a window on course to run out goes first, with
  «out 14:20» or «short by 1d 6h»), All providers (each provider's worst
  window by its icon), Off. On a phone it is a dot in the worst window's
  colour and its percent. A press opens the limits card.
- **Sidebar icon.** A 26 px icon in the sidebar footer, setting «Sidebar
  icon»: Two rings (default; 5-hour outside, weekly inside) or One ring (the
  worst window, with a tick where an even pace would be now). Its colours
  now show (they were grey).
- **Floating widget.** Off by default; turn on «Floating widget». A panel at
  the right edge of the window. «Floating widget style»: Big numbers
  (default; per provider its name over the 5-hour and weekly percents in
  large type) or Lines (one line per provider, «Claude 5H 41% W 38%»). A
  press folds it into a round badge with two rings; drag it up or down. Its
  place and fold are kept per device. It hides on the plugin's own settings
  page.
- **Automatic band above the composer.** While every window lasts to its
  reset and the context is below 80% of its limit, the band is one row of
  bars. A window that runs out before its reset or hits its limit, or a
  context past 80%, opens it to the headline with the auto-compact switch
  and Compact, also on a phone.
- **Left or used, in one switch.** New setting «Percents»: every limit ring,
  bar, percent, note, tooltip and limit push shows the share **left** (the
  new default; rings and bars drain) or the share **used**. Colours follow
  the pace either way, so little left is red. Context fill, thresholds and
  the CLI always speak of the share used.
- **A cleaner limits card** (from the sidebar icon and the header): one line
  per window with bar, percent and the time to reset; the local reset time,
  the plan and the window's note are tooltips. New setting «Limits card
  style»: Rows (default) or Big numbers (each window's percent in large type
  over its label).
- **Refresh and settings in every card.** The expanded band, the sidebar card
  and the header card end with the time of the last poll, a refresh button
  and a cog that opens the settings. Buttons and icons got tooltips.
- **One set of display rules.** Every limit bar has a thin line where an even
  pace would be now. A window without a forecast (too early, unknown, or on a
  host that cannot be read) is grey; only a used-up limit is red. With no
  data the ring is dashed and the header shows «—»; stale data says when it
  was measured.
- **Settings, reorganised.** Three groups in this order: Display, Limits,
  Context. bb's form has no headings, so the first setting of each group
  names it («DISPLAY · Language»). Labels and descriptions are much shorter.
  A new section «How it looks» below the form draws the header limits, the
  sidebar icon, the band, the floating widget and the limits card live, in
  the styles you pick.
- Shorter UI texts in English and Russian.

### What changes on update without your action

- Percents show the share **left** instead of used. Set «Percents» to Used to
  keep the old view.
- The page header shows the limits. Set «Header» to Off to remove them.
- The sidebar icon shows two rings instead of one. Set «Sidebar icon» to One
  ring for the old look.
- The band stays collapsed to one row of bars while all is calm.
- The limits card no longer shows the plan, the pace ticks, token sums or the
  «Updated …» line; tokens stay in the expanded band and in `bb usage-forecast
  tokens`.
- The settings «Limits show» and «Reset shows» and the press on a percent or
  a reset time are gone. Their stored values stay and are no longer read. A
  reset reads as the time left («4d 17h»); its tooltip gives the local time.
- Settings, history, per-thread overrides and the CLI keep working as
  before. The floating widget stays off until you turn it on.

### Under the hood

- The ponytail audit's clean-up: the header and the floating widget share
  one hook for the open thread and one pair of storage helpers, the setting
  parsers share `oneOf`, and file-local helpers are no longer exported. No
  change in behaviour.

## 0.4.21 — 2026-11-16

- One host that does not answer no longer marks the whole plugin as failed:
  `bb plugin list` shows `schedule poll-limits failed` only while no
  connected host answers. A failing or paused host is written to the plugin
  log once per change and stays on that host in the band and in `status`.
- CI: GitHub Actions runs typecheck, tests and the build on every PR and on
  `main`.

[Releases through 0.4.20](docs/CHANGELOG-early.md)
