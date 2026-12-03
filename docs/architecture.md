# Architecture

The plugin is one window half, `plugin.defineWindow` in `init.luau`. There is no app half and no Rust.

| File | Role |
| --- | --- |
| `init.luau` | Header chips, Settings page, side panel, commands, display preferences |
| `report.luau` | The Settings report: ranges, chart overlay, totals, breakdown |
| `reportmodel.luau` | Buckets, list price, cache savings, provider series |
| `chart.luau` | Area chart as an SVG for `Images:FromSvg` |
| `limits.luau` | `GET /api/experimental/usage/limits` and the Go windows |
| `console.luau` | Optional export from `https://opencode.ai/console/api/v2/usage/export` |
| `sessionstats.luau` | Per-session turns, steps and tokens per second |
| `model.luau` | Small shared model helpers |
| `util.luau` | `f.t`, compact numbers, currency |
| `locales/en.json`, `locales/es.json` | Every user-facing string |
| `icons/usage.svg` | Bar icon for the Settings page and the side panel |

Stores, declared in `plugin.toml`: `displayPreferences`, `sidebarPreferences`, `sidebarQuota`, `console-key`.

The chart image is cached. Hover does not redraw it. Hit columns follow the nearest sample: the first and last days take half a gap, the rest a full gap, which is the same split the curve uses for `(index - 1) / (count - 1)`.
