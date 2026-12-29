# Ultimate Usage Widgets for BB

A [BB](https://getbb.app) plugin that shows each agent provider's usage limits
wherever you look in bb (the page header, the sidebar footer, a band above the
composer and an optional floating widget), forecasts whether each window lasts
to its reset, shows how full the current thread's context window is and can
compact a thread before it overflows.

> [!NOTE]
> Works from bb 0.49.0, tested with 0.52.0. Limits appear only for providers
> that report them to bb (Claude Code and Codex today) or to bb's usage view
> through another plugin (for example Kimi or Gemini). Until 0.4.22 the plugin
> was called Usage Forecast; its id, the `bb usage-forecast` CLI, the settings
> and the history stay the same.

## Screenshots

A thread with every widget on: the limits in the page header (Bars,
two rows), the band above the composer, the floating widget (Big numbers) at the
right edge and the two rings in the sidebar footer.

![Ultimate Usage Widgets: the header limits, the band above the composer, the floating widget and the sidebar rings](docs/screenshots/overview.png)

[See the band, cards, floating widget, token view and settings](docs/widgets.md)

## What it does

- **Band above the composer.** Its design follows the band of
  `claude-code-usage-quota-mod`. The header has a headline («On track to
  Thursday's reset.», «Tight: ~8% left by …», «Fable runs out Sat 2:06 AM.»,
  «5H limit runs out in 20m.», «Limit reached…»), an
  auto-compact switch that names the threshold it acts at and, while on,
  what comes next («rechecks after this turn», «rechecks after the next turn»,
  «auto-compact planned in 12m») or why it does not («waits until 14:20 after the last
  try», «this agent cannot compact»), and a Compact button. The collapsed
  row has a bar per limit window of the thread's provider (or of the worst
  provider) with time to reset, percent used and a marker where the pace ends
  at the reset, plus a context bar split into messages, tools and other.
  Collapsed, the band is automatic. While every window lasts to its reset
  and the context is below 80% of its limit (a tight window counts as calm),
  it is one row with the ▼ toggle: a bar per window under a short label (5H,
  W, F for Fable) and the context as «Context 64% used», with its tokens in
  the tooltip. The bars stretch to fill the line. When a window runs out
  before its reset or hits its limit, or the context passes 80%, the band
  opens to two lines: the header and the row of bars, with the switch and
  Compact in view at any width. In a band narrower than 42rem (a phone) the
  controls take the headline's place when only the context opened it, and a
  line of their own under a headline about a limit. Data from a host that cannot be read, or a
  provider error such as an expired sign-in, keeps the header too, for its
  note. In a narrow band the context's label is «Ctx» and the bars shrink,
  then the reset times and bars drop out, and last the word «used».
  Expanded, words are left to the headline. Every window of the thread's
  provider is one line, as in the limits card: label, bar, percent and time to
  the reset; its pace note («Lasts, ~8% left, resets in 3d») and the rate that
  would last are the line's tooltip. The headline names the window that runs out
  first and when; any other that runs out says so under its line. The context is
  one line («64% 191k / 300k») that opens its breakdown and the thread's limit,
  each other provider one line («Codex 5H 6% W 56%») that opens its windows. A
  last row has the past compacts («Compacts: 5»), the providers without limits
  («No data: 3»), both opening on tap, the thread's tokens with their cost at API
  prices, the age of the data, Refresh and Settings. A provider whose sign-in
  expired or whose poll failed keeps a line of its own. The expanded part
  scrolls inside about half the screen height, so the header with its collapse
  button stays in view on a phone. The expanded or collapsed state
  is kept per device. Percents are the share left or used, by the «Percents»
  setting. A reset reads as the time left («3d», «resets in 3d»); its tooltip
  gives the local time. Every limit bar has a thin line where an even
  pace would be now, next to the grey forecast tick.
- **Quota to spare elsewhere.** When the 5-hour or weekly limit of the thread's
  provider is used up, a line in the band names up to two other providers of the
  same host that have quota left («Quota to spare · Codex 58% · Grok 49%»); a
  press opens each one's tightest window, the share left and its reset. The
  limits card has the same block, also with the band off. It only informs: it
  switches nothing, and quota does not mean a model is available. It counts
  readings up to 30 minutes old by the time the source took them and leaves hidden
  providers out. With the «Account Pooler» setting on, wherever its tab stands,
  a provider the pool serves is judged by the account a new chat would get (the
  tightest, when it can be one of several), and is not offered when that is
  not known. A used-up limit of one model family («Fable») does not
  start it.
- **Forecast to the reset.** From the current pace of the window, and from
  the pace of past windows of the same kind once the server has seen enough of
  them. The current pace is the main forecast: the note, the colour, the tick
  and the headline follow it. In the first 5 % of a window the band says «Too
  early to judge» with the usual end from past windows, and does not warn.
  When the limit runs out before the reset, the note gives the local time it
  runs out, how long before the reset that is, and the rate that would last
  (per day for weekly windows, per hour for five-hour ones). The tooltip shows
  both paces and marks the main one.
- **Pace state and colour.** A window with a current pace has a state: calm
  (the projection at the reset is below 85 %), tight (85 % to 100 %), will
  not last (above 100 %), critical (it runs out within a tenth of the
  window's length from now) or used up. Calm is the normal colour, tight and
  will not last are amber, critical and used up are red; the bar, the
  percent, the note, the collapsed row and the choice of the provider shown
  follow it, and the headline speaks for the worst one. A worse state shows
  at once; a calmer one only after ten minutes of calmer polls, so the colour
  does not flicker while the text already says what the pace reads now. A
  window in its first 5 % or without a forecast has no state and stays
  grey; only a used-up limit is red. A host that cannot be read now shows its
  last values in grey, and the ring's and the header's tooltips say when they
  were measured. So does the header for a single provider whose last read
  failed, with the reason. With no limits data at all the ring is a dashed circle and
  the header shows «—».
- **Context against a working limit.** The context bar, its percent and the
  auto-compact threshold are measured against a limit in tokens, not against
  the model window. The limit follows the provider: a thread's own limit,
  else a per-provider limit (Claude Code, Codex), else the point where the
  provider compacts on its own when bb reports it, else a global limit
  (150 000 by default). A model window smaller than the limit caps it. The
  context card and `bb usage-forecast thread` name which of these applied.
  An estimated fill (Codex between turns) is shown with `~`.
- **Context and auto-compact.** On the Mac a section «Context & auto
  compact» in the thread context card shows the fill in tokens, its
  breakdown, with auto-compact on the tokens left to its threshold («24 000
  tokens to the auto-compact threshold», or how far past it the context is), the limit, the compact button, the per-thread auto-compact mode
  (as in settings / off / on with its own threshold) and the per-thread
  limit. The band's switch turns the same per-thread mode on or off at the
  thread's threshold; the threshold itself is set in the settings or, for one
  thread, in the context card. Turned on past the threshold, it compacts after
  the next turn; Compact beside it does so at once. On the phone the context panel is in the expanded band.
- **Server-side work.** Limits are polled on the server, so history and
  auto-compact work with every client closed. Besides the interval, a
  thread's host is polled 15 s after each of its turns ends, so the numbers
  include that turn; turns on one host within those 15 s share the poll, and
  a host polled in the last minute, backing off or polled right now is
  skipped.
- **Every bb host.** Each connected host (the server and, for example, a Mac
  enrolled in the same bb) is polled on its own, with its own history and
  forecast, and a slow or failing host does not hold up the others. A thread
  shows only the limits of the host it runs on. When that host is
  disconnected or its last poll failed, the band keeps its last values with
  «Host unavailable, data from …» and no forecast; when the thread's host is
  not known, the band says so instead of showing another host. `bb
  usage-forecast status` lists every host; hosts signed in to one account
  show as one entry naming all of them, and get one push, whose title names
  the hosts when there is more than one. History collected before 0.4.6
  belongs to bb's primary host.
- **Limits in the page header.** At the top right of every page, next to bb's
  own header buttons, the open thread's provider shows its 5-hour and weekly
  windows (on a page without a thread: the provider of the worst window; for a
  provider with model windows only, as Antigravity, the worst of them) in a
  small box, each percent and bar in its window's colour, with the time to its
  reset. The «Header» setting has four looks. «Bars, two rows», the default,
  puts one window under the other: label, bar, percent, reset. «Bars, one line»
  puts them side by side, label, percent and reset over the bar; it is about 60
  px wider. «Icon and 5H» shows only the provider's icon and the 5-hour percent
  in large type (a provider without a 5-hour window shows its weekly one, named:
  «W 47%»). «All
  providers» shows every provider of the host by bb's provider icon with its
  worst window's percent and reset. Pressing the box opens the same card as the
  sidebar ring. On a phone «Icon and 5H» looks the same; every other look shows
  only the worst window: its name over its percent in the window's colour
  («5H» over «97%»).
- **Refresh and settings in every card.** The expanded band, the sidebar
  card and the header card end with the time of the last poll, a button that
  polls the limits now and a button that opens the plugin's settings. The
  sidebar and header cards also start that row with a three-way style switch
  that sets rows, big numbers or rings at once, for every device;
  if the save fails, the card goes back and says so.
- **Rings in the sidebar footer.** Next to bb's own footer buttons, a 26 px
  icon: the 5-hour window outside and the weekly one inside, in seven parts
  (one per day of the week), of the provider of the worst window, each filled to its percent (left or used) and coloured
  by its pace state. To take it out of the footer: More → Customize footer →
  Remove Usage limits. The worst window is the one with the worst state (a
  window without a state counts as calm), then the higher
  percent, then the nearer reset; its tooltip names it, for example «laptop ·
  Claude Code · 5H: 92%, critical». Pressing the ring opens a compact card
  with every provider's windows, one line each: a short label, the bar, the
  percent and the reset. The window's note is the line's tooltip; only a
  window that runs out before its reset names the time under its line
  («runs out at 3:39 PM»). With more than one
  host the hosts are tabs and the card shows one host at a time, first the
  host of the ring's worst window; an account shared by several hosts is in
  each of their tabs («also laptop»). The Big numbers style shows the 5-hour
  and weekly percents in large type, in two columns, each under its label and
  the time to its reset, and any other window, such as a model's own (Fable),
  as a line below them: «Fable 57% 1d 7h». The Rings style is the same with
  each percent inside a ring, its label and reset beside it. The plan and the window's pace note
  are tooltips.
- **Limits by the message field.** Off by default; the «Limits by the message
  field» setting picks Bars or Rings. The 5-hour and weekly windows of the
  thread's own provider stand beside the model picker: two small bars with
  their percents, or two rings with the percent inside. They take only the room
  the row has free: with a long model name on a phone the bars shorten, then the
  tile goes. While the composer is folded on a phone, a thin line over it shows
  the same windows and the context's fill, with a tick where auto-compact acts;
  the line is not there while the band is on. A press opens a card with every
  window of the provider (reset and forecast), the context and the host's other
  providers. A provider without limits has no tile.
- **Floating widget.** Off by default; the «Floating widget» setting picks
  Lines or Big numbers. Lines: a small panel, about 120 px wide, at the right
  edge of the window at mid-height, one line per provider with its 5-hour and
  weekly percents in their colours («Claude 5H 41% W 38%»): in a thread its own
  provider first, as in the header. A press folds it into a 44 px round badge
  with two rings (5-hour outside, weekly inside in seven parts) and a press on the badge opens
  it again. Drag it up or down (or press ↑/↓ while it has focus); the place and
  the fold are kept per device. Big numbers: the same look as the limits
  card's, about 160 px wide: per provider its name over the 5-hour and weekly
  percents at 30 px, each under its label and the time to its reset; the fold
  and the drag are the same. The widget hides on the plugin's own settings
  page, where «How it looks» draws it.
- **Plan multiplier.** When bb reports a plan multiplier above 1 (the
  host's `plan.multiplier`), or for Claude Code when the host's own
  `claude auth status` names one (Max 5× or 20×), the tooltip of the provider name in the expanded
  band and in the limits card, the band's header while it has no forecast to
  tell, and the CLI show it after the plan name: «Claude Code · Max 5×». A
  label that already names a multiplier is left as it is. bb itself sends none
  yet (0.52.0), so the other providers show the plan name alone.
- **Codex reset credits.** Codex can grant credits that reset its weekly
  and 5-hour windows at once. When a host's Codex has any, the limits card
  shows a pill under Codex on that host's tab, «2 resets · until Dec 12»,
  with the soonest expiry. The expanded band over the composer shows the
  same pill for the thread's host: under Codex's windows in a Codex thread,
  under Codex's line otherwise. The pill opens the list of credits: what
  each resets («Full reset (Weekly + 5 hr)») and when it expires. The Reset
  button next to it asks «Spend 1 of 2? It can't be undone.» inline, and
  only Spend redeems one (Codex picks which); the card then shows
  Codex's answer («Codex limits reset. Credits left: 1.») and the new
  limits. The server reads the credits from each host's own Codex after a
  limits poll, at most every 15 minutes and on Refresh, only on hosts where
  Codex reports limits. A read starts `codex app-server` on that host for a
  few seconds through the plugin's host part. Nothing is redeemed on its own.
- **Hide providers you do not use.** The «Hidden providers» setting lists
  provider ids (`acp-opencode, codex`). A hidden provider drops out of the
  band's other providers, the sidebar ring and its card, the header, the
  floating widget, limit pushes and
  `bb usage-forecast headroom`; a thread's own provider is always shown.
  Each other provider in the expanded band has, once opened, a Hide button that
  adds it to the setting; to show it again, remove the id in the settings. Limits
  are still polled, and `bb usage-forecast status` lists every provider,
  hidden ones marked `[hidden]`.
- **Account Pooler accounts as a source.** The «Account Pooler» setting
  (off by default) reads the subscription accounts of bb's built-in Account
  Pooler plugin. Each pool account keeps its own history, forecast and pace.
  **First tab**: the limits card opens on a Pool tab before the machines,
  and the band, the header, the sidebar ring and the floating widget show,
  per provider, the account the pool gives new chats (the freest of them
  when it names several or none). **After machines**: the Pool tab comes
  last and the widgets keep the machines' own numbers. Accounts of one
  provider are numbered («Codex 1», «Codex 2»); the one the pool gives new
  chats carries «✓ new chats» (an open chat may still run on another). An
  account the plugin could not read yet shows the pool's own last readings,
  dated and without a forecast. The plugin stores no e-mail, account key or
  pool resource id. The pool is read on the same schedule as the hosts,
  through the Account Pooler's `provider-usage.v1` RPC and its `status.get`
  (bb 0.52+); Refresh asks it for fresh numbers.
- **Limits from other plugins.** Plugins such as `kimi-usage` and
  `gemini-quota` add their providers to bb's usage view over the
  `provider-usage.v1` RPC, not to the limits bb reports to plugins. The
  server finds every plugin that publishes it (bb's own provider plugins and
  the Account Pooler excepted) and, at each host's poll, adds their providers
  to that host: a resource bound to a host goes to it, a shared one to the
  primary host. They get the same widgets, forecast, pace and pushes; a
  provider the host already reports is never replaced. The sources are asked
  for their own latest reading, not a forced refresh (they refresh
  themselves); a newly installed one is found within 10 minutes. Hide one
  with «Hidden providers».
- **Push before a limit runs out.** After each poll the server checks every
  limit window. When one reaches the threshold (90 % by default) it sends one
  push through bb's `push-notifications` plugin («Claude Code: 5H limit at
  91%», «The limit resets in 2h.»), and one more when the window reaches
  100 %. A window stays quiet until it resets or drops below the threshold;
  what was sent is kept across restarts. The push carries the provider, the
  window and percents, no account data, and opens bb on tap. Without the
  `push-notifications` plugin, or with no device registered, the plugin only
  logs that the push was not delivered.
- **Push when a window won't last** («Push notifications» on All, the
  default). Earlier than the threshold, once per window period: when the
  window's pace says it runs out
  at least 15 minutes before its reset («Claude Code: 5H limit won't
  last», «At this pace it runs out in 1h, 1h before its reset.»). It follows
  the pace state the band colours by, so a pace that calms and turns again in
  the same period stays quiet.
- **Push when a limit is back** (also with All). Once, when a window that ran
  out starts its new period, by its reset or a redeemed Codex credit
  («Claude Code: 5H limit is back»). A host polled over an hour after the
  reset sends nothing.
- **Pushes for pool accounts.** With the «Account Pooler» setting on, its
  accounts get the same pushes, each on its own, named by number («Codex 2
  (pool): 5H limit at 91%»): the ones the pool gives new chats, which is
  known from bb 0.52 on. An account it pushed about is followed until that
  limit is back, also after the pool
  moved on to another one. A machine signed in to a pooled account is a
  separate source, so the same limit can then push twice.
- **Token totals.** The server counts the tokens of every BB thread from
  bb's own token-usage events: per thread, and per provider for the local day
  and month. The expanded band's last row has the thread's own total with its
  cost at API prices, «Thread: 86k · ≈ $4.27 (+$0.30)»; its tooltip adds the sums of
  the thread's provider for today and the month across all its BB threads. The
  main number leaves cache reads out (they dominate long threads); the number
  in brackets, in the tooltip, is the provider's `totalTokens`. Only BB threads are counted: use of the same account outside
  BB is not, and Hermes ACP agents write no token events. After the first
  start the server walks every thread once (archived and hidden included)
  and from then on counts each thread when it goes idle.
- **Tokens view.** A widget on the home page under the new-thread composer
  shows the tokens of BB threads in the style of a spend card:
  a period switch (All, 30d, 7d, Today), the total with input, output and the
  cached share, a heatmap of the days coloured by the busiest provider, and a
  table per provider with its plan. The heatmap starts with the first week
  with data and shows as many of the last weeks as fit: 29 in a card on a
  computer, 12 on a 440 px phone, at most 52. Months are named above it, and
  the pointed day's tokens, cost, input and output stand beside it. Each
  provider has a fixed colour: brand colours for the common agents (Claude
  Code, Codex, Gemini, Cursor, Copilot, Qwen and others), bb's own icon colour
  where it has one, and a steady colour from a fallback palette for the rest.
  Hours older than 40 days roll into daily sums, so «All» reaches back to the
  first count; threads that ended before it are counted once into the day
  of their last turn. Input and output are shown only for periods that
  start after the upgrade to 0.4.36, since older events were counted
  without the output share. Below the table, «W limit» gives per
  provider what 1 % of the current weekly window took and what the rest is
  worth, at API prices, then in new tokens (without cache reads): «1% ≈ $6.94
  · 82% left ≈ $569 · 1% ≈ 650k new tokens». Both are the window's sums so far
  divided by its used share. Without the dollars (cost setting off now or
  for a part of the window, costs counted only from later than its start, or a model without a known
  price) the line has the new tokens alone. Below 10 % used it is marked
  «rough»: the limit comes in whole percents. It is an estimate: it counts BB threads
  only, needs at least 3 % used and a window that began after the counts
  start, and is left out for a provider signed in to different accounts on
  different hosts (tokens are summed per provider, not per account). «Top
  spenders» lists the period's five threads with the most tokens, each a link
  to the thread, with its share of the period; «Show 5 more» opens it to ten.
  Its «Threads / Projects» switch (remembered by the browser) sums the same
  thread counts by bb project instead: a bar, the tokens, the share and the
  number of threads. A project's name opens bb's project link, which shows
  the home page with that project picked for a new thread. The arrow at the end
  of a row opens the project's threads under it: five, then up to 200 on «7
  more · 3.5M», each with its tokens and share and a link to the thread; one
  project is open at a time. Threads outside any
  project show as «No project», threads missing from bb's list as «Threads not
  in BB's list». The counter keeps threads active in the last 40 days, so «All»
  for projects misses older idle threads. Threads are counted by day
  from the upgrade to 0.4.39. Until a period lies wholly after that, the
  list estimates: a thread counts in full if its last turn before then falls
  in the period, its tokens marked «≈» (an overestimate for long threads that started
  earlier). «All» is exact. A second switch under the heading counts the
  list over the period or over each provider's current limit window, «5H»
  or «W» (remembered by the browser): each thread's tokens
  since its provider's window began, without shares. Threads are counted by
  hour from the upgrade to 0.4.48, so a window that began earlier marks the
  note under the list. The runs of one automation (bb's automations, same
  agent and title) show as one row with «×N», the newest run's link and the
  runs' sum, among the leading 60 threads. There is no breakdown by model:
  bb's token-usage events name no model. Under the total, «≈ $12 at API
  prices» estimates what the period's tokens would cost at the providers'
  public API prices, and each top thread shows its own; it is not a bill (a
  subscription costs what it costs). Prices come from LiteLLM's public price
  table, downloaded from GitHub at most once a day; «Cost at API prices» on
  Off turns the download and the line off. The estimate prices each
  thread's growth at the model of its latest turn, cache writes at the input
  price, and counts only from the upgrade to 0.4.51 («from <day>» until the
  period lies wholly after it). Tokens on a model missing from the table add
  nothing until the table lists it; they wait for that up to 14 days.
  When tokens of the period are missing from the sum, it reads «part of the
  spending at API prices», and a line per provider names the reason: no price
  yet, a cost that was not recorded, or tokens from before costs were counted.
  Before the upgrade to 0.4.102 a missing cost left no mark, so an older
  period reads as a part too. A provider with such a line gets no payback
  ratio below.
  With «Subscription prices» set (USD a month per provider, for example
  `claude-code=200, codex=20`), a line per priced provider compares that cost
  with the subscription for the same time: «Claude Code $296 vs $12
  subscription 25×» for 4 days of a $100 plan. The subscription is prorated
  from the later of the period's start and the first priced turn; above 1× it
  pays off. A provider the setting does not name is compared with its plan's
  public monthly price when bb's plan name tells it (one per account, hosts
  that share an account count once), read from the providers' pricing pages on
  2026-12-19:

  | Provider | Plans (USD a month) |
  | --- | --- |
  | Claude ([pricing](https://claude.com/pricing)) | Pro 20, Max 100 (Max 20× 200), Ultra 200 |
  | ChatGPT / Codex ([pricing](https://chatgpt.com/pricing)) | Go 8, Plus 20, K12 20 (the education plan, not on the page), Pro 100 / 200 / 500 (only when the plan name has the number) |
  | Google AI ([plans](https://gemini.google/subscriptions/)) | AI Plus 4.99, AI Pro 19.99, AI Ultra 5x 99.99, AI Ultra 20x 199.99 |
  | Kimi ([pricing](https://www.kimi.com/membership/pricing)) | Plus 19, Pro 39, Max 99, Ultra 199 (also the older Moderato, Allegretto, Allegro, Vivace) |

  Monthly billing; yearly plans cost less, team seats are not covered. A name
  that fits several prices («Pro» at ChatGPT, «Ultra» at Google) gives none;
  set it in the setting. The line's hover text has the days compared and the
  monthly price, «$12 of Max $100/mo». Three icons at the top right pick the
  view, remembered by the browser: the totals only, the totals with the
  payback and the heatmap, or everything. On a page load the widget shows its
  last numbers from this browser until the fresh ones arrive. The setting
  «Tokens on the home page» turns the home widget off.
- **Thread cost.** The page header (1024 px and wider) and the band's token
  line show what the open thread would have cost at API prices, up to its last
  finished turn: an estimate, not a bill. A thread with tokens on a model
  that has no price yet shows none. A thread started before costs were
  counted names the day it counts from in the hover text. «(+$0.30)» after the
  total is what the last finished turn added to it; a press explains it. It
  shows only when it is proven (see Limits). «Cost at API prices»
  on Home page leaves the header figure out.
- **Live context.** The server listens to the thread's context events
  (usage updated, compacted, cleared) and refreshes the open band at once;
  a poll every 30 s while the agent answers is only a backstop.

## Install

From the BB Community marketplace:

```sh
bb plugin install usage-forecast
```

From this repository, tracking compatible releases (`bb plugin update` picks
them up):

```sh
bb plugin install git:https://github.com/ponomr/bb-plugin-usage-forecast.git@^0.4.0
```

From a checkout, on the machine that runs the bb server:

```sh
git clone https://github.com/ponomr/bb-plugin-usage-forecast.git
cd bb-plugin-usage-forecast
npm ci && npm run build
bb plugin install "$PWD" --yes
bb plugin list   # usage-forecast … running
```

Update: `git pull && npm ci && npm run build && bb plugin install "$PWD" --yes`.

## Settings

Settings → Plugins → Ultimate Usage Widgets, or `bb plugin config usage-forecast`.

bb has no groups or headings in the settings form, so the settings keep
their order and the first one of each group carries its name: DISPLAY,
TOKENS, LIMITS, CONTEXT. Below the form, «How it looks» draws the header limits,
the sidebar icon, the band, the limits by the message field, the floating
widget and the limits card live, in the styles chosen above. The limits card's
own style (rows, big numbers or rings)
is chosen in the card. Settings from before 0.4.88 move to the merged ones
on the first load (see the [changelog](CHANGELOG.md)).

| Setting | Default | Range | Meaning |
| --- | --- | --- | --- |
| DISPLAY · Language | Auto | Auto, English, Русский | Language of the plugin UI. Auto: Russian in a browser set to Russian, else English; pushes and the settings form use the language a browser reported last (English before any) |
| Percents | Left | Left, Used | What every limit indicator shows: the share of the window left (rings and bars drain) or the share used. Percents, notes, tooltips and limit pushes follow it; the colours do not, so little left is red. Context fill, thresholds and the CLI always speak of the share used |
| Header | Bars, two rows | Bars, two rows; Bars, one line; Icon and 5H; All providers; Off | The limits at the top right of the page. Bars, two rows: each window is a row of label, bar, percent and the time to its reset. Bars, one line: both windows side by side, label, percent and reset over a bar. Icon and 5H: the provider's icon and the 5-hour percent in large type (the weekly one, named, without a 5-hour window). All providers: each provider's worst window by its icon. On a phone Icon and 5H stays as it is and every other look but Off is the worst window's name over its percent. Off removes them |
| Band above the composer | on | on (Auto), off | The limits and context band above the message field. On: one row of bars while all is calm; the headline, the switch and Compact appear when a window runs out or hits its limit, or the context passes 80%. Off: the band and its Compact button are gone; the context card, the sidebar ring, pushes and auto-compact work as before |
| Limits by the message field | Off | Bars, Rings, Off | The 5-hour and weekly percents of the thread's provider beside the model picker, as bars or rings; a press opens the details. On a phone also a thin line over the folded message field, with the context, unless the band is on |
| Floating widget | Off | Off, Lines, Big numbers | A panel at the right edge of the window. Lines: one line per provider with its 5-hour and weekly percents. Big numbers: per provider its name over the two percents in large type, each under its label and the time to its reset. A press folds it into a round badge with two rings; drag it up or down. The place and the fold are kept per device |
| TOKENS · Tokens on the home page | on | on, off | The wide Tokens widget under the new-thread composer. Off removes the section with its heading |
| Cost at API prices | Home and header | Off, Home page, Home and header | An estimate of threads' cost at the models' API prices, from LiteLLM's public price table downloaded from GitHub at most once a day. Home page: in the Tokens widget and the band's token line. Home and header: also the open thread's cost in the page header, on a wide screen. Off: no download and no costs |
| Subscription prices | empty | `id=USD`, comma-separated | Monthly price per provider for the payback line under the cost, e.g. `claude-code=200, codex=20`; ids as in `bb usage-forecast status`. A provider not named here is compared with its plan's public price where known (see Tokens view) |
| LIMITS · Push notifications | All | Off, Running short, All | Push through the `push-notifications` plugin. Running short: when a limit window reaches the threshold below, and again when it runs out. All: also an earlier push, once per window, when at the current pace the limit runs out at least 15 minutes before its reset, and one when a window that ran out resets or a reset credit clears it |
| Push threshold, % used | 90 | 50–100 | Share of a limit window used that sends the push, in either percent mode |
| Check the limits | Auto | Auto, Every minute, Every 3 min, Every 10 min | How often the server asks bb for limits. Auto: every 3 minutes, and every 10 after 30 minutes with no turn in any thread; the next turn restores it. Take a fixed interval when you spend the same limits outside bb, so pushes stay timely |
| Hidden providers | empty | provider ids, separated by commas or spaces | Providers left out of the band's other providers, the sidebar ring and card, the header, the floating widget, limit pushes and `headroom`; a thread's own provider stays. Case does not matter; an unknown id is ignored. `bb usage-forecast status` prints the ids |
| Account Pooler | Off | Off, First tab, After machines | Limits of the accounts in bb's Account Pooler. First tab: the card opens on the Pool tab and the band, header, ring and floating widget show per provider the account the pool gives new chats, else the freest one. After machines: the Pool tab comes after the machines' tabs. Needs the built-in `account-pool` plugin |
| CONTEXT · Limit, tokens | 150 000 | 10 000–2 000 000 | The global working limit: used when neither a provider limit nor the provider's own compaction point applies; a smaller model window caps it |
| Claude Code context limit | 0 (auto) | 0, 10 000–2 000 000 | Working limit for Claude Code threads; auto uses the point where Claude Code compacts on its own, as bb reports it |
| Codex context limit | 0 (auto) | 0, 10 000–2 000 000 | Working limit for Codex threads; bb reports no compaction point for Codex, so auto uses the global limit. Set it to your `model_auto_compact_token_limit` to measure against where Codex compacts |
| Auto-compact | Off | Off, At once, Before cache | Compact an idle thread with its context at or above the threshold. At once: as soon as the thread stops. Before cache: a few minutes before the prompt cache expires, so a thread you return to within the cache lifetime keeps its full context |
| Auto-compact at, % | 80 | 50–95 | Fill of the context limit that triggers it |
| Summary and clear | off | — | For a provider without compaction (custom ACP agents such as Hermes), Compact and auto-compact ask the agent for a summary, clear the context and send the summary back |

Language switches everything the plugin shows: the header limits and their
card, the sidebar card and ring tooltip, the band, the floating widget, the
context section, the settings page and limit pushes. bb takes a few texts only
when the plugin loads, so they follow the setting in their own way:

- the settings form (every setting's name, description and option names):
  the plugin reloads itself after the change, and the form shows the new
  language within a second or two. Since 0.4.31.
- the titles of the «Status» and «How it looks» sections, the «Context & auto
  compact» section title in the thread's context card and «Usage limits», the
  sidebar footer button: from the next page load on that device. The first
  load on a new device follows the browser's language.

The CLI output and the skill stay English: they are written for agents.

While a Claude Code thread is idle, the open context details show roughly how
long its prompt cache lives («Claude cache · ≈ 10 min left»), with auto-compact
off too. The time is an estimate: bb reports the lifetime with the last turn's
token usage, and the cache may have been written earlier. Sending a message
hides it until the turn ends; without a reported lifetime there is no line. A
planned compact has its own line above it.

Auto-compact rules:

- It runs only between turns, on `thread.idle`.
- «Auto-compact: Before cache» plans the compact for 3 minutes before
  the thread's prompt cache expires instead of running it on idle. The cache
  lifetime comes from the thread's last token usage event: Claude Code
  can report five minutes or one hour. A new turn drops the plan; a plan that
  fires after the expiry (the machine slept) skips the compact, which would
  re-read the whole context uncached. Codex reports no cache lifetime and compacts on idle as
  before. Plans live in the server's memory: a plugin reload drops them, and
  the thread's next idle plans again.
- With the limit at the provider's own compaction point, every threshold
  (at most 95 %) lands below that point. When a thread or provider limit lies
  above the point where the provider compacts on its own, the plugin acts
  2 % of the window below that point (for Claude Code with a 200 000 window,
  which compacts at 167 000, a 200 000 limit acts at 81 % = 162 000 tokens).
  Codex reports no such point, so for Codex keep its limit at or below its
  `model_auto_compact_token_limit`.
- Large windows: with the provider limit on auto, the limit for Claude Code
  is the point where it compacts on its own, near the end of the window
  (167 000 of 200 000). With a much larger window (for example 1M tokens),
  that point, and every threshold below it, comes very late. To compact
  earlier, set the Claude Code or Codex context limit to the size you want to
  work with (for example 200 000); the threshold is then a percent of it.
- After a compact, or a failed attempt, a thread waits 10 minutes before the
  next one.
- A provider whose compact fails as unsupported (custom ACP agents such as
  Hermes) is skipped for 24 hours. With «Summary and clear» on, Compact and auto-compact do this instead: ask the agent
  for a summary that starts with `[context-summary]` (no tools, no file
  changes), wait for that turn (at most 10 minutes), check the answer is a
  summary, clear the thread's context (bb keeps the history visible) and send
  the summary back as the next message. Nothing is cleared without a summary,
  and a turn the user starts meanwhile cancels the run. The log marks such an
  entry «summary and clear». Clearing keeps less than a provider's own
  compact: only what the summary says.
- A per-thread override («Thread auto compact» in the context block, or the
  band's switch) wins over
  the global setting in both directions. The per-thread limit («Thread
  limit» in the context block, or `--limit` in the CLI) wins over the
  provider and global limits for that thread.

## CLI

```sh
bb usage-forecast status [--refresh] [--json]
bb usage-forecast headroom [--refresh] [--json] [--host <id or name> | --thread <threadId>]
bb usage-forecast thread <threadId> [--json]
bb usage-forecast compact <threadId>
bb usage-forecast override <threadId> inherit|off|on [--threshold 50-95] [--limit <tokens>|0]
bb usage-forecast tokens [--json]
bb usage-forecast codex-reset [--host <id or name>] [--yes] [--json]
```

`status` puts the state after the percent, for example
`Weekly limit: 60% [will not last], resets in 3d 0h, …` (`calm`, `tight`,
`will not last`, `critical`, `used up`; no bracket without a state).
In `status --json` every window also has a `verdict`, computed at the moment
of the call: `state` (the pace state, `early` or `unknown`), `lasts`,
`runsOutAt`, `projectedPercent`, `paceDeviationPercent` (used percent minus
an even spend so far) and `resetsInMs`. Every provider has `planMultiplier`
(a number above 1, or `null`) and `hidden` (from the «Hidden providers»
setting); the text marks a hidden provider `[hidden]` after its status.
With the «Account Pooler» setting on, `status` prints an `Account pool`
block before or after the machines, per the setting, with each account as
`codex 2 (Plus): ok`, the account the pool gives new chats marked
`given to new chats by the pool`; `--json` has it in `pool` (`position`,
`polledAt`, `pollError`, `accounts` with `number`, `count`, `picked`
(absent when the pool does not say), `hidden` and window verdicts), `null`
while the setting is off.

`headroom` ranks provider accounts from the most headroom to the tightest by
their tightest window, for agents choosing where to send a job:

```text
Headroom, polled 2026-11-16 00:09 UTC (1m ago)
  1. codex (Plus): headroom – Weekly limit 57%, on pace for 69% at reset in 1d 6h
  2. claude-code (Max): tight – Current session 62%, on pace for 95% at reset in 1h 40m
  3. acp-x: unknown – not installed
```

Verdicts: `headroom` (every window calm), `tight`, `short`, `critical`,
`hit` (with when it is available again), `unknown`. `--host` or `--thread`
keeps one host's accounts; data older than 30 minutes is marked stale, for
the whole report or for one account (`measured 2d 3h ago`). Hidden providers
are left out of the ranking and listed in a last line `hidden: <ids>`
(`hidden` in JSON); with `--thread` the thread's own provider stays in.
With the «Account Pooler» setting on, every pool account is ranked too
(`codex 2 in the account pool (Plus): headroom – …`; in JSON `pool:
{number, count}`, `null` for a machine's account); `--host` and `--thread`
leave the pool out.

`tokens` prints each provider's sums for the server's day and month, without
cache reads and, in brackets, with them, then the ten most recently counted
threads:

```text
Tokens in BB threads without cache reads (with them in brackets); day and month in UTC.
  claude-code: today 310k (2.5M), month 4.2M (31M)
  codex: today 5k (9k), month 7k (12k)
Recent threads:
  thr_a claude-code 86k
```

Until the first collection has read every thread it adds a line with its
progress. `--json` gives the same numbers in full.

`status` adds a line under Codex with its reset credits
(`reset credits: 2, the next expires 2026-12-12 22:54 UTC (Full reset
(Weekly + 5 hr))`, or `reset credits: none`); `status --json` has them as
`resetCredits`. `codex-reset` shows one host's credits; with `--yes` it
redeems one and prints Codex's answer (`Codex limits reset on Server.
Credits left: 1.`); `--json` gives the outcome as Codex names it (`reset`,
`nothingToReset`, `noCredit`, `alreadyRedeemed`). Without `--host` it acts on the only host with
Codex and asks for `--host` when there are several.

Agents in bb threads get the same reference from
[skills/usage-forecast/SKILL.md](skills/usage-forecast/SKILL.md).

## Where the numbers come from

Only from BB itself (`bb.sdk.system.usageLimits` and `bb.sdk.threads.context`).
The plugin never calls a provider API and never reads provider credentials.
The one exception is Codex's reset credits, which bb does not report: the
plugin's host part asks the host's own `codex app-server` for them (the
same local program bb runs Codex threads with), and Codex uses its own
sign-in. The account id in that answer is dropped at once. Limits of
other plugins (Kimi, Gemini…) are read over their `provider-usage.v1` RPC;
those plugins collect them.
Account e-mail and account keys are dropped before anything is stored, and
e-mail addresses in error texts are masked.

## Limits

- Providers that bb does not report limits for (ACP agents, Cursor when it is
  not installed) are shown by status only.
- Summary and clear sends two messages into the thread on the user's behalf
  (the request and the summary), and both turns use the provider's limits.
- The learned forecast appears after the server has seen a window close
  (five hours for a session window, a week for a weekly one) and uses the last
  eight. The current-pace forecast waits until 5 % of the window has passed.
- A window that ends before its reset time (a Codex reset credit, a reset by
  the provider, another account signed in on the host) is not counted. The
  history belongs to the host, so accounts used one after another on one host
  share it.
- A window without a known length (a label bb has not used before, no `kind`)
  has no forecast.
- Codex reports no context breakdown, only the total.
- Compacting an almost empty thread can make it larger; the log shows both
  numbers as they are.
- Poll back-off: 5 minutes after one failed poll, 15 after two in a row,
  counted per host. The `poll-limits` row of `bb plugin list` shows an error
  only while no connected host answers; one host's error is on that host in
  the band, in `status` and in the plugin log. A poll fails only when bb's call fails, the host does not answer
  within 30 s, or every provider reports an error; one provider's error stays
  on its own row.
- Two hosts count as one account for a provider only when bb reports the same
  account for both in one poll; the account itself is compared in memory and
  never stored.
- When a provider answers that it cannot compact, the plugin stops trying it
  for 24 hours; a successful manual compact lifts the mark earlier.
- Token totals are approximate. bb keeps only a thread's newest token-usage
  event, so the first collection books each thread's last known total in the
  hour of its last turn: the day and month of the first collection also hold
  what a long-running thread spent before them. For Claude Code that total
  covers only the provider's latest runtime run of the thread (it restarts
  its count with each run), so a thread's own total is a lower bound. From then on each idle
  thread adds what it grew, and a new run counts in full. Only a new run that
  passed the remembered count over several turns the plugin did not see is
  still counted for the excess alone.
  Hourly sums and threads are kept for 40 days, under 200 KB each.
- While the «Account Pooler» setting is off, the plugin does not read the pool:
  the hint about quota to spare goes by the machine's own sign-in, also when bb
  gives new chats a pool account. With the setting on, it offers no provider
  whose new chats can go to an API key or a held account, or go to a parent
  server's pool: their limits are not known here. With the pool's switch
  threshold changed from its default of 98 %, a new chat can get another account
  than the one the hint counts.
- Whether the thread's own limit is used up goes by the numbers the widgets
  show. With the pool «After machines» that is the machine's sign-in, also when
  the chat runs on a pool account.
- The hint leaves out limits from other plugins (Kimi, Gemini…) that do not say
  when they took their numbers. The card by the message field does not have it.
- The last turn's cost needs proof from bb's turn events that the thread grew
  by exactly one finished turn on one model and that every turn before it was
  proven too. So there is none in a thread that began before 0.4.102, in a
  fork, for providers other than Claude Code and Codex, or while a turn runs.
  After the plugin restarts it returns with the thread's next turn. One turn
  that cannot be proven (interrupted, failed, started without a message of
  yours, with a Codex subagent inside, two turns read at once) ends it for that
  thread for good: the total goes on without the addition. So does a compaction
  of the context, by hand, by auto-compact or by Claude Code in the middle of a
  turn: bb does not report the request that writes the summary, so the total no
  longer holds everything the thread spent. A Claude Code
  subagent's tokens are priced at the turn's model, in the total as well.

## Built-in provider usage

BB ships its own provider-usage plugin (`bb--provider-usage`). This plugin
does not touch it, and both can run side by side: they read the same bb data.
If two limit displays are too much, disable the built-in one in Settings →
Plugins.

## Turning it off

`bb plugin disable usage-forecast` removes the banner and stops polling and
auto-compact. Threads and providers stay unchanged, and the stored history is
kept for when the plugin is enabled again.

To hide only the band above the composer, switch off «Band
above the composer» in the plugin settings.

To hide only the header limits, set «Header» to Off.

The limits by the message field show only while that setting is Bars or Rings
(off by default).

The floating widget shows only while «Floating widget» is on (off by default).

To hide only the ring, open More in the sidebar footer → Customize footer →
«Remove Usage limits from footer»; it moves into the More menu. bb has no
plugin setting for this: a footer item cannot follow a setting.

## Development

See [AGENTS.md](AGENTS.md) for the commands and the release contract, and
[docs/host-facts.md](docs/host-facts.md) for observed bb behaviour.

## License

MIT. The forecast and the design of the band are adapted from
[`claude-code-usage-quota-mod`](https://github.com/anantraghunath/claude-code-usage-quota-mod)
by Anant Raghunath (MIT); no code of the mod is copied. See [NOTICE](NOTICE).
