# Architecture

The plugin is one window half, `plugin.defineWindow` in `init.js`. There is no app half and no Rust.

Current official Rune (dev-1391 and later) runs JavaScript plugins (Psychoscript, CommonJS) and loads `init.js`. Each
`.js` module has a `.luau` twin with the same name, which older Luau builds load instead. The JavaScript tree is the
one that moves forward.

| File | Role |
| --- | --- |
| `init.js` | Header chips, Settings page, side panel, commands, display preferences |
| `report.js` | The Settings report: ranges, chart overlay, totals, breakdown |
| `reportmodel.js` | Buckets, list price, cache savings, provider series |
| `chart.js` | Area chart as an SVG for `Images.FromSvg` |
| `limits.js` | `GET /api/experimental/usage/limits` and the Go windows |
| `console.js` | Optional export from `https://opencode.ai/console/api/v2/usage/export` |
| `sessionstats.js` | Per-session turns, steps and tokens per second |
| `model.js` | Small shared model helpers |
| `util.js` | `f.t`, compact numbers, currency |
| `*.luau` | The same modules for older Luau builds |
| `locales/en.json`, `locales/es.json` | Every user-facing string |
| `icons/usage.svg` | Bar icon for the Settings page and the side panel |

Stores, declared in `plugin.toml`: `displayPreferences`, `sidebarPreferences`, `sidebarQuota`, `console-key`.

Psychoscript's `Date` has no local time zone, so the JavaScript tree takes the local UTC offset from
`System.UtcOffset` to start day buckets at local midnight.

The chart image is cached. Hover does not redraw it. Hit columns follow the nearest sample: the first and last days take half a gap, the rest a full gap, which is the same split the curve uses for `(index - 1) / (count - 1)`.
