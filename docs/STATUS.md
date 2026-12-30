# Status and verification log

What was checked live, where the plugin is installed and what is still
unchecked. What each release changed is in [CHANGELOG.md](../CHANGELOG.md);
known limits are in «Limits» of the README and in [host-facts.md](host-facts.md).

## Installed

- 0.4.106 is installed on the owner's server host from the git source `^0.4.0`
  (checked 2026-12-30 with `bb plugin list`; settings kept). Update with `bb plugin update usage-forecast --yes`.
- Settings there (2026-12-23): `headerShow` icon, `floatWidget` off, `apiCost` home,
  `limitPushes` all at 90 %, `pollEvery` auto, `autoCompact` off,
  `summaryClearEnabled` on, `contextLimitTokens` and
  `codexContextLimitTokens` 300000, `subscriptionPrices` empty (the payback
  line falls back to the plans' public prices in `src/shared/plan-prices.ts`,
  see «Checked live»), `accountPool` off, `composerLimits` bars (changed 2026-12-29 21:40 UTC).
- The BB marketplace lists the plugin self-published since 0.4.60 (crawl of
  2026-12-20 17:42 UTC: `listed`, version 0.4.60, `replaces: legacy`, no
  warnings). The live catalog (`https://getbb.app/marketplace/v2/marketplace.json`)
  has the `bb.description`, the 10 `keywords` tags, the category and the six
  `bbMarketplace` screenshots (each matched to its file by hash), the range
  `>=0.3.0` and the author shown as `ponomr`. `bb plugin search` on the
  server still showed the old entry 25 minutes after the crawl. get-bb/marketplace#1153 was closed as
  superseded. Installed hosts keep their git source `^0.4.0`.

## Checked live

- 2026-12-30, 0.4.106, the installed version in a browser on the server at
  1440 px, every write from the page blocked. The header popup and the
  card by the message field close on Escape and on a press outside, and Escape
  gives the focus back to the header button; the Tokens widget shows its totals; no
  page errors. The plugin's storage before and a minute after the update: no key
  and no thread missing, no day, hour or cost gap lost. `status` and `tokens` of
  the CLI answer. Unchecked live: the loading line of the first opening of a day
  and at midnight (tests only).
- 2026-12-29, 0.4.105, the installed version in a browser on the server, every
  write from the page blocked. On the real answer no limit of the thread's
  provider is used up and there is no hint. The pool is off here, so its modes
  were seen on a changed answer only: with the pool's tab after the machines a
  new chat on the machine's sign-in, on an account with quota, on a used-up one,
  on an unknown one and in a pool without quota, with the tab first on an account
  with and without quota, at 1280 px in English and two of them at 390 px in
  Russian. Unchecked: a real Account Pooler.
- 2026-12-29, 0.4.104, the installed version in a browser on the server, every
  write from the page blocked. On the server's real data, no limit of the
  thread's provider used up: no hint in the band or in the limits card. The hint
  itself with a changed answer only, since the Codex 5-hour window had just been
  reset: on the real answer with Claude's 5-hour window set to used up it said that no
  provider has quota to spare (Codex had 67 % of its week left but was on course
  to run out); on made-up numbers two providers, old readings, the pool's account
  and an unknown reset, at 390 px in Russian and 1280 px in English. `observedAt`
  is filled for Claude Code and Codex on both hosts after the first poll. Also
  seen: the limits by the message field and as the phone's line, the thread's
  cost, a project's threads on the home page, the cache time of an idle Claude
  thread. Unchecked: the hint on a limit really used up, with a real Account Pooler,
  whether `kimi-usage` and `gemini-quota` tell when they took their numbers.
- 2026-12-29, 0.4.103, the installed version in a browser on the server, every
  write from the page blocked. On a temporary Claude Code thread: the tokens left
  to the threshold and the cache time in the band's details at 1280 and 390 px
  and in the thread context card; on a real turn the cache time went about two
  seconds after the send command started and came back with a new hour when the
  turn ended. Over RPC the cache time is there for idle Claude threads with
  auto-compact off and absent for a working one. The threshold passed (amber)
  and the planned compact were shown by changing the server's answer in the
  browser; the plan's line went on the same real turn. Also seen: the last turn's
  cost, a project's threads on the home page, the limits by the message field.
  Unchecked: a compact really planned by the server in this version, the cache
  time running out on its own, Safari and the native apps.
- 2026-12-29, 0.4.101, in a browser on the server, the build before the release,
  every write blocked: the limits by the message field as bars and rings at
  1280, 390 and 320 px, light and dark, Russian and English; model names up to
  25 characters (the tile goes, the name is not cut); the card from the tile and
  from the phone's line, closed by Escape and by a press on the shade; the
  Rings style in the sidebar card (253 × 275 px) and in the header card.
  Unchecked: Safari and the native phone app.
- 2026-12-26, 0.4.95, on the server: `claude auth status` is read through the
  host entry and `bb usage-forecast status` names the plan «Max 5×».
  Unchecked: the Mac (offline then), a Max 20× account, and the fixes of
  0.4.94 and the clean-up of 0.4.96 in a browser (tests only).
- 2026-12-25, 0.4.93, over RPC on the server: `tokenMarks` gives tokens, new
  tokens and dollars for the current weekly windows (Claude Code: 213M, 11.7M,
  $125 at 18 % used). Unchecked: the «W limit» line in a browser and on a
  phone, and the repair of a new install's cost start on a real one (this
  server's ledger did not need it).
- 2026-12-23, 0.4.92, in a browser on the server, the build before the release
  and the installed version, every write blocked: links from the token view
  open a thread and pick a project without a reload; the thread's cost in the
  header follows the open thread and is gone on the home page; the floating
  widget; the token view's switches with an arrow key and after a reload; the
  card's style switch with a slow save, three quick presses and a failed save;
  the settings page's refresh when refused. Unchecked: the native phone app
  and Safari.
- 2026-12-23, 0.4.91, in a browser on the server, on one frozen snapshot: big
  numbers in the sidebar card (253 × 284 px, 225 high before), the header card
  (350 × 283) and the floating widget (170 px wide in Russian, 156 in English),
  light and dark, and at 390 px. On the build before the release also: 100%
  with the longest resets, a window not started, labels too long for a column,
  and three providers (376 px, no scrolling at a 900 px window, one scroll at
  700). Unchecked: the native phone app.
- 2026-12-23, 0.4.90, in a browser on the server, the context at 85% and
  auto-compact on: the band is two lines at 1440, 1100, 780, 700, 600, 390,
  375 and 360 px in both languages, three below 42rem with a headline about a
  limit. The build was checked at every width, the installed version at 1440
  and 390. A long note («waits until … after the last try») is cut with its
  tooltip, and a failed Compact shows its reason. Seen on the way: letting the
  note shrink 1000 times faster than the headline still took a fraction of a
  pixel off the headline and wrapped it, so the note grows into the free room
  instead.
- 2026-12-23, 0.4.89, in a browser on the server: the four header looks at
  1024 px (two rows 170 px, one line 228, all providers 226, icon 88), a dot
  or the icon at 390 px, two rows where `numbers` or `forecast` is set, and
  five values in the settings form. The removed values were set in the page
  only, not stored on the server.
- 2026-12-23, 0.4.88: the settings move on the owner's own settings: 14 values
  kept, the five merged ones as the mapping says, the card style (big) from
  its old setting; the form has 19 fields after one reload. In a browser the
  floating widget, the header cost and the card follow the moved values. That
  reload took 30 s, against 0.1 s in the throwaway plugin; the cause was not
  looked into (bb lets calls in flight finish before a reload). Unchecked: the
  native phone app; the move with pushes or auto-compact changed was checked
  in the throwaway plugin only.
- 2026-12-22, 0.4.65 and 0.4.67, in a browser on the server: the thread's
  cost stands beside the header limits at 1440 and 1024 px (at 1024 px with
  the sidebar open the title is cut to about 100 px) and is hidden at 390 px;
  no overflow. After a switch the previous thread's cost stays for about
  0.2 s. From the second load on, the home Tokens widget shows its stored
  numbers together with the card, and the fresh ones replace them 0.3–0.9 s
  later; it still grows downwards by the top list, with nothing below it.
  The price table there was downloaded before LiteLLM listed
  `claude-opus-5-6`, so such threads had no cost; after the update to 0.4.67
  their lost growth (16 threads) waited in the ledger (KV `tokens:costs`,
  `unpriced`). It was booked after the next table download (2026-12-22
  06:08 UTC, under 0.4.68): the list is empty, the header shows the cost of a
  thread on that model, and all 18 threads with a turn since 0.4.67 have one.
  Lost for good: the growth from before 0.4.67 of 52 short threads deleted
  by then and of 2 threads older than the ledger, so totals from 2026-12-21
  are a little low. Unchecked: the cost in the band's token line (`showBand`
  is off there; tests cover it) and the native phone app.
- 2026-12-22, 0.4.66: the plugin loads and `limitNotifyPool` reads `picked`.
  Unchecked: a push for a pool account, as the `account-pool` plugin is
  disabled there; only the tests cover it.
- 2026-12-21, 0.4.64 and 0.4.63: the home Tokens widget in headless Chromium
  against the live web app: at 1440 px and 390 px (touch) the line above the
  heatmap shows a day's in, out and cost, only the sum for days before the
  output or the prices were counted, and «no data» before the first bucket;
  the grid stays in place between them, no page errors. 0.4.63 moved it by
  8 px on a phone, fixed in 0.4.64. UF-39: after a poll of Clovis alone (21 s
  after the Mac's) Claude Code kept its link on both hosts, and the payback
  counts one Max ($100). A switch to another account is covered by tests
  only; the native phone app is unchecked.
- 2026-12-21, 0.4.62: the home Tokens widget in headless Chromium against the
  live web app: at 1440 px the heatmap fills the card with 52 weeks, at
  390 px (touch) with 25; the three view icons switch and are remembered, a
  tap on a day keeps its label, no page errors. The native phone app is
  unchecked. Seen on the way: the shared Claude Max account counted twice
  ($200) before the update and once ($100) after it, because a one-host poll
  drops the account link (a task in the UF tracker).
- 2026-12-20, 0.4.59: after `bb plugin update` the plugin runs (`loaded
  version 0.4.59`, no error after it) and `status` answers. The cost
  ledger's size bound is unchecked live: the stored value is 1.7 KB, far
  below the 200 KB at which it starts cutting, and no cost was booked under
  0.4.59 before this note.
- 2026-12-20, 0.4.58 (a refactor with no intended change in behaviour): after
  `bb plugin update` the plugin runs, the log shows `loaded version 0.4.58`
  and no error after it, and `bb usage-forecast status` and `tokens` answer.
  `status` now lists Claude Code (Max) on Clovis and Sky Blue M4 as one
  account, so the link lost under 0.4.57 has returned.
- 2026-12-20, 0.4.57: after `bb plugin update` the plugin runs; the
  refreshed limits give Codex $40 («Plus + K12», two accounts) and Claude
  Code still $200. bb's `accountKey` for Claude Code is the same on Clovis
  and Sky Blue M4 (compared by hash), so it is one account, but the link was
  lost before the fix and returns only with the Mac's next successful read.
  The Mac's fresh read fails in bb itself: `bb settings usage --refresh
  --machine` answers «Provider usage could not be loaded.» for every
  provider, while the cached read answers `ok`.
- 2026-12-20, 0.4.56 (plan prices since 0.4.54): the stored limits
  (`bb usage-forecast status --json`) run through `subscriptionPrices` give
  Claude Code $200 and Codex no price. Clovis reports Codex «Plus» and
  Claude Code «Max»; Sky Blue M4 reports Claude Code «Max» in a separate
  account group and Codex «K12», which `plan-prices.ts` does not know, so
  Codex gets no plan price. The Mac's polls were failing at the time, and its
  plans come from its last stored snapshot. Follow-up: UF-32. The payback
  line as rendered is unchecked in a browser.
- 2026-12-19, 0.4.52: publisher discovery runs without errors in the log;
  bb's own `provider-*` publishers were checked to mirror `usageLimits`. No
  third-party source (`kimi-usage`, `gemini-quota`) is installed, so their
  providers in the widgets are unchecked live.
- 2026-12-19, 0.4.51: the price table downloaded on the first booked turn
  (log «price table downloaded: 5212 models», KV `prices:litellm` keeps only
  the model seen); a Codex turn on `gpt-6.2-sol` was booked into
  `tokens:costs` at about $0.25. The models in bb.db's
  `client/turn/requested` events (`claude-opus-5-5`, `claude-fable-5-2`,
  `claude-sonnet-5-5`, `claude-haiku-5-5`, `gpt-6.x-sol`/`astra`) are all in
  LiteLLM's table by name. Within the first hour Claude Code turns were
  booked too (about $3.7 over four threads, Codex about $1.2).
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

- 0.4.105: the hint about quota to spare goes by the account a new chat would
  get, also with the pool after the machines, and offers no provider when that
  is not known (UF-56). This replaces the mockup's choice below.
- 0.4.104: variant A of the mockup in UF-47 (the hint about quota to spare in
  the band and in the limits card, not in the card alone). It informs only and
  switches nothing. The mockup has it go by the machine's numbers with the pool
  after the machines.
- 0.4.103: variant A of the mockups in UF-51 (the tokens left to the
  auto-compact threshold as a line of its own under the fill, not inside the
  auto-compact line) and UF-49 (the cache estimate in one line, without the
  note that explains where it comes from).
- 0.4.102: variant A of the mockups in UF-50 (the reason under an incomplete
  sum, no ratio), UF-52 («(+$0.30)» after the thread's cost, explained on a
  press) and UF-46 (a project's threads open under its row).
- 0.4.98: on a phone the header names the window over its percent, chosen from
  a mockup (UF-53). Not taken: the name beside the percent (70 px for «W» in
  Russian), a ladder that picks between the two by the room (it has to measure
  the header and changes while one reads), and a clock and a calendar in place
  of the words (no narrower, and a clock beside a percent reads as time left).
- 0.4.91: big numbers in two columns, label and reset over the percent. The
  owner disliked the small labels under the numbers and the missing reset,
  chose «label above» from four drafts and then its airier version. Not taken:
  a bar under each percent (repeats it), a row per window (74 px taller), a
  table with the windows named once (the resets back under the numbers), all
  three Claude windows large (too tight in the sidebar's 229 px).
- 0.4.90: the band with auto-compact on fits two lines, the owner's request.
  Out: the question after switching it on past the threshold, which repeated
  Compact and the text beside the switch. On a phone a headline about a limit
  still keeps its own line, so that case is three.
- 0.4.89: five header values instead of seven, chosen from all of them on live
  numbers, calm and short. Out: «Numbers» (160-192 px against 163-177 of the
  two rows, without the weekly reset the owner wants in the header) and
  «Forecast first» (304 px when a window falls short, and words the owner had
  turned down in 0.4.79). «All providers» stays: the only look with both
  models at once.
- 0.4.88: 19 settings instead of 28, in bb's own form: eleven merged into
  five, «Sidebar icon» and «Push for pool accounts» removed, the card style
  left to the card's switch. The owner agreed to what others lose by it: one
  ring, pushes for every pool account (or for none of them alone), «won't last»
  and «is back» apart, any interval but 1, 3 and 10 minutes. Not taken: a
  settings form drawn by the plugin itself.
- 0.4.87: the header's look «Icon and 5H» (`icon`), the owner's request: only
  the model's icon and the 5-hour percent, large, on a phone too (80 px there
  against 52 for the dot, so the thread's title keeps about two letters). The
  week stands in when it will not last: on the day of the choice Codex had
  100% of its 5 hours and too little of its week, and a green 100% would have
  hidden that. Not taken: the time to the reset beside it (138 px; on a phone
  no room was left for the title).
- 0.4.86: the daily grid starts with the first week with data, at a fixed cell
  size, with the day's figures beside it. The year it was drawn for was mostly
  empty, and the figures above it took three lines on a phone. Not taken: half
  a year across the whole card, more than half of it still empty.
- 0.4.84: the header's bars come in two looks, chosen in the «Header» setting:
  the two rows of 0.4.79 (`bars`) and one line (`line`). The owner picked the
  line from the released looks of 0.4.76, 0.4.77 and 0.4.78 and the «one line»
  draft of 0.4.79, all on live numbers in the dark theme: the bar runs under
  the whole row, so nothing stands beside it as in 0.4.78. Not taken: 0.4.76
  with both resets and no ticks (312 px; at 1024 px it cut the thread's title
  to a word or two). A value of `headerShow`, not a setting of its own, to
  keep the number of settings down.
- 0.4.83: a payback line sets the cost against the subscription's part for the
  same time, «$296 vs $12 subscription 25×». «25× of Max $100/mo» read as 25
  times $100. Not taken: «subscription for 4 days ≈ $12, paid off 25 times»,
  which takes two lines per provider on a phone.
- 0.4.82: one short name per window everywhere, «5H» / «5ч» and «W» / «Нед»
  (the owner: minimal names everywhere, 5H is a clear abbreviation). Not taken:
  short names in rows and words in sentences, tooltips and pushes.
- 0.4.81: the header pill's ends are no longer fully round, the owner's choice
  from three radii shown live: bb's own button radius (`rounded-md`, 10 px in
  their theme). Not taken: 8 and 6 px, straighter than bb's buttons beside it.
- 0.4.80: the band's row says «Context 87% used». Limits show the share left
  by default and the context the share used, side by side; only the colour told
  them apart. Not taken: the context as the share left too, because the
  auto-compact threshold counts the share used.
- 0.4.79: the header's «Numbers and bars» is two rows in the card's order.
  0.4.77 and 0.4.78 had the label over the bar and the percent beside it; the
  owner found that out of proportion, as the bar shows the percent but stood
  under the label. Not taken: one line of everything over a bar (longer), a
  fill behind the text (the percent's contrast fell to 3.8), and words in place
  of the bars («▲ out 5:48») when a limit will not last. So only the colour
  says it there; the words are in the card. Both resets must always be in the
  pill.
- 0.4.76: the expanded band keeps words to the minimum (the owner's request):
  only the headline speaks, the rest is bars and figures, details open on tap.
  On a phone a calm window's exact forecast is therefore not shown: there are no
  tooltips there. The context's details stay in the band because a phone has no
  thread context card.
- 0.4.75: the header card takes the focus on every opening, by mouse and touch
  too; the browser shows a focus ring only after the keyboard. An arrow picks a
  tab at once, since a tab only shows loaded data.
- 0.4.74: controls are 36 px on a phone and 24 px with a mouse (the owner's
  choice; 44 px visible buttons would make the card too large, so the rest of
  the 44 px pressed area is invisible). Links to threads in the Tokens widget
  stay text-sized.
- 0.4.73: one fill for the header limits, the card under them and the floating
  widget (the owner asked whether the three should match). The sidebar card's
  panel is drawn by bb, so the others follow it. The card under the header no
  longer matches bb's own popovers.
- 0.4.71: darker coloured text in the light theme (#137333, #9a4a00,
  #c01f1f), chosen from two variants of the UI audit of 2026-12-22 as the one
  that passes 4.5:1 on the header pill too. Bars and the ring stay bright. The
  audit's other points are decided one by one with the owner.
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

- 0.4.102 live: the page was checked in Chromium at 390 and 1280 px in both
  languages with made-up server answers; the new server part has not run in bb.
- One account shared by two hosts as a single block (the accounts differ on
  the instance where it was checked).
- The app on a phone; the tariff multiplier (bb does not provide it yet).
- Band 0.4.2 and limit field 0.4.3 in the UI on the Mac and the phone; a model
  with a 1M window.
