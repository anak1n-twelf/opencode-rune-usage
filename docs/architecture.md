# Architecture

## Files

| File | Role |
| --- | --- |
| `plugin.toml` | Id, name, version, contract and description |
| `init.luau` | Entry point: services, command, dialog, cache, subscriptions |
| `machine.luau` | Explicit load state machine and attempt-numbered events |
| `limits.luau` | Server payload types, parser, ranking, badges and view model |
| `view.luau` | Native `ui.*` rendering, formatting and localised copy |
| `locales/en.json`, `locales/es.json` | Message catalogs owned by this plugin |
| `plugin.schema.json` | Manifest schema, kept next to the manifest for editors |
| `scripts/check.mjs` | Static packaging checks |

## Data flow

```text
Command / model picker / session step
        │
        ▼
init.luau ──GET /api/experimental/usage/limits?location[directory]=…──▶ OpenCode server
        │                                                              │
        │  { workspace: { name, usageURL }, go: { rolling, weekly,      │
        │    monthly }, budgets: [...] }                                │
        ▼                                                              │
limits.parseInfo ◀─────────────────────────────────────────────────────┘
        │
        ├── limits.modelLeft  ──▶ Models:SetBadges / SetGoUsage
        ├── limits.view       ──▶ ranked rows, callout, action, footer
        └── view.render       ──▶ ui.* dialog tree
```

The cache is keyed by current server + composer directory. It is cleared when the server reconnects,
and refreshed when the model picker opens, the model list changes, the routed session changes or a
successful session step arrives for that session.

## State machine

`machine.luau` owns one `Load` union:

```text
loading(attempt) ──loaded(info)──▶ ready(info)
      │                              │
      ├──failed / timed-out──▶ failed ──retry──▶ loading(attempt+1)
      └──loaded(nil)────────▶ signed-out

refreshing(attempt, cached) ──loaded(info)──▶ ready(info)
                            ──failed────────▶ failed
```

`machine.open` bumps `issued` and returns an `Effect { type = "sync", attempt }`. `init.luau` runs
that effect as an async server request plus a 15-second `task.delay`. Events carry the attempt
number; `machine.step` ignores any event whose attempt is not the one being waited on. A late answer
therefore cannot overwrite a newer read.

## Ranking and badges

`limits.view` sorts budgets by remaining amount ascending, keeping server order for ties. It picks
the first reached all-spend budget for the callout, and the first reached per-model budget for the
action row.

`limits.modelLeft` returns the minimum remaining amount across applicable budgets:

- A budget with `coverage == "all"` applies only to models served by OpenCode Console
  (`providerId == "opencode"` or `integration == "opencode"`, excluding `opencode-go`).
- A budget with explicit models applies to matching provider + model ids.
- For per-model budgets the spent amount is the model's own spent value.

The tightest result becomes the badge. Reaching zero reads **Budget reached** and marks the badge
critical.

## Rendering

`view.luau` uses only host controls and tokens: `ui.frame`, `ui.text`, `ui.box`, `ui.button`,
`ui.iconButton`, `ui.divider`. Typography follows the app's `usage/dialog.css` values through
semantic props. The whole dialog body is wrapped in `view:Memo("usage-dialog-body", version, …)`,
where the version includes the signal version, preview key, load status, the minute buckets of the
three countdowns, theme id, dark mode and locale id.

`render` never yields. All async work happens in handlers from `view:Handler` or `task.spawn`.

## Localisation

The plugin asks `I18n:T(key, params)` for every visible string. User plugins load their own
`locales/<lang>.json` catalogs, so the extracted official messages are shipped here. Plural groups
(`usage.budget.modelsMore.one` / `.other`) are stored under suffixed keys, as in upstream.
