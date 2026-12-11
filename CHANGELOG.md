# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
