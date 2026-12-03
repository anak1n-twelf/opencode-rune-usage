# Troubleshooting

## Settings has no Usage page from this plugin

- The folder must contain `plugin.toml` with `id = "go-usage"`, `init.js` (current Rune) and `init.luau` (older builds).
- Enable **Go usage+** under **Settings → Extensions → Plugins**. The built-in row named **Usage** is a different plugin.
- Reload the plugin from that list after a git pull. Reopening the Settings page does not reload the plugin.

## The header chips are missing

They render on a session, not on the home screen. The statistics chip needs at least one step with usage. The Go chip needs a connected Go subscription. **Display options** on the Usage page chooses the number.

## Go windows are empty

The workspace is not on an OpenCode Go subscription, or `/api/experimental/usage/limits` failed. **Refresh Go usage** reads it again. Free models and other providers still work when a window is limited.

## Console stays on "bring in your history"

The export needs a Usage › Read key. It is checked once against `opencode.ai` and then stored encrypted. A rejected key is not kept. Disconnect from the report if you want it removed.

## Cost shows huge dollar amounts on token rows

That was token counts passed through the currency formatter. Current `report.js` (and `report.luau`) formats those rows with the compact count. Charged, list-price value and cache savings stay in dollars. Reload **Go usage+** so the running app picks up the file.

## The chart mark does not follow the pointer

The mark snaps to the nearest day, on the sample, not to a point between two days. Reload the plugin if an older build is still running.
