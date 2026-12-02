# Privacy

## Data inventory

| Data | Source | Where it goes | When |
| --- | --- | --- | --- |
| Workspace name and usage URL | OpenCode server `/api/experimental/usage/limits` | Dialog header and **View details** link | Dialog open, model picker open, successful session step |
| OpenCode Go rolling/weekly/monthly percent and reset time | Same request | Go rows and badges | Same |
| Console budgets: ids, limits, spend, coverage, models, vendors, reset times | Same request | Budget rows, callout, action, badges | Same |
| Current model provider/id/name | Composer service | Budget matching and badges | On change |
| Routed session id and `lastErrorStatus` | Sessions service | Detect HTTP 402 credits callout | On change |
| Locale, theme and dark mode | Host services | Rendering and memo versions | On change |

The plugin reads no files, no environment variables and no credential stores. It keeps limits in an
in-memory cache keyed by server + directory; the cache lives only as long as the window.

## Network

One local endpoint:

```text
GET /api/experimental/usage/limits?location%5Bdirectory%5D=<encoded composer directory>
```

A `2xx` response containing `null` or `{"data": null}` means signed out and shows the signed-out
state. Any other failed response shows **Try again**.

One optional external action: **View details** calls `System:OpenExternal` with the `usageURL`
returned by the server. That URL belongs to the connected workspace. Nothing else opens a socket.

## Secrets

No API keys, login tokens, account ids, session titles, prompts or personal paths are stored in the
repository, its catalogs, CI or documentation. The plugin never sends data to a second host and has
no analytics, update pings or remote configuration.

CI runs `scripts/check.mjs`, which validates the manifest and catalog keys. Do not add real
credentials to issues or pull requests; revoke a key immediately if it is ever committed.
