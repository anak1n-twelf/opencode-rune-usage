# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## 0.10.1 - 2026-12-29

### Changed

- The speed and the session statistics follow OpenCode's own step events, which carry the times and token counts, instead
  of reading the session's messages again while it works. Messages are read only to fill a gap: the first time a session
  is shown, a turn that ran while the app was closed, a lost connection or undone messages. The result is kept for the
  last 50 sessions, so one nothing happened to is not read again after a restart.
- **Tools** in the session statistics is the time spent waiting for them after the model finished. Tools that run side by
  side count once.

### Fixed

- The plugin no longer stops with `Execution exceeded its memory limit` in sessions full of screenshots, where it stayed
  dead until a reload. The reads that remain take a few messages at a time, one session at a time, sized by what they
  weigh, and give each page back to the app once counted.

## 0.10.0 - 2026-12-29

### Added

- Simplified Chinese (`zh`) catalog (`locales/zh.json`), used by the Simplified Chinese interface (zh-Hans). It has
  the same 287 keys and `{{placeholder}}` names as the English catalog. Thanks to @rhysdawn.
- The package `files`, `scripts/check.mjs`, the locale test and the docs now cover every catalog under `locales/`
  instead of only `en` and `es`.

## 0.9.0 - 2026-12-28

### Changed

- Quota chips and the sidebar block show `used` by default instead of remaining; the choice is still under
  **Display options**.
- The Go chip and sidebar block title can show the plan name from the Console account (Go, Go Plus or Go Teams)
  instead of always saying Go. It is an option under **Display options**, off by default: when on, the plugin reads the
  OpenCode account connection the server stores (`GET /api/credential`, which lists every stored credential; only the
  active OpenCode connection is used) and asks `opencode.ai/console/api/go/status` in memory. Go stays the fallback.

## 0.8.2 - 2026-12-27

### Changed

- Limits that cannot be read are asked for less often: after 60 s, then 2, 4 and 8 minutes, up to 15. If the server says
  they do not exist, asking stops until you press Refresh.
- Nothing new is asked for while the window is hidden; the report catches up when it shows again.
- The quota chips, the sidebar block and the activity cells have names for screen readers.

### Fixed

- A Console answer that is not the export no longer erases the saved history: the report says it could not be read.
- A day that failed to load is left out of the chart instead of drawn at zero.
- Refresh starts over when a load is already on its way, instead of waiting for the old one.
- Changing the source or the range clears the mark left on the chart.
- Percentages under 0.1% use the language's decimal separator.

## 0.8.1 - 2026-12-25

### Changed

- The session header's quota chip also shows the Go quota with OpenCode API models, free ones included.

### Fixed

- The speed card shows again when the speed chip is pressed: since 0.8.0 it opened without being drawn, because the chip
  had lost the key the card is anchored to.

## 0.8.0 - 2026-12-22

### Changed

- The Console key now lives in the system's own credential store (Windows Credential Manager, macOS Keychain or Linux
  Secret Service). A key saved by an earlier version is moved the first time it is used, and the old copy is removed only
  once the new one has been read back. The plugin asks for the `secrets` capability for this. After going back to an
  earlier version, connect the Console again.
- Moving the pointer over the chart, and the side panel during an active session, no longer rebuild what did not change.
- Codex's and Claude Code's session files are read whole once and every few hours or on Refresh; in between, only the
  files written since the last read.
- The side panel's activity graph and the report share one Console download, and a key connected or removed in another window clears what was read for the old one.

### Fixed

- Side panel: picking another range while one loads no longer shows the first one's figures under the new name, and
  figures that fail to load are asked for again after a growing pause instead of nonstop.
- Session statistics: long sessions, undone messages, a failed first read and more than 50 opened sessions now count
  right. A session that is still moving is read at most every 1.5 seconds.
- The report says when some days or hours could not be read, and asks for them again, instead of drawing them as zero.
- The cost chart no longer stays at zero when the price list arrives after the report.
- Changing the range of a fresh Console report no longer leaves the page dimmed with Refresh disabled.
- After disconnecting the Console, its days leave the activity graph.

### Security

- Codex is started by its full path, from your user folder, so a program of the same name in the app's folder is not run.
- A Claude Code folder on a network path, which a project's own settings could name, is not opened.

## 0.7.0 - 2026-12-22

### Changed

- The Console export is downloaded in full once and kept; after that only the last week is asked for. 7, 30 and 90
  days come from what is kept, and the report opens with the last figures while fresh ones load.
- The saved Console key is unlocked once per run instead of before every download.
- Providers served from this computer or its network show as one, **Local**.
- Each provider has its mark, and the chart draws one soft layer per provider with a total on hover.
- Limit warnings appear in the **Limits** view only.

### Fixed

- A slow key unlock no longer reports the Console as not connected or discards what was read.
- A model or provider list that failed to load on a cold start is read again.

## 0.6.0 - 2026-12-22

### Added

- **All** also counts Claude used outside OpenCode, from Claude Code's session files on this computer. Sessions that
  OpenCode's Claude Agent ran are left to OpenCode, so they count once. Windows only.
- A provider filter on the usage report: all of them, one, or several. It applies to the figures, the chart, the
  warnings, the limits and the CSV.

## 0.5.0 - 2026-12-21

### Added

- The usage report has an **All** source, the default once the Console is connected: OpenCode as the Console reports
  it, Claude and other providers from OpenCode on this computer, and GPT also from Codex's local session files, each
  with its total and its models. Cost keeps what was charged apart from the value at list price.
- The report's **Limits** view and its warnings include Claude and GPT, named by provider.
- GPT (ChatGPT plan) limits when ChatGPT is connected in OpenCode: a GPT glyph (two horizontal bars, 5 hours above
  the week) in the header chip when a GPT model is selected, and a GPT section in the popover, sidebar and side panel.
  The titlebar is unchanged. Codex CLI reports them through its documented `app-server`. Windows only.
- Claude plan limits (5-hour and weekly) beside the Go ones when Claude Agent is connected in OpenCode: in the
  header chip, the titlebar ring, the sidebar block, the popover and the side panel. The header chip
  shows only the provider of the model selected in the composer.
- Claude Code reports its own limits (`/usage`, no tokens spent). The plugin never opens a login file or sees a token.
- Claude is drawn as two upright bars (5 hours, week) instead of Go's ring.
- The account is the one Claude Agent uses (`settings.configDir` in `opencode.jsonc`). Windows only. With several
  folders, only the first is read.

### Changed

- The sidebar block draws a bar per window and puts the tightest window's reset beside the provider's name, so it is no longer cut. It sits on the chat area's background, apart from the session list.
- The speed card has a smaller chart beside the speed, compares it with the session average and groups the rest in two rows. The turn's output tokens stay in the chip's tooltip.
- The title bar quota setting is marked experimental: with the sidebar layout it may stay empty after a restart.

### Fixed

- The limits popover no longer stretches across the window when a provider's message is long: it keeps a fixed width, the message wraps, and a narrow or short window gets one line per limit, scrolling only if that still does not fit.

## 0.4.8 - 2026-12-20

### Fixed

- The quota ring in the titlebar shows again after Rune starts or reloads the plugin. Rune caches the titlebar
  and only rebuilds it when its titlebar items change, so the ring drawn before the first reading stayed empty
  until the sidebar was opened or closed. A hidden titlebar item now rebuilds it when a new reading lands.
- While the first reading loads, the titlebar keeps an empty ring instead of nothing.
- The quota ring cache stays under Rune's 32 live images per plugin (24 at most), so an evicted image can no
  longer leave the ring blank.
- The usage chart's hover marker uses a colour the app knows (no more "unknown colour background" warning).

### Changed

- The speed chip and the session statistics use a gauge icon instead of the waveform.

## 0.4.7 - 2026-12-19

### Changed

- The speed chart needs at least five steps; with fewer it was a bare diagonal, so the figure now stands alone.
- Shorter labels in the three columns (Turn avg, Output, Peak) so they no longer truncate.

## 0.4.6 - 2026-12-18

### Changed

- The speed chart beside "Recent speed" shows the session's last 40 steps across turns, so it is there even
  when the newest turn had a single step.

## 0.4.5 - 2026-12-18

### Fixed

- Implausible speeds such as 1090 tok/s: a step faster than 1000 tok/s is now always measured over its whole
  time, not only when its window is under 500 ms. Reasoning tokens that arrive before the first visible token,
  or tool arguments sent in one chunk, inflated it.
- A four-digit speed no longer runs over the speed chip's icon: the figure has a minimum width and can grow.

## 0.4.4 - 2026-12-18

### Changed

- Session statistics are one integrated block, with no card inside the popover: a small "Recent speed" label
  with the icon, the figure large with the per-step chart beside it, the turn average, output and peak in
  three equal columns, then the session totals as aligned label/value rows. The turns and steps count moved
  into those rows.
- The header speed chip always shows the waveform icon and no longer draws a tiny chart, which stayed empty
  for a one-step turn.
- The per-step chart needs at least two steps; a single step shows the figure alone.

## 0.4.3 - 2026-12-18

### Changed

- The speed chip uses the waveform icon, so it no longer looks like the side panel button next to it.

## 0.4.2 - 2026-12-18

### Added

- **Session header switches** on the Settings page: **Show speed chip in the session header** (`showStatsChip`) and
  **Show quota chip in the session header** (`showQuotaChip`), both on by default. Turning one off hides its chip
  without restarting; a hidden header chip does not call `compactLatch.resolve`.
- **Show quota in the title bar** (`showQuotaTitlebar`, on by default) controls the compact `titlebar.end` pill
  separately. The `sidebar.footer` block keeps its own existing switch.
- Stores saved before these keys existed keep the new switches on.

## 0.4.1 - 2026-12-18

### Fixed

- The session header no longer flickers between the full and compact chips when the window is narrow.

## 0.4.0 - 2026-12-18

### Added

- **Sidebar quota block** in the official `sidebar.footer` slot, reading the slot's workspace folder (`props.directory`).
  Registered on contract 1.22 without the fork probe or the `window.bottom` fallback.
- **Compact quota pill** in the `titlebar.end` slot, visible outside a session, reusing the header quota chip in its
  compact form.
- **Context menus**: **Open Go usage** on a session row opens the usage panel for that session; the composer `+` menu
  has **Usage report** and **Refresh quota** (reusing the report and refresh actions).
- **Export CSV** in the usage report actions: writes the current report's buckets to the plugin data folder with
  `App.WriteDataFileAsync` and reveals the file with `System.Reveal`.

### Changed

- Manifest contract raised to `1.22` (version `0.4.0`). Capabilities stay `network` and `process` (Console export and
  Windows DPAPI key storage).
- Quota bars in the report and quota popover use `ui.progressBar`; the even-pace marker stays as an overlay.
- Session chip and turn-card sparklines use `ui.chart` with `kind: "sparkline"` instead of the hand-drawn SVG images
  and their cache.

## 0.3.0 - 2026-12-18

### Added

- **Session speed card** in the header statistics popover and the side panel: newest settled turn with recent step
  speed and a per-step sparkline, turn average TPS, turn output tokens and peak step speed. The header chip now
  shows a tiny sparkline beside the recent speed, and its tooltip repeats the turn figures.

### Changed

- The header statistics popover is 320 pt wide. The old `Last answer (TPS)` row is replaced by the turn card's
  recent speed and turn average; LLM time, tool time, TTFT and whole-session TPS stay below the card.

## 0.2.4 - 2026-12-17

### Fixed

- **Loads on OpenCode Rune 1.1.1**: `plugin.toml` now declares the privileged capabilities the plugin uses: `network`
  (Console usage export over HTTPS) and `process` (PowerShell child that encrypts and decrypts the stored Console key
  with Windows DPAPI). Rune 1.1.1 default-denies undeclared capabilities, which made the plugin show as failed in
  Settings > Extensions > Plugins. Server reads, stores and UI services need no capability. Checked with the repository
  checks; not yet loaded in the app.

## 0.2.3 - 2026-12-11

### Fixed

- **Session TPS with burst providers**: steps whose tokens arrive in one chunk (a local server or proxy that
  holds a short answer back) no longer read as tens of thousands of tok/s. When a step decodes faster than 1000 tok/s
  over less than 500 ms, its speed counts from the request's start (`streamed - created`). Checked against a real
  session in Node; not yet seen in the app.

## 0.2.2 - 2026-12-06

### Added

- **Cache hit rate** in the usage report: total tile and per-model subtitle (`cached / (cached + uncached + cacheWrite)`),
  shown only when prompt cache traffic is reported. Only the JavaScript tree was checked in the app; the Luau mirror
  follows.

## 0.2.1 - 2026-12-03

### Fixed

- The side panel's **This session** card is gone: the statistics sit bare under the section heading, where the
  frame around them used to squeeze the header, cut the turn and step counts, and push the TPS values past the
  panel's edge. Long labels now wrap and values keep their line, so the figures stay readable at any panel width.
  Only the JavaScript tree was checked in the app; the Luau mirror follows.

## 0.2.0 - 2026-12-03

### Added

- **Runs on the current Rune.** Official OpenCode Rune dev-1391 and later run JavaScript plugins (Psychoscript,
  CommonJS) and load `init.js`; the plugin now ships `.js` modules next to the `.luau` tree, which older Luau builds
  still load. The JavaScript tree takes the local UTC offset from `System.UtcOffset`, because Psychoscript's `Date`
  has no local time zone.

### Fixed

- Heatmap days are UTC days, but their labels showed UTC midnight in local time, so west of UTC every day read one
  day early. Each day is now labelled at UTC noon.
- The **New tab** list shows Go usage once, as the app's own cards do: its title and the open command's shortcut.

### Changed

- This repository now publishes **Go usage+** (`id = "go-usage"`): the session header chips, the side panel and the Settings usage report with its chart. The previous tree was a standalone copy of the built-in **View usage** dialog, which is a smaller plugin that still ships inside the app.
- Screenshots show that report and the header chips. The dialog images were removed because they pictured the other plugin.
- Token totals in the report stay compact counts. The chart mark snaps to the day under the pointer.

## 0.1.0 - 2026-12-02

### Added

- First publication of this repository, at the time a copy of the built-in Usage dialog. Superseded by 0.2.0.
