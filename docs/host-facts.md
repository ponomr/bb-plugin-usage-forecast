# Host facts

Observed on bb 0.49.0 with SDK 0.6.132 and checked 2026-11-08, unless a section or item
names another version or date.

Rechecked on bb 0.52.0 on 2026-12-22 (a throwaway plugin, test threads and headless
Chrome); «0.52» below means that check. Not rechecked then: the `setup-token` sign-in,
an offline host, the real Mac and phone apps, summary and clear on ACP, Codex reset
credits and the Account Pooler.

Usage limits:

- `claude-code` and `codex` answer `ok`; a provider that is not installed
  (for example `acp-cursor`) answers `not_installed`. On 0.52 `acp-opencode`,
  `acp-grok` and `acp-antigravity` have `maintenance.usage: true` and are in the
  response; custom ACP agents and `acp-hermes-agent` have `false` and are absent.
- Windows seen, with the host's undocumented `kind`:

  | providerId | label | kind | duration |
  | --- | --- | --- | --- |
  | claude-code | Current session | five-hour | 5 h |
  | claude-code | Weekly limit | weekly | 7 d |
  | claude-code | Fable | weekly (`model: "fable"`) | 7 d |
  | codex | Current session | five-hour | 5 h |
  | codex | Weekly limit | weekly | 7 d |

- `unauthenticated` comes from bb's Claude Code probe when the account is
  not signed in or the SDK reports `rate_limits_available: false`. A Claude
  Code signed in only by `CLAUDE_CODE_OAUTH_TOKEN` (`claude setup-token`)
  gets it: that token lacks the `user:profile` scope (the profile endpoint
  answered 403 «scope requirement any_of(user:profile, user:office)»,
  checked 2026-11-26). The plugin shows it as «no usage access».
- Every window has `resetsAt` (ISO) and an integer `usedPercent`; none had
  `cost`. The response also carries undocumented `plan: {id, multiplier}` and
  `accountKey`.
- `plan` (checked 2026-11-16 with a throwaway plugin, `refresh: true`, one
  connected host): `claude-code` `planLabel: "Max"` with `plan: {id: "max",
  multiplier: null}`, `codex` `planLabel: "Plus"` with `{id: "plus",
  multiplier: null}`; an `unauthenticated` provider (`acp-opencode`) has no
  `plan`. No provider sent a non-null multiplier, so its type when present is
  unseen; `planLabel` carried no multiplier. The plugin reads only a finite
  number above 1. Still null on bb 0.52.0 (2026-12-26).
- `claude auth status` (checked 2026-12-26, Claude Code 2.1.358 on the
  server) prints JSON with `planTier: "max_5x"` and `subscriptionType: "max"`
  in about 0.25 s, next to `email`, `orgId` and `orgName`, which the plugin
  drops on the host. `claude auth --help` begins with `Usage: claude auth`;
  a Claude Code without that line is not asked. The tiers of other plans and
  the Mac are unchecked.

Hosts (checked 2026-11-16 from the bb CLI on the server, a two-host install):

- `usageLimits` without `hostId` answers for one host only. Since 0.4.6 the
  plugin polls each host of `hosts.list` with `status: connected` and
  `lifecycle.phase: active` by `hostId`; data stored before belongs to the
  host in `system.config().primaryHostId` (`bb settings show` shows it), kept
  as `legacyOwner` in `limits:hosts`.
- A Mac that was offline listed as `status: disconnected` with
  `lifecycle.phase: active`. Usage for it (`bb settings usage --machine`)
  did not fail: every provider answered `status: error`, «Provider usage
  could not be loaded.». The plugin therefore does not poll disconnected
  hosts.
- A thread's host: `threads.get` has `environmentId`, the environment
  (`environments.get`) has `hostId` (`bb thread show`, `bb environment show`).

Schedules and lifecycle:

- `bb.background.schedule` with a name already registered in this load throws
  `schedule "<name>" is already registered`; the first registration stays.
  Back-off therefore skips ticks inside one schedule, and a new interval
  applies after `bb plugin reload`.
- A tick fires about 10 s after the minute (8 s on 0.52). A throwing tick
  shows as `running (schedule <name> failed: …)` in `bb plugin list`, with
  `last: error (…)` on the schedule row.
- Thread plugin metadata (`threads.updatePluginMetadata({threadId, set,
  remove})`) survives `bb plugin reload`. An unknown field such as `metadata`
  answers ok with `{}` and writes nothing (0.52).
- A server-side settings write (`settingsHandle.experimental_set`, checked
  2026-11-16 with a throwaway plugin) fires `onChange` and then the realtime
  event `system:changed` with `changes: ["plugins-changed"]` within a few ms
  (0.52: 7 ms and 25 ms).
  In the bb 0.49.0 web client that event invalidates the `plugin-settings`
  query behind `useSettings()` (read in the bundle, not watched in a browser:
  the headless browser could not start on the server), so open pages follow
  without a reload.
- `settings.define` may be called again in the same load with other keys; the
  form then lists both sets, and bb has no hidden settings. Values of keys a
  plugin no longer defines stay in bb's `plugin_settings` and come back with
  the definition, also as another type (a `select` read as a `string`).
  Checked 2026-12-23 on bb 0.52 with a throwaway plugin that ran
  `settings-move.ts`: the values moved, one reload about 130 ms later left
  only the new fields, a later choice survived the next load, and the old
  version found its own values again.
- `bb plugin build` refuses a server import from outside the plugin's
  directory («escapes the plugin directory», 0.52).

Context window:

- `threads.context` for an active thread has only `usedTokens`,
  `modelContextWindow` and `estimated`. Codex never has more than that
  (`modelContextWindow` 258 400 or 475 000 by model). After a Claude Code turn
  ends it adds `snapshot` with `contextWindowTokens`, `autoCompactAtTokens` and
  categories (`Autocompact buffer` is `reserved`, 33 000). The window follows
  Claude Code's own `autoCompactWindow` setting, not bb: 150 000 / 117 000 at
  first, 333 000 / 300 000 on 2026-12-22 with the setting at 333 000.
- `modelContextWindow` can disagree with the snapshot (200 000 vs 150 000 in
  an idle thread); use `snapshot.contextWindowTokens` when present.
- `compactionOfferAt` is not on every idle thread. On 0.52 the host sets it
  only with the `compactExpiredCache` experiment, a provider with manual
  compaction, at least 100 000 tokens used and a `promptCacheTtlMs`; it is the
  token event's time plus that TTL (read in the build and seen on live threads).
- Claude Code compacts on its own at `autoCompactAtTokens`: the window minus
  the 33 000 buffer (117 000 of 150 000, 167 000 of 200 000, checked
  2026-11-11; 300 000 of 333 000 on 0.52), not a fixed percent. An
  auto-compact threshold above that never fires for it. Some idle Claude Code threads have no snapshot at all, so the
  plugin remembers the last point per provider and window.
- Codex reports no compaction point and no `model_auto_compact_token_limit`;
  a 500K model shows `modelContextWindow: 475000` (bb reports the usable
  95 %). Its compaction point reaches the plugin only through the
  per-provider setting.
- `providers.list()` capabilities have no `supportsManualCompaction` (A5):
  the plugin tries `threads.compact` and marks the provider unsupported on
  failure. For a provider without manual compaction the host answers 409
  `Provider "<id>" does not support manual context compaction`. Custom ACP
  agents (the Hermes `kaya`, `hera`, `porfyry`) have no
  `supportsManualCompaction` and get it; OpenCode and Grok ACP can compact.
  An ACP thread's `threads.context` has `usedTokens` and
  `modelContextWindow` only (200 000 for OpenCode, 500 000 for Hermes).
- `threads.clearContext({threadId})` (checked 2026-11-15 on an OpenCode
  thread) needs an idle or errored thread with no pending interaction, else
  409. It stops the provider runtime and writes a `system/operation` event
  `context_clear`; the history stays visible. Until the next turn
  `threads.context` returns `usage: null`. After it the agent did not know
  a code word from before the clear, and knew it again once a message with
  the summary was sent. On 0.52 the call answers
  `{ok: true, progress: "complete"}`, an active Codex thread got 409 «Context
  can only be cleared when the thread is idle or failed», and both Claude Code
  and Codex forgot a code word.
- Summary and clear on Hermes Porfyry (`acp-porfyry`, 2026-11-15, a dev copy
  of 0.4.5): the manual compact (the compact failed as unsupported, then the
  fallback) and auto-compact on `thread.idle` each took about 30 s from the
  request to the logged after-fill. The agent kept the facts from before the
  clear. A Hermes thread starts at about 18 600 tokens, so on an almost empty
  thread the fill after is a little higher than before.
- `threads.send` needs `mode` (`start`, `queue-if-active`, …; 0.52 answers
  HTTP 400 without it). bb 0.49 also needed `mentions: []` on every text item;
  0.52 takes an item without it, and the plugin still sends `[]` for older
  hosts. `threads.output({threadId})` returns `{output}`, the last answer's text.

Compaction events:

- `thread/compacted` and `thread/contextWindowUsage/updated` are thread events,
  read with `bb.sdk.threads.events.list({threadId, types, order, limit})`.
  The server hears `thread.active`, `thread.idle` and
  `experimental_thread.events`; `bb.realtime.publish` from the server reaches
  the open app (A2).
- In a Claude Code auto-compact the `thread/compacted` event was followed by
  a usage event with no numbers, one with the old value, and the new, lower
  value about 6 s later. A manual Claude Code compact on 0.52 took 4.7 s and
  had the new value 1.2 s after `thread/compacted`.
- Manual `threads.compact({threadId})` on an idle thread returns `{ok: true}`
  in about 0.2 s for both Claude Code and Codex. It only queues a `/compact`
  turn: the thread goes `thread.active`, then `thread.idle` (Codex about 3 s,
  Claude Code about 8 s later). Read the result after that `thread.idle`.
  On 0.52 the call answers `{ok: true, progress: "in-progress"}`.
- Claude Code writes `thread/compacted`; between it and the new value
  `threads.context` briefly returns `usage: null`. Codex writes no
  `thread/compacted`; its compaction is an item of type `contextCompaction`
  (`item/started`, `item/completed`) and is followed by a fresh
  `thread/contextWindowUsage/updated`. On 0.52 Claude Code writes that item
  too, before `thread/compacted`.
- Compacting an almost empty thread made it larger (26 346 → 28 460 tokens
  for Claude Code, 24 823 → 28 228 for Codex; 20 852 → 23 428 for Codex on
  0.52). The «after» value can exceed «before».
- On 2026-11-08 (Codex, per-thread override on at 50 %): the turn ended at
  71 % (184 625 tokens), the plugin compacted on `thread.idle` and logged
  71 % → 35 % (90 837 tokens) about 8 s later. A second, manual compact of
  that thread stayed at 35 %: Codex keeps the last user message, so a thread
  whose fill is one long prompt does not shrink further.

Token usage (checked 2026-11-16 with a throwaway plugin over 105 threads):

- `threads.list` without `archived` returns active and archived threads but
  no hidden ones; `archived: true` returns only archived ones;
  `includeHidden: true` returns all of them (as `bb thread list
  --include-archived --include-hidden`). `limit` (1000 accepted) and
  `offset` pages do not overlap.
- `threads.events.list` with `types: ["thread/tokenUsage/updated"]` filters
  as asked. `limit` is a string and at most `"100"` (0.52 also takes the number
  100; more answers HTTP 400 «limit cannot exceed 100 events per request: read
  further pages with afterSeq or beforeSeq»); there is no cursor, the next page
  is `afterSeq: String(<last seq>)`. `order: "desc", limit: "1"` gives the
  newest event.
- A thread an automation started has `originPluginId: "automations"` in
  `threads.get` (checked 2026-12-19); the top list merges such runs by
  provider and title. `thread/tokenUsage/updated` names no model, so tokens
  cannot be split by model. The turn's model is in the
  `client/turn/requested` event's `data.execution.model` (seen in bb.db
  2026-12-19); the cost at API prices takes the thread's newest one.
- The host keeps only the newest `thread/tokenUsage/updated` event of a
  thread: every one of the 105 threads, idle or archived, had at most one (on
  0.52, over 449 threads, the same, except two seen once on one Claude Code
  thread).
  It is written at the end of a turn; a thread in its first turn has none.
  Threads of Hermes ACP agents (`acp-kaya`, `acp-hera`, `acp-porfyry`,
  `acp-opencode`) have none.
- The event's `scope.turnId` looks like `<run>-t<n>`. Claude Code's
  `tokenUsage.total` counts one provider runtime run, not the thread: when a
  turn is the thread's first in a run, `total` equals `last` (130 of 132
  threads on 0.52, 2026-12-22). `<n>` counts the turns of the whole run, which
  several threads can share, so a thread's first turn there need not be `t1`.
  24 of 179 later turns had `total` equal to `last` too: the counter restarts
  within a run as well, or the earlier turns reported no usage (not told
  apart). Codex's `total` kept growing across runs.
- The bridges of Claude Code, Pi and ACP make `total` by adding `last` to it
  (read in the bundles of bb 0.52.0, 2026-12-22), so `total - last` is where
  the counter stood before the event; below the remembered total it means a
  restart, also when the new `total` is already higher (UF-41; one thread in
  the server's bb.db had lost 139,850 tokens this way). Codex's bridge passes
  on both numbers from Codex, whose total does not restart, so the rule leaves
  it out.
- Claude Code's `inputTokens` excludes cached tokens; Codex's includes them.
  Both report `cacheReadInputTokens` and
  `outputTokens`: Claude Code's `totalTokens` is input + cache read + cache
  write + output, Codex's is input (cached included) + output (checked
  2026-12-16, bb 0.52.0).
- Claude Code's event also carries `tokenUsage.promptCacheTtlMs: 3600000`
  (all 267 Claude Code events in the server's bb.db, 2026-12-19); Codex's
  has none (the same on 0.52). `autoCompact: cache` plans the compact
  from it.
- In the bb 0.52.1 build (read 2026-12-29), Claude Code's
  `toPromptCacheTtlMs` checks the one-hour cache creation count before the
  five-minute count. The adapter can carry the last TTL into a later usage
  result. BB's `withCompactionOffer` adds it to the usage row's `createdAt`.
  This gives an estimate, no guarantee of a fresh write or a cache hit.

Turn events and token readings (read in the server's bb.db 2026-12-29: types,
ids and counts only; `src/shared/turn-proof.ts` rests on them):

- A turn's events share `scope.turnId`. Its request is found through
  `turn/input/accepted`: `data.clientRequestId` there is the `data.requestId` of
  a `client/turn/requested`, which carries the model.
- Their order is requested, started, accepted, token usage, completed. A request
  came before the end of the previous turn once in about 3,500 turns.
  `turn/completed` has `data.status`; anything but `completed` was interrupted
  or failed.
- Claude Code reports usage once, at the end of a turn: `last` is the whole
  turn.
- A compaction's own request is in no reading of Claude Code. In 38 of 40 turns
  without a compaction `last` had exactly the input tokens of the turn's
  messages in Claude Code's transcript; so it did in 5 of 11 turns with a
  compaction inside, of about 300,000 tokens each. In the other 6 it was
  higher, not told why. The counter starts again after a turn of compaction
  alone: the next reading had `total` equal to `last` in 39 of 39 threads.
- Codex reports every request of a turn, and `last` is only the newest one: the
  turn is what `total` grew by. `total` starts from 0 at `client/thread/start`
  and belongs to `providerThreadId`, which changed in 4 of 611 threads.
- A Codex subagent is a turn of its own with `data.parentToolCallId`.
- 312 turns had no accepted request, so their model is unknown. An unbroken
  chain of provable turns existed in 299 of 412 Claude Code threads and 116 of
  140 Codex threads.
- A fork has `originKind` and `sourceThreadId` set in `threads.get`.

UI surfaces:

- The composer banner (`app.composer.customize`, scope `thread`) and the
  thread context segment both render an interactive button on the Mac and on
  the phone, and RPC calls work from both. Realtime signals reached the Mac;
  on the phone no thread event fired while it was open, so that is unchecked.
- `experimental_useThreadContextKind()` is `card` on the Mac and `banner` on
  the phone.

Composer (checked 2026-12-29 in headless Chromium against the web app, bb
0.52.1; the markup is bb's own and not part of the plugin API):

- A composer action (`actions`) renders by the microphone. The row is
  `[data-promptbox-action-row]` with two `[data-promptbox-standard-actions]`
  groups: the first, which takes the free width, has «+» and the model picker,
  the second the plugins' actions, the microphone and send. An element added to
  the end of the first group with `flex: 1 1 0; min-width: 0` gets only the
  width left free: 445 px at 1280, 83 px at 390 and 13 px at 320 with
  «Opus 5.6».
- On a phone a composer without the focus is folded (`useComposer().layout` is
  `compact`): the first group and the actions are not rendered. The banners are,
  in both layouts. Moving the focus out of the editor folds it at once, so
  a control in the row must keep the focus there until its click.
- The composer is bb's own plugin (`bb--composer`), and its scoped CSS loads after
  this one's: its `.hidden` beats this plugin's `@min-[…]:inline-flex` inside
  the composer, though both match with the same weight. A class for one width
  that contradicts a plain class of the same element needs `!` there.

Sidebar footer (checked 2026-11-16 with a throwaway plugin in headless
Chrome against the web app, bb 0.49.0):

- An `experimental_icons` component used as a footer item's icon renders
  outside the plugin slot: `useSettings()` throws «plugin SDK hooks can only
  be used inside a plugin slot component» and `experimental_useRpcQuery`
  throws «plugin RPC hooks outside a plugin slot component need an explicit
  pluginId». React state, effects and `useSyncExternalStore` work, and the
  icon re-renders. The plugin therefore feeds a module store from an
  `experimental_appOverlay` component that renders `null`; a settings change
  reached the icon within seconds.
- `definePluginApp` setup is synchronous and has no settings API; a
  registration cannot depend on a setting. A registered footer item cannot
  be removed at run time: with its icon hidden the host's 32×32 button stays
  focusable.
- The host wraps the icon in a 16 px `inline-flex size-4` span inside a
  28×28 button with `overflow-hidden` and no padding (checked 2026-11-24, bb
  0.50.1). The icon draws at 26 px by negative margins when its button is
  that large. The plugin's scoped CSS does not reach it either, so its tone
  colours are inline styles.
- The host lets the user take any footer item out of the row: More →
  Customize footer → «Remove <label> from footer» moves it into the More menu
  (UI preference `sidebar.hiddenFooterItems`, key
  `plugin:<pluginId>/<itemId>`). More also offers «Hide footer».
- A disclosure item's card opens directly above the footer row and closes on
  a second press of the item. bb scrolls it past half the window's height
  (450 px at 900; bb 0.52.0, 2026-12-23), so a taller limit of its own only
  has to stay under that.
- On 0.52 the sizes above, the card and the 390 px drawer are the same. A
  right-click on an item offers «Hide from footer» and «Customize footer»; in
  customize mode the buttons still read «Remove <label> from footer».
- At a phone-width viewport (390 px) the footer sits at the bottom of the
  sidebar drawer with the live icon. The native phone app is unchecked.

Home page and provider colours (bb 0.52.0, read in the web bundle
2026-12-16; the section and its `<h2>` seen in headless Chrome on 2026-12-22):

- `homepageSection` renders `<section id="plugin-homepage:<plugin>:<id>">`
  with bb's own `<h2>` title above the plugin component; a component that
  returns `null` leaves the heading. The plugin therefore hides that section
  element itself while `showHomeTokens` is off.
- `providers.list()` entries carry the icon colour in `strings.iconTint` for
  some providers (claude-code, opencode, omp, grok); the token view uses it
  after its own brand table.

Page header (checked 2026-11-24 with Playwright in headless Chrome against
the web app, bb 0.50.1):

- bb has no header slot. The visible header row is
  `[data-testid=app-page-header-content-row]`; its last child holds the
  header's own buttons. The Downshift plugin moves an element of its own
  (`bb-downshift-host`) into that row from an app overlay; this plugin does
  the same, inserting before the last child. A page without that row (home)
  uses the fixed dock `[data-bb-header-addons]` that plugins share.
- The plugin's CSS is scoped to `[data-bb-plugin=usage-forecast]`, so an
  element created outside a slot (the header host, the popover portaled to
  `body`) needs `data-bb-plugin="usage-forecast"` and `data-bb-plugin-root`.
- `useBbContext().threadId` is the open thread, also in an app overlay, and
  null on the home page; `useBbNavigate()` has `toThread` and `toProject`
  (SDK 0.6.132, checked 2026-12-23 on bb 0.52.0). `toProject` ends on the home
  page with the project picked in the composer. There is no call for the
  plugin's settings page: it is `/settings/plugins/<pluginId>`, reached by
  `history.pushState` plus a `popstate` event, which the router followed.
- At 390 px the header row leaves the plugin about 100 px next to Downshift:
  one line «5H 4h 41m 97%  W 61%» (173 px) pushed bb's own buttons out, so
  below 40rem the pill stacked the windows in two lines at 11 px (99 px). It
  then showed a dot and the worst percent there (52 px, measured on 0.52, where
  the whole row is 358 px).
- Next to Downshift's switch (60 px) a thread's title gets what the pill
  leaves: at 390 px 106 px with the 52 px dot, 114 px with the window's name over
  its percent (44 px); at 320 px 36 and 44. Downshift's «!» button takes 46 px
  more. With a 24 px root font the title grows and the pill's px text does not
  (bb 0.52.1, headless Chrome, the built app served into the test browser only,
  2026-12-29; Safari and the phone app unchecked).
- A stored value of a `select` setting that is no longer one of its options
  reads as the setting's default (bb 0.52.0, server code read 2026-12-23), so
  a value can be removed without a migration.
- On 0.52 the row, its order (title, `bb-downshift-host`, this plugin, bb's
  buttons), the home dock and the `pushState` navigation are unchanged.

Codex reset credits (checked 2026-12-09, bb 0.51.0, codex-cli 0.174.0 on
the server, a two-host install):

- bb reports no reset credits. `codex app-server` (JSON lines over stdio:
  `initialize` with `clientInfo`, the `initialized` notification, then the
  request) has `account/rateLimits/read` → `rateLimitResetCredits
  {availableCount, credits: [{id, status, expiresAt (unix s), title, …}]}`
  next to the limits, and `account/rateLimitResetCredit/consume
  {idempotencyKey, creditId?}` → `outcome`: `reset`, `nothingToReset`,
  `noCredit` or `alreadyRedeemed`. An older Codex answers -32601 (method
  not found). The read also returns `accountId`; drop it. The schema came
  from `codex app-server generate-json-schema --out <dir>`.
- The server had 2 credits («Full reset (Weekly + 5 hr)», status
  `available`); the Mac, signed in to another account, had none. A read
  took about 1.5 s on the server and about 7.5 s on the Mac's cold start.
  No credit was redeemed in tests: `consume` is unchecked live.
- The host entry: `"host": "./host.ts"` in `bb`, `experimental_defineHostEntry`
  from `@get-bb/plugin-sdk/host`; the server calls it with
  `bb.hosts.experimental_client({contract}).call(method, input, {hostId,
  timeoutMs})`. It reached both hosts. `bb plugin build` warns that bb ships
  a newer SDK (0.6.216) than the pinned 0.6.132; the build still works.

Usage from other plugins (checked 2026-12-19 in their code and with `bb
plugin rpc list`, none installed here):

- `kimi-usage` and `gemini-quota` add their providers to bb's usage view by
  publishing `provider-usage.v1.listResources` / `getResource` (the Account
  Pooler's interface below); they are not in `usageLimits`.
  `grok-build-usage` itself reads `usageLimits` for the `grok` provider, so
  Grok's windows reach `usageLimits` where its provider reports usage
  (unchecked live). In bb 0.52 `provider-claude-code`, `provider-codex` and
  `provider-acp` publish that interface too, with the same providers as
  `usageLimits` (ACP: `acp-opencode`, `acp-grok`, `acp-antigravity`, checked
  2026-12-19), each resource scoped to a host. Since 0.4.52 the plugin finds
  publishers with `plugins.experimental_discoverRpc({method})` and skips
  those three and `account-pool`. `gemini-quota`'s `getResource` with
  `refresh: true` runs `agy` in a terminal, so the plugin always asks with
  `refresh: false`; that plugin reads by itself every minute. So the poll can be
  later than the reading: `getResource`'s `observedAt` is kept as the provider's
  `observedAt` (null when the source gives none), `measuredAt` stays the read's
  time (UF-47; which of the two plugins fill it is unchecked). `kimi-usage`
  names its provider «Kimi Code», `gemini-quota` «Gemini».

Account Pooler (checked 2026-12-13, bb 0.52.0, `account-pool@0.1.0`
builtin, with `bb plugin rpc list|inspect|call account-pool`):

- The methods carry their interface in the name:
  `provider-usage.v1.listResources` (input `{}`) and
  `provider-usage.v1.getResource` (`{resourceId, refresh}`). A bare
  `listResources` answers 404 `unknown_method`. The plugin also publishes
  `account-pool.v1.route` and `provider-retry.v1.availability`; this plugin
  uses neither.
- `listResources` → `{label, resources: [{id, accountKey, providerId,
  label, scope}]}`; `label` is the account's e-mail, `scope` is
  `{kind: "shared"}` or `{kind: "host", hostId, hostName}`. It reads local
  metadata only. The server's pool had one shared Codex account.
- `getResource` → `{accountKey, observedAt (ms or null), usage}`; `usage`
  has `status` (`ok`, `not_installed`, `unauthenticated`, `expired`,
  `error` with `message`), `plan`, `planLabel`, `accountEmail` and, for
  `ok`, `windows` of `{kind: five-hour|daily|weekly|custom, id, label,
  usedPercent, resetsAt (ISO or null), model, cost}`. Labels differ from the
  host's («Five-hour limit»), so the plugin renames by `kind` and `model`.
  `refresh: false` may answer from a cache (2.7 min old in the check).
- `status.get` (input `null`; read in the bb 0.52.0 build 2026-12-20, not
  called live: the pool is off here) → `{accepting, routing: {claude,
  codex}, accounts: [{id, provider: claude|codex, email, label, enabled,
  active, limitWindows: [{slot, windowMinutes, utilization (0–1), resetAt,
  observedAt}], familyWeekly: {fable|sonnet|…: reading or null}, …}], …}`.
  Account `id` equals the resource id of `listResources`. `active` is the
  pool's set for new chats (one account, or every eligible one under its
  «spread» selection), not a per-thread binding; the plugin marks an
  account picked when `accepting && enabled && active && routing[provider]`.
  Its readings feed an account that has no windows of its own.
- Where a new chat starts (read in the bb 0.52.1 build and its `account-pool`
  skill 2026-12-29, the same fields in 0.52.0; not called live, UF-56). The
  plugin's own «First tab» / «After machines» has no part in it:
  - in the pool when `routing[provider]` is on (the default) and at least one
    of the provider's accounts is enabled, the same on every host; else on the
    host's own sign-in. `bb pool bypass` takes a single thread out;
  - with a `parent` (`{mode, availability: {claude, codex}}`, the pool of the bb
    server this one was started from) in `proxy` mode, on the parent's accounts
    where `availability[provider]` is true, else on the host's sign-in; in
    `isolate` mode on this server's own accounts;
  - `accepting: false` answers 503;
  - `active` under «stay» (the default) is the current account, and none before
    the pool's first request; under «first» and «expiring first» the next one;
    under «spread» every account chats are spread over;
  - an account's `status` is `disabled`, `ready`, `held`, `exhausted` or
    `error`. API-key accounts are in `status.get` only, `listResources` has the
    OAuth ones;
  - a new chat goes to an account below `switchThreshold` (0.98 by default, not
    in `status.get`) in every window, the active one first; with none below it,
    to one the provider does not refuse; then to a refused one with extra usage,
    which stays `ready`. The window of the chat's model family counts
    (`familyWeekly`), while `active` and `status` leave families out;
  - `exhausted` means the provider refuses the account: a window at `rejected`,
    or at 100 % without a status, or a usage restriction, whose percents can
    still look free. With every enabled account so, the pool answers 429;
  - a disabled `account-pool` (its default) answers RPC with 503
    `plugin_not_running`, and new chats use the host's sign-in. `plugins.list()`
    has it with `enabled: false` (seen live 2026-12-29).
- The widgets show per provider the picked account, else the one with the
  most headroom.

Checking against a live bb on clovis (rechecked 2027-01-01 on bb 0.52.1, unless an
item names another date):

- Read bb's source in `$BB_DATA_DIR/app-versions/<version>/node_modules/bb-app`, with
  the version from `package.json` beside it. `$BB_DATA_DIR/npm/lib/node_modules/bb-app`
  is an old launcher build (0.47.1): in UF-56 it gave a wrong meaning of `exhausted`.
  `GET /api/v1/plugins` → `rootDir` is the folder a plugin runs from.
- Plugin storage has no RPC that lists it. Read it with Node's `node:sqlite` and
  `{ readOnly: true }` from `$BB_DATA_DIR/bb.db`: `plugin_kv` and `plugin_settings`, both
  `(plugin_id, key, value, updated_at)`, values in JSON. `updated_at` tells whether an
  update or the owner changed a setting. Never write there.
- A browser check must not change the owner's settings. Abort the RPCs that save
  (`**/rpc/setCardStyle**` with `route.abort()`): a handler that only held the request
  still let `cardStyle` change (2026-12-09). After each run compare
  `GET /api/v1/plugins/usage-forecast/settings` with its state before.
- To see a setting the owner does not use, `route.fetch()` that `GET`, `fulfill` it with the
  value replaced and abort every other non-GET except read RPCs (2026-12-29).
- To see an unreleased UI on the live bb, `fulfill` `app.js` and `app.css` under
  `/api/v1/plugin-app-assets/<hash>/` with the files `npm run build` puts in `dist/`; the hash
  is `app.bundle.hash` in `GET /api/v1/plugins`. Check that both were requested, or you
  measure the installed version (2026-12-29).
- jsdom does not see the CSS of other plugins: the composer tile passed every test and was
  invisible live (2026-12-29). Run the live check before a PR that changes UI inside the
  composer.
- `playwright-core` may ask for a browser build that is not installed. Pass
  `chromium.launch({ executablePath })` the headless shell in `~/.cache/ms-playwright/`.
- Playwright's WebKit does not start: system libraries are missing (`libevent-2.1.so.7` and
  others). Safari and iPhone rendering cannot be checked there; say so in the report.
- `tsc` killed with exit 137, or every Playwright wait timing out, can mean memory ran out
  (2026-12-23). Look at `free -m` and rerun alone before you suspect the code.
