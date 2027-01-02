# Architecture

The plugin is one window half, `plugin.defineWindow` in `init.js`. There is no app half and no Rust.

Current official Rune (dev-1391 and later) runs JavaScript plugins (Psychoscript, CommonJS) and loads `init.js`.
The `.luau` tree was removed on 2026-12-08; the JavaScript tree is the only one.

| File | Role |
| --- | --- |
| `init.js` | Header chips, Settings page, side panel, commands, display preferences |
| `report.js` | The Settings report: ranges, chart overlay, totals, breakdown |
| `reportmodel.js` | Buckets, list price, cache savings, provider series |
| `chart.js` | Area chart as an SVG for `Images.FromSvg` |
| `limits.js` | `GET /api/experimental/usage/limits` and the Go windows |
| `plan.js` | Go plan name from the Console account (`GET /api/go/status`), opt-in, cached and falling back to Go |
| `pace.js` | When a reading may be asked for again: a pause after a good one, a growing one after failures |
| `planlimits.js` | What both plan limits share: the OpenCode connection, when to read, the window views |
| `claude.js` | Claude plan limits: asks the installed Claude Code for `/usage` in Claude Agent's folder |
| `gpt.js` | GPT plan limits: asks Codex CLI's `app-server` for `account/rateLimits/read` |
| `claudeusage.js` | Claude tokens per hour and model from Claude Code's session files, without the sessions OpenCode ran |
| `codexusage.js` | GPT tokens per hour and model from Codex CLI's local session files, for the report's All source |
| `filescan.js` | What both file readers share: one full read, then only the files written since, merged by hour |
| `heatmap.js` | The side panel's activity graph: 52 weeks of days, their levels and month names |
| `console.js` | Optional export from `https://opencode.ai/console/api/v2/usage/export` |
| `sessionstats.js` | Per-session turns, steps and tokens per second |
| `popoverlayout.js` | Width of the limits popover and when it draws one line per limit |
| `model.js` | Small shared model helpers |
| `util.js` | `f.t`, compact numbers, currency |
| `locales/en.json`, `locales/es.json`, `locales/zh.json` | Every user-facing string |
| `icons/usage.svg` | Bar icon for the Settings page and the side panel |

Stores, declared in `plugin.toml`: `displayPreferences`, `sidebarQuota`, `console-link`, `console-key` (keys saved before
0.8.0), `session-stats` per session and the `cache-*` stores with the last figures read. The Console key itself is in the host's Secrets service.

Psychoscript's `Date` has no local time zone, so the JavaScript tree takes the local UTC offset from
`System.UtcOffset` to start day buckets at local midnight.

The chart image is cached. Hover does not redraw it. Hit columns follow the nearest sample: the first and last days take half a gap, the rest a full gap, which is the same split the curve uses for `(index - 1) / (count - 1)`.

## Design decisions

- **Session statistics come from events.** `session.step.*` gives each step's times and tokens, without text. An event has
  no time of its own, only the step's start, so the rest take the moment they arrive (3 to 90 ms later when measured). Do
  not subscribe to `session.tool.success` or `session.inbox.enqueued`: they carry screenshots and attachments.
- **Messages are read in small pages with `Server.Resource(path, version, true)` and given back with `Invalidate`.** A
  plugin has 64 MB, two bytes a character, and going over ends its VM for good: no `catch` sees it. Do not read messages
  with `RequestAsync`, which holds each answer twice.

- **One glyph shape per provider** in compact surfaces (titlebar, session header), in a fixed order: Go is the ring,
  Claude two upright bars (5 hours, week), GPT two horizontal rails (5 hours above the week). Provider names go in the
  tooltip, popover, sidebar and panel, not beside the glyph. A glyph made of several parts can read as several
  providers, so keep its number beside it where there is room.
- **The session header shows the provider of the model selected in the composer** (`Composer.Model().providerId`,
  falling back to the session's `providerId`), so it changes before anything is sent. Providers without plan limits
  show nothing there.
- **Plan limits come from the vendor's own program, never from its login.** They show only for an account connected in
  OpenCode (`GET /api/integration`: `claude-agent` by `external`, `openai` by `oauth`; API keys have no such windows).
  Do not read `.credentials.json` or `auth.json`, and do not call `api/oauth/usage` or `wham/usage`: they are private,
  throttle clients, and Anthropic does not let other apps handle its session tokens. Each read starts a process, so it
  happens every ten minutes while shown, or on Refresh.
- **Codex has its own sign-in.** When OpenCode and Codex both say whose account they hold and they differ, no figures are
  shown; when OpenCode does not say, it cannot be checked. `resetsAt` is in epoch seconds and `windowDurationMins` in minutes.
- **The titlebar pill is conditional, not permanent.** Rune 2.7.0 reserves a 36 pt titlebar row whenever a running
  plugin contributes a `titlebar.end` slot or an `alwaysInTitlebar` titlebar item, even one that draws nothing. Add
  and withdraw the slot with the quota data and the option; do not add a hidden `alwaysInTitlebar` item to force
  redraws. The setting is marked "(experimental)" in every locale.
