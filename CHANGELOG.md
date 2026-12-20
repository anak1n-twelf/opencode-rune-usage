# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
